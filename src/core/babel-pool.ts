import { availableParallelism } from "node:os";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import type { ResolvedNativeOptions } from "./adapter.ts";
import { type BabelFileResult, type BabelTransformOptions, runBabelTransform } from "./babel.ts";
import { packageFile } from "./package-root.ts";

export type BabelRequest = {
  projectRoot: string;
  code: string;
  options: BabelTransformOptions;
  /** Workers keep the environment they started with, and Babel plugins read these two. */
  env: { NODE_ENV?: string; BABEL_ENV?: string };
};
export type BabelResponse =
  { result: BabelFileResult | null } | { error: { message: string; stack?: string; code?: unknown; loc?: unknown } };

type Task = {
  request: BabelRequest;
  resolve: (result: BabelFileResult | null) => void;
  reject: (error: unknown) => void;
};
type Lane = { worker: Worker; tasks: Task[]; hasAnswered: boolean };

/** A second file waits in the worker, so it has no pause between files while the main thread is busy. */
const TASKS_PER_LANE = 2;
/** Starting a worker takes as long as transforming several files. An edited file never has to wait for one. */
const FILES_WORTH_A_WORKER = 6;
const IDLE_MS = 2_000;

/** Leaves a core for the bundler. More than four save almost no time on a 16-core PC, and each takes about 300 MB. */
export const defaultMaxWorkers = (): number => Math.min(4, Math.max(1, availableParallelism() - 1));

const workerUrl = () =>
  import.meta.url.endsWith(".ts")
    ? new URL("./babel-worker.ts", import.meta.url)
    : pathToFileURL(packageFile("dist/node/babel-worker.js"));

function runHere({ request, resolve, reject }: Task): void {
  try {
    resolve(runBabelTransform(request.projectRoot, request.code, request.options));
  } catch (error) {
    reject(error);
  }
}

class BabelPool {
  private readonly queue: Task[] = [];
  private lanes: Lane[] = [];
  private idleTimer: NodeJS.Timeout | undefined;
  private isScheduled = false;
  private canUseWorkers = true;

  run(request: BabelRequest, maxWorkers: number): Promise<BabelFileResult | null> {
    return new Promise((resolve, reject) => {
      this.queue.push({ request, resolve, reject });
      if (this.lanes.length > 0) this.assign(maxWorkers);
      else this.schedule(maxWorkers);
    });
  }

  /** Without workers, waits for the other files that are about to be queued, to see whether they are worth one. */
  private schedule(maxWorkers: number): void {
    if (this.isScheduled) return;
    this.isScheduled = true;
    setImmediate(() => {
      this.isScheduled = false;
      if (this.canUseWorkers && (this.lanes.length > 0 || this.queue.length >= FILES_WORTH_A_WORKER)) {
        this.assign(maxWorkers);
        return;
      }
      const task = this.queue.shift();
      if (task) runHere(task);
      if (this.queue.length > 0) this.schedule(maxWorkers);
    });
  }

  private assign(maxWorkers: number): void {
    clearTimeout(this.idleTimer);
    while (this.queue.length > 0) {
      let lane: Lane | undefined;
      try {
        lane = this.freeLane(maxWorkers);
      } catch {
        // Not allowed to start threads.
        this.canUseWorkers = false;
        if (this.lanes.length === 0) this.schedule(maxWorkers);
        return;
      }
      if (!lane) return;
      const task = this.queue.shift() as Task;
      try {
        lane.worker.postMessage(task.request);
      } catch {
        // Babel options can hold functions, which only work on this thread.
        runHere(task);
        continue;
      }
      lane.tasks.push(task);
      lane.worker.ref();
    }
    if (this.lanes.every(({ tasks }) => tasks.length === 0)) {
      this.idleTimer = setTimeout(() => this.stop(), IDLE_MS).unref();
    }
  }

  private freeLane(maxWorkers: number): Lane | undefined {
    const empty = this.lanes.find(({ tasks }) => tasks.length === 0);
    if (empty) return empty;
    const count = this.lanes.length;
    if (
      this.canUseWorkers &&
      count < maxWorkers &&
      (count === 0 || this.queue.length >= count * FILES_WORTH_A_WORKER)
    ) {
      return this.startLane(maxWorkers);
    }
    return this.lanes.find(({ tasks }) => tasks.length < TASKS_PER_LANE);
  }

  private startLane(maxWorkers: number): Lane {
    const lane: Lane = { worker: new Worker(workerUrl()), tasks: [], hasAnswered: false };
    lane.worker.on("message", (response: BabelResponse) => {
      lane.hasAnswered = true;
      const task = lane.tasks.shift();
      if (lane.tasks.length === 0) lane.worker.unref();
      if (!task) return;
      if ("result" in response) task.resolve(response.result);
      else task.reject(Object.assign(new Error(response.error.message), response.error));
      this.assign(maxWorkers);
    });
    const onLost = () => {
      if (!this.lanes.includes(lane)) return;
      this.lanes = this.lanes.filter((other) => other !== lane);
      // A worker that never answered would fail again for the next file.
      if (!lane.hasAnswered) this.canUseWorkers = false;
      this.queue.unshift(...lane.tasks.splice(1));
      const [current] = lane.tasks.splice(0);
      if (current) runHere(current);
      if (this.lanes.length > 0) this.assign(maxWorkers);
      else if (this.queue.length > 0) this.schedule(maxWorkers);
    };
    lane.worker.on("error", onLost);
    lane.worker.on("exit", onLost);
    this.lanes.push(lane);
    return lane;
  }

  private stop(): void {
    const stopped = this.lanes;
    this.lanes = [];
    for (const { worker } of stopped) void worker.terminate();
  }
}

const pool = new BabelPool();

/** Runs Babel in worker threads when many files need it, as in a first build, where it takes most of the time. */
export function transformWithBabel(
  options: ResolvedNativeOptions,
  code: string,
  babelOptions: BabelTransformOptions,
): Promise<BabelFileResult | null> {
  const { NODE_ENV, BABEL_ENV } = process.env;
  const request = { projectRoot: options.root, code, options: babelOptions, env: { NODE_ENV, BABEL_ENV } };
  return pool.run(request, options.maxWorkers);
}

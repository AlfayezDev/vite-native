/** Whether a plugin hook wants a file, read as Rolldown reads it: text is a glob for the path, and a part of the code. */
export declare function matchesHookFilter(filter: {
    id?: unknown;
    code?: unknown;
} | undefined, id: string, code?: string): boolean;

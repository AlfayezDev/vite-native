/**
 * @flow strict
 */
import * as React from "react";

component Box(ref?: React.RefSetter<mixed>, id: string, ...props: { +other: string }) {
  "use no memo";
  return [typeof ref, id, props.other];
}

export default Box;

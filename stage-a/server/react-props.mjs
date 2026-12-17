// React's own props, shared by the server (the type reader) and the page (the runtime): one source, no Node here.

/** React's styling props: how an element looks, wherever its type declares them (a `div`'s props or the component's) */
export const STYLING = /^(className|style)$/;

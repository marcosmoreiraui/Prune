// React's types, as small as the test needs them (the fixture has no node_modules)
export interface ReactElement { type: unknown; props: unknown; key: string | null }
export type ReactNode = ReactElement | string | number | boolean | null | undefined | Iterable<ReactNode>;
// Base UI's `render`: the element it is drawn as, or a function that gives it
export type Trigger = (p: { render?: ReactElement | ((props: { className?: string; style?: object; children?: ReactNode }, state: { open: boolean }) => ReactElement); children?: ReactNode }) => ReactElement;

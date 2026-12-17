// the React types the checker needs to tell nodes from data, in miniature
export interface ReactElement { readonly $$typeof: symbol; props: unknown }
export type ReactNode = ReactElement | string | number | boolean | null | undefined;
export declare class Component<P> { props: Readonly<P>; constructor(p: P); }

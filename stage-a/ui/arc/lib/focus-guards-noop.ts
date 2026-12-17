// prune: replaces @radix-ui/react-focus-guards inside prune's bundle. The real one inserts two
// <span data-radix-focus-guard> into the app's <body> while a menu is open; prune's menus live in its
// shadow root and do not need them, and prune must not write into the app's DOM.
import type { ReactNode } from 'react';

export function useFocusGuards(): void {}
export function FocusGuards(props: { children?: ReactNode }) { return props.children ?? null; }
export const Root = FocusGuards;

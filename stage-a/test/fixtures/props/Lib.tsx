import type { ButtonHTMLAttributes } from 'react';
import type { SwitchProps } from '@acme/switch';
// the app's component re-exposes the library's props as they are
export function Toggle(props: SwitchProps) {
  return <button data-toggle>{String(props.checked)}</button>;
}
// the app's component extends a button with a prop of its own
export function Plain(props: ButtonHTMLAttributes & { tone?: 'a' | 'b' }) {
  return <button data-plain>{props.tone}</button>;
}
import type {} from '@emo/react';
import type { BigProps } from '@acme/big';
// an element's attributes, one of them added by a library to React's own interfaces
export function Emo(props: ButtonHTMLAttributes) {
  return <button data-emo>{props.title}</button>;
}
// a library with more props than the cap, and one prop of the component's own
export function Big(props: BigProps & { tone?: 'a' | 'b' }) {
  return <div data-big>{props.tone}</div>;
}

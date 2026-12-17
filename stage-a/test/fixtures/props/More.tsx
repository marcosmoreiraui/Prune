import type { ReactElement, ReactNode } from './react';
import { Component } from './react';
import { Chip } from './Chip';
type Option = { label: string; icon?: ReactNode };
export function List(props: { options: Option[]; action?: { label: string; icon: ReactNode }; header?: ReactElement; density?: 'compact' | 'cozy' }) {
  return <ul>{props.options.map((o) => <li key={o.label}>{o.label}</li>)}</ul>;
}
export class Boundary extends Component<{ message?: string; tone?: 'quiet' | 'loud' }> {
  render() { return <div>{this.props.message}</div>; }
}
type Kind = { kind: 'link'; href: string } | { kind: 'button'; pressed?: boolean };
type Base = { label: string; icon?: 'a' | 'b' };
export function Action(props: Base & Kind & { iconSlot?: never }) { return <span data-k={props.kind} />; }
const SheetHeader = (props: { showClose?: boolean }) => <div data-c={props.showClose} />;
SheetHeader.displayName = 'Sheet.Header';
export const Sheet = { Header: SheetHeader };
export function Page() {
  return <section>
    <Chip label="x" />
    <Sheet.Header showClose />
  </section>;
}
export function Card(props: { tone?: 'a' | 'b'; className?: string; children?: ReactNode }) {
  return <div data-card>{props.tone}</div>;
}
export const Last = () => <Chip label="last" />
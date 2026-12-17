import type { IconName } from './icons';
type ReactNode = { readonly $$typeof: symbol } | string | number | boolean | null | undefined;
type IconOrDot = { startIcon?: IconName; withDot?: never } | { startIcon?: never; withDot?: true };
export type ChipProps = { tone?: 'neutral' | 'danger'; size?: 1 | 2 | 3; rounded?: boolean; label: string; onPick?: () => void; extra?: ReactNode } & IconOrDot;
export function Chip(props: ChipProps) {
  const { tone = 'neutral', size = 2, rounded = false, label } = props;
  return <span data-tone={tone} data-size={size} data-rounded={rounded}>{label}</span>;
}
declare function forwardRef<P>(f: (p: P, r: unknown) => unknown): (p: P) => unknown;
export const Wrapped = forwardRef(function Inner(props: { open?: boolean; side: 'top' | 'left' }, ref) {
  return <div data-open={props.open} data-side={props.side} />;
});
declare global { namespace JSX { interface IntrinsicElements { [k: string]: any } } }

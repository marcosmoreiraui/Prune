declare const forwardRef: any;
export function One({ items }: any) {
  const row = (i: any) => { return <li>{i}</li>; };
  return (
    <ul>{items.map(row)}</ul>
  );
}
export const Two = forwardRef(({ open }: any, ref: any) => (open ? <a ref={ref} /> : <span />));
export function Same({ big }: any) {
  if (big) return <div className="big" />;
  return <div />;
}
export function Poly({ asChild }: any) {
  const Comp: any = asChild ? One : 'button';
  return <Comp />;
}
import { Layout, emptyState } from './layout';
export function Helper({ empty }: any) {
  if (empty) return emptyState();
  return <div className="full" />;
}
export function Wraps() {
  return <Layout />;
}
export function Poly2({ as: Tag, big }: any) {
  return big ? <div /> : <Tag />;
}
export function Given({ children }: any) {
  return children || <p />;
}

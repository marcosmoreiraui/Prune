import { Button } from '@/ui/button';
import { Search } from './icons';
import { type ReactNode, type ReactElement, type Trigger as T } from './slots-types'; const Trigger = null as unknown as T;
export function Toolbar({ title, rest }: { title: string; rest: any }) {
  return (<div>
    <Trigger render={<Button variant="ghost" />}><Search />{title}</Trigger>
    <Trigger render={(<Button size="sm" />)}>Close</Trigger>
    <Trigger render={<Button variant="default" />} {...rest} />
    <Search label={<Button size="icon" />} />
    <Trigger render={<Button size="sm">Own</Button>}>Not this</Trigger>
  </div>);
}
export function Link({ rest }: { rest: any }) {
  return <Button size="icon" render={<a data-x="1" {...rest} />} />;
}
// slots: the outer element shows what it is given next to its own content
declare const Shell: (p: { either?: ReactNode | ((p: { className?: string; style?: object }) => ReactElement); cta?: ReactNode; empty?: ReactNode | ((n: number) => ReactNode); fallback?: ReactElement | ((e: { error: unknown; resetError: () => void }) => ReactElement); children?: ReactNode }) => ReactElement;
export function Slots({ rest }: { rest: any }) {
  return (<>
    <Shell cta={<Button size="sm" />}>Page text</Shell>
    <Shell empty={<Button size="sm" />}>Page text</Shell>
    <Shell cta={<Button size="sm" />} {...rest} />
    <Shell fallback={<Button size="sm" />}>Page text</Shell>
    <Shell either={<Button size="sm" />}>Page text</Shell>
    <Button size="sm" icon={<Search {...rest} />} />
    <Untyped render={<Button size="sm" />}>Page text</Untyped>
  </>);
}
declare const Untyped: any;

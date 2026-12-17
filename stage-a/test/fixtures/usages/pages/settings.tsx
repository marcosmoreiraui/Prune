import { Button as Btn, buttonVariants } from '@/ui/button';
import { Search } from './icons';
export function Settings({ save, label }: { save: () => void; label: string }) {
  return (<div className={buttonVariants()}>
    <Btn variant="ghost" size={'icon'} onClick={save}><Search /></Btn>
    <Btn variant="default">Save {'changes'}</Btn>
    <Btn variant={label as any}>{label}</Btn>
  </div>);
}

// prune's toolbar: one, with the same two tools first wherever it is, then a line and
// what belongs to that place, the dark theme before anything else. Icons only, with no text in any: each says its name,
// and its number if it has one, in its tooltip and to a screen reader. One that is on looks the same whichever it is, and
// none comes, goes or changes its icon.
import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, HTMLAttributes } from 'react';
import { MessageCircle, Moon, MousePointer2 } from 'lucide-react';
import { t } from '../i18n';
import { IconButton } from './controls';
import styles from './toolbar.module.css';

export const Toolbar = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function Toolbar({ className, ...rest }, ref) {
  return <div ref={ref} role="toolbar" className={[styles.bar, className].filter(Boolean).join(' ')} {...rest} />;
});

interface ToolProps extends ButtonHTMLAttributes<HTMLButtonElement> { label?: string; shortcut?: string; pressed?: boolean }

/** the arrow: opens a component's page; on that page, picks a case */
export const SelectTool = forwardRef<HTMLButtonElement, ToolProps>(function SelectTool({ label, ...rest }, ref) {
  return <IconButton ref={ref} size="sm" label={label || t('toolbar.open')} {...rest}><MousePointer2 aria-hidden="true" /></IconButton>;
});

export const CommentTool = forwardRef<HTMLButtonElement, ToolProps>(function CommentTool({ label, ...rest }, ref) {
  return <IconButton ref={ref} size="sm" label={label || t('dock.comment')} {...rest}><MessageCircle aria-hidden="true" /></IconButton>;
});

/** the app's dark theme, in the cases of a page and of a review: only the app changes, never prune's panels */
export function DarkTool({ dark, onDark, off, why = off }: { dark: boolean; onDark: (dark: boolean) => void; /** the app has no other theme: in its place, and does nothing */ off?: boolean; /** it is sure by now: the tooltip says so */ why?: boolean }) {
  return <IconButton size="sm" label={t('dock.dark')} tooltip={off && why ? t('dock.noDark') : undefined} aria-description={off && why ? t('dock.noDark') : undefined} pressed={dark} aria-disabled={off || undefined} onClick={() => { if (!off) onDark(!dark); }}><Moon aria-hidden="true" /></IconButton>;
}

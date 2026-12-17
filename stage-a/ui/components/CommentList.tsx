// One way to show and handle a comment, on the app's screen and on a component's page: its number as a pin, its text, where it is, what the agent did with it, and the designer's two
// actions, mark as done and delete. The screen's pin card, the screen's list and the page's panel all use it.
import { useEffect, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { CircleCheck, Trash2 } from 'lucide-react';
import { t } from '../i18n';
import { undo } from '../undo';
import { Button, IconButton } from './controls';
import styles from './comments.module.css';

export type CommentStatus = 'open' | 'read' | 'resolved';
export interface ListedComment {
  id: string;
  n: number;
  text: string;
  status: CommentStatus;
  /** marked done by the designer, not by the agent */
  doneBy?: 'designer';
  /** kept in this page only: prune's server did not answer when it was made */
  local?: boolean;
  /** prune's server restarted and does not have it anymore */
  lost?: boolean;
  note?: string;
}

/** What happened to it, in words: never «sent» before the agent has it. */
export function statusText(c: ListedComment): string {
  if (c.local) return t('screen.statusLocal');
  if (c.lost) return t('screen.statusLost');
  if (c.status === 'resolved') return t(c.doneBy === 'designer' ? 'screen.statusDone' : 'screen.statusResolved');
  return t(c.status === 'read' ? 'screen.statusRead' : 'screen.statusOpen');
}
const statusData = (c: ListedComment) => (c.local ? 'local' : c.lost ? 'lost' : c.status);

/** Mark as done (until it is done) and delete. */
export function CommentActions({ c, onDone, onDelete }: { c: ListedComment; onDone: () => void; onDelete: () => void }) {
  return (
    <div className={styles.actions}>
      {c.status !== 'resolved' && !c.lost && (
        <IconButton label={t('screen.markDone')} size="sm" data-prune-comment-done="" onClick={onDone}><CircleCheck aria-hidden="true" /></IconButton>
      )}
      <IconButton label={t('screen.delete')} size="sm" data-prune-comment-delete="" onClick={onDelete}><Trash2 aria-hidden="true" /></IconButton>
    </div>
  );
}

/** The comment's own lines: text, where, status, the agent's note, and an action that failed. */
export function CommentBody({ c, where, failed, clamp }: { c: ListedComment; where?: string | null; failed?: boolean; clamp?: boolean }) {
  return (
    <>
      <p className={styles.text} data-clamp={clamp || undefined}>{c.text}</p>
      {where && <p className={styles.meta}>{where}</p>}
      <p className={styles.meta} data-status={statusData(c)}>{statusText(c)}</p>
      {c.note && <p className={styles.meta}>{t('screen.note', { note: c.note })}</p>}
      {failed && <p className={styles.meta} role="alert" data-prune-comment-failed="">{t('screen.actionFailed')}</p>}
    </>
  );
}

interface ItemProps {
  c: ListedComment;
  where?: string | null;
  active?: boolean;
  failed?: boolean;
  /** a click on the comment: its pin, its case or its screen */
  onOpen: () => void;
  /** without them, the comment is only shown (a sample) */
  onDone?: () => void;
  onDelete?: () => void;
}

/** A comment in a list: the pin's number and its lines open it; its actions on the right. */
export function CommentItem({ c, where, active, failed, onOpen, onDone, onDelete }: ItemProps) {
  return (
    <li className={styles.item} data-prune-comment={c.id} data-active={active || undefined}>
      <button type="button" className={styles.open} aria-current={active || undefined} onClick={onOpen}>
        <span className={styles.pin} data-status={statusData(c)} aria-hidden="true">{c.n}</span>
        <span className={styles.lines}><CommentBody c={c} where={where} failed={failed} clamp /></span>
      </button>
      {onDone && onDelete && <CommentActions c={c} onDone={onDone} onDelete={onDelete} />}
    </li>
  );
}

export function CommentGroup({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <li className={styles.group}>
      {title && <div className={styles.groupTitle}>{title}</div>}
      <ul className={styles.list}>{children}</ul>
    </li>
  );
}

export function CommentGroups({ children, label }: { children: ReactNode; label?: string }) {
  return <ul className={styles.groups} aria-label={label}>{children}</ul>;
}

/** «Comment 3 deleted · Undo» for a few seconds after a delete; a delete prune's server refused says so. */
export function UndoNotice({ className }: { className?: string }) {
  const s = useSyncExternalStore(undo.subscribe, undo.get);
  useEffect(() => { if (s.failed === null) return; const id = window.setTimeout(() => undo.dismiss(), 6000); return () => window.clearTimeout(id); }, [s.failed]);
  if (!s.pending && s.failed === null) return null;
  return (
    <div className={[styles.undo, className].filter(Boolean).join(' ')} role="status" data-prune-undo="">
      {s.pending ? (
        <>
          <span>{t('comment.deleted', { n: s.pending.n })}</span>
          <Button variant="ghost" size="xs" data-prune-undo-button="" onClick={() => undo.undo()}>{t('comment.undo')}</Button>
        </>
      ) : <span>{t('comment.deleteFailed', { n: s.failed! })}</span>}
    </div>
  );
}

export { styles as commentStyles };

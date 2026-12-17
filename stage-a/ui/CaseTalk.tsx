// What was said about a case, beside it, as a conversation with an assistant: what the agent wrote of it
// first, then each comment of the designer's with what the agent answered. Nothing is written here: a comment is made on
// the case itself.
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { CommentRecord } from '../canvas/comments';
import { CommentActions, statusText } from './components/CommentList';
import { t } from './i18n';
import styles from './case-talk.module.css';

/** what it said when it was done, unless it is already among its answers */
const closingOf = (c: CommentRecord): string | null => (c.note && c.note !== c.replies?.at(-1) ? c.note : null);

interface Props {
  name: string;
  look: string;
  comments: CommentRecord[];
  active: string | null;
  failed: string | null;
  /** what prune says before anyone: the case is from before a change */
  first?: ReactNode;
  /** what prune has to say of the case */
  children?: ReactNode;
  onPick: (id: string) => void;
  onDone: (c: CommentRecord) => void;
  onDelete: (c: CommentRecord) => void;
}

export function CaseTalk({ name, look, comments, active, failed, first, children, onPick, onDone, onDelete }: Props) {
  const box = useRef<HTMLElement>(null);
  // how many messages each one has, to see which is new
  const counts = Object.fromEntries(comments.map((c) => [c.id, 1 + (c.replies?.length || 0) + (closingOf(c) ? 1 : 0)]));
  const had = useRef({ name, counts });
  const now = JSON.stringify(counts);
  useEffect(() => {
    const was = had.current; had.current = { name, counts };
    const el = box.current;
    if (!el || was.name !== name) return;
    for (const [id, n] of Object.entries(counts)) {
      if (n <= (was.counts[id] || 0)) continue;
      const turn = el.querySelector(`[data-prune-comment="${id}"]`);
      if (!turn) continue;
      // an answer far from what is being read moves nothing; a comment just made is brought in
      const r = turn.getBoundingClientRect(), b = el.getBoundingClientRect();
      if (id in was.counts && (r.bottom < b.top || r.top > b.bottom)) continue;
      turn.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [name, now]);
  useEffect(() => { if (active) box.current?.querySelector(`[data-prune-comment="${active}"]`)?.scrollIntoView?.({ block: 'nearest' }); }, [active]);
  return (
    <section ref={box} tabIndex={0} className={styles.talk} aria-label={t('cases.talk', { name })} data-prune-scrolls="" data-prune-talk="">
      {first && <div className={styles.first}>{first}</div>}
      {look && <Agent>{look}</Agent>}
      {children}
      <ol className={styles.list} role="log">
        {comments.map((c) => {
          const replies = c.replies || [];
          const closing = closingOf(c);
          // an answer under it already says that it was read
          const answered = c.status === 'read' && replies.length > 0 && !c.lost && failed !== c.id;
          return (
            <li key={c.id} className={styles.turn} data-prune-comment={c.id} data-active={active === c.id || undefined}>
              <div className={styles.mine}>
                <div className={styles.bubble}>
                  {c.selector && <button type="button" className={styles.n} data-status={c.status} aria-label={t('pin.label', { n: c.n })} aria-pressed={active === c.id} onClick={() => onPick(c.id)}>{c.n}</button>}
                  <p>{c.text}</p>
                </div>
                <div className={styles.under}>
                  <span role={failed === c.id ? 'alert' : undefined}>{failed === c.id ? t('screen.actionFailed') : answered ? '' : statusText({ ...c, local: c.unsent })}</span>
                  <CommentActions c={c} onDone={() => onDone(c)} onDelete={() => onDelete(c)} />
                </div>
              </div>
              {[...replies, ...(closing ? [closing] : [])].map((r, i) => <Agent key={i} again={i > 0}>{r}</Agent>)}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Agent({ again, children }: { again?: boolean; children: string }) {
  return <div className={styles.agent}>{!again && <span>{t('cases.agent')}</span>}<p>{children}</p></div>;
}

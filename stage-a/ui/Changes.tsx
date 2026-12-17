// The review of a change: the components the agent created or changed, in the Changes tab of prune's
// toolbar's panel of comments, as a tab. The agent sends the list over MCP when it finishes; the page asks prune's server for it. A component
// on the open screen opens its page; one that is not says so and where the code uses it, and the screens the
// agent named. No verdicts: the list is what the agent says it touched, the designer looks and comments.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, LayoutGrid } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { serverOf } from '../canvas/comments';
import { mountedOnScreen } from '../runtime/gate';
import type { OnScreen } from '../runtime/gate';
import { t } from './i18n';
import { Button } from './components/controls';
import styles from './screen.module.css';
import { keepOwn, keptOwn } from './own-storage';

export interface ReviewItem { name: string; kind: 'new' | 'changed'; file: string | null; change: string; routes: string[] }
export interface Review { id: string; at: string; title: string; items: ReviewItem[]; notListed: string; cases?: { file: string; components: string[] }[] }
interface Use { file: string; line: number }

// the last review the designer opened, for the tab's life: a new one (another id) shows the dot again
const SEEN_KEY = 'prune:review-seen';
const seenId = () => keptOwn(SEEN_KEY);
const markSeen = (id: string) => keepOwn(SEEN_KEY, id);

const POLL_MS = 3000;
const ASK_TIMEOUT_MS = 5000;
const SCREEN_MS = 1500;

/** The review the server has, asked again every few seconds while the tab is visible. One question at a time,
 *  so an old answer never replaces a newer one; the server's «none» (it restarted) clears it. */
export function useReview(): Review | null {
  const [review, setReview] = useState<Review | null>(null);
  useEffect(() => {
    const base = serverOf();
    if (!base) return;
    let alive = true;
    let timer = 0;
    const pull = async () => {
      if (document.visibilityState === 'visible') {
        try {
          const res = await fetch(base + '/review', { signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });
          const r = res.ok ? await res.json() : undefined;
          if (alive && r === null) setReview(null);
          else if (alive && r && typeof r.id === 'string' && Array.isArray(r.items)) setReview((cur) => (cur && cur.id === r.id ? cur : r));
        } catch { /* no answer: the list stays as it was until the next one */ }
      }
      if (alive) timer = window.setTimeout(pull, POLL_MS);
    };
    void pull();
    return () => { alive = false; window.clearTimeout(timer); };
  }, []);
  return review;
}

/** A review the designer has not opened yet in this tab: the toolbar's button and the Changes tab show a dot. */
export const isUnseen = (review: Review): boolean => review.id !== seenId();

/** The list, above the toolbar, where the list of comments opens (`place`: its lift included), with the same
 *  tabs on top. `onOpenPage` opens the page of that instance of the component. */
export function ChangesPanel({ review, place, tabs, onOpenPage, onOpenCases, onClose }: { review: Review; place: CSSProperties; tabs?: ReactNode; onOpenPage: (at: OnScreen) => void; onOpenCases?: () => void; onClose: () => void }) {
  const [where, setWhere] = useState<(OnScreen | null)[] | null>(null);
  const [uses, setUses] = useState<Record<string, Use[]>>({});
  // moves on when an answer failed, a moment later: the next try
  const [retry, setRetry] = useState(0);
  const [unfolded, setUnfolded] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // for the panel's life, not an effect's: an answer that arrives after a re-render still counts
  const alive = useRef(true);
  const asking = useRef(new Set<string>());
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { markSeen(review.id); }, [review.id]);
  // which ones are on the screen, looked at again every moment: data that loads, a route that changes
  useEffect(() => {
    setWhere(null);
    let stop = false;
    let timer = 0;
    const look = async () => {
      const found = await mountedOnScreen(review.items).catch(() => review.items.map(() => null));
      if (stop) return;
      setWhere((cur) => (cur && cur.length === found.length && cur.every((c, i) => (c && c.element) === (found[i] && found[i]!.element)) ? cur : found));
      timer = window.setTimeout(look, SCREEN_MS);
    };
    void look();
    return () => { stop = true; window.clearTimeout(timer); };
  }, [review]);
  // where the code uses the ones that are not here (the file the agent named defines it); one that failed is
  // asked again on the next look
  useEffect(() => {
    const base = serverOf();
    if (!base || !where) return;
    review.items.forEach((it, i) => {
      const k = key(it);
      if (where[i] || !it.file || uses[k] || asking.current.has(k)) return;
      asking.current.add(k);
      fetch(base + '/usages?' + new URLSearchParams({ file: it.file, name: it.name }), { signal: AbortSignal.timeout(15000) })
        .then((r) => (r.ok ? r.json() : null))
        .then((r) => { if (alive.current && r && Array.isArray(r.uses)) setUses((u) => ({ ...u, [k]: r.uses.slice(0, 3) })); })
        .catch(() => { window.setTimeout(() => { if (alive.current) setRetry((n) => n + 1); }, SCREEN_MS); })
        .finally(() => { asking.current.delete(k); });
    });
  }, [review, where, uses, retry]);
  // the panel takes the focus, unless it came from its tab (the focus stays on the tab)
  useEffect(() => {
    const at = (ref.current?.getRootNode() as ShadowRoot | Document | null)?.activeElement;
    if (!(at instanceof HTMLElement && at.getAttribute('role') === 'tab')) ref.current?.focus({ preventScroll: true });
  }, []);
  // the instance is looked for again on the click: the one of the last look may have been replaced
  const open = useCallback(async (it: ReviewItem) => {
    const [at] = await mountedOnScreen([it]).catch(() => [null]);
    if (at && at.element.isConnected) { at.element.scrollIntoView({ block: 'center' }); onOpenPage(at); }
  }, [onOpenPage]);
  const route = location.pathname;

  return (
    <div ref={ref} tabIndex={-1} className={styles.changesPanel} style={place} id="prune-changes" data-prune-changes="" role="dialog" aria-label={t('changes.label')}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}>
      {tabs}
      {review.title && <p className={styles.changesTitle}>{review.title}</p>}
      {onOpenCases && <Button variant="secondary" className={styles.changesCases} onClick={onOpenCases} data-prune-review-cases=""><LayoutGrid aria-hidden="true" />{t('cases.review')}</Button>}
      {/* the cases come first: the components, for who wants them */}
      {onOpenCases && <button type="button" className={styles.changesFold} aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}><ChevronRight aria-hidden="true" />{t('changes.components', { count: review.items.length })}</button>}
      <ul className={styles.changesList} hidden={!!onOpenCases && !unfolded}>
        {review.items.map((it, i) => {
          const k = key(it);
          const here = where ? where[i] : undefined;
          const u = uses[k];
          const routes = it.routes.filter((r) => r !== route && sameOrigin(r));
          const name = <>{it.name}{it.kind === 'new' && <span className={styles.cardMeta}> · {t('changes.new')}</span>}</>;
          return (
            <li key={k} className={styles.changesItem} data-prune-change={it.name}>
              {/* on this screen: the whole entry, name and detail, is the button (its hover and focus hold both) */}
              {here ? (
                <button type="button" className={styles.changesOpen} onClick={() => void open(it)} aria-label={t('changes.open', { name: it.name })}>
                  <span className={styles.changesText}>
                    <span className={styles.changesName}>{name}</span>
                    {it.change && <span className={styles.cardMeta}>{it.change}</span>}
                  </span>
                  <ChevronRight className={styles.changesChevron} aria-hidden="true" />
                </button>
              ) : <p className={styles.changesName}>{name}</p>}
              {!here && it.change && <p className={styles.cardMeta}>{it.change}</p>}
              {/* not here: the screens the agent named say where it is; «Not on this screen» only when there is none */}
              {here === null && !routes.length && <p className={`${styles.cardMeta} ${styles.changesNotHere}`}>{t('changes.notHere')}</p>}
              {here === null && routes.map((r) => <a key={r} className={styles.changesLink} href={r}>{r}</a>)}
              {/* where the code uses it, only when there is no screen to go to: the link says enough */}
              {here === null && !routes.length && u && u.map((x) => <p key={x.file + x.line} className={styles.cardMeta}>{t('changes.usedIn', { file: x.file, line: x.line })}</p>)}
            </li>
          );
        })}
      </ul>
      {review.notListed && <p className={styles.cardMeta}>{t('changes.also', { text: review.notListed })}</p>}
    </div>
  );
}

const key = (it: ReviewItem) => it.name + '\0' + (it.file || '');
// a route the agent named stays in the app (the server checks it too)
export const sameOrigin = (r: string): boolean => { try { return new URL(r, location.origin).origin === location.origin; } catch { return false; } };

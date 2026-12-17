import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, Copy, Eye, EyeOff, X } from 'lucide-react';
import { t } from '../i18n';
import { drafts } from '../drafts';
import { Button, IconButton, Separator } from './controls';
import { Menu } from './Menu';
import { CommentTool, DarkTool, SelectTool, Toolbar } from './Toolbar';
import { CommentGroup, CommentGroups, CommentItem, UndoNotice } from './CommentList';
import type { ListedComment } from './CommentList';
import styles from './battery.module.css';

export type Tool = 'select' | 'comment';

// key glyphs are symbols, not text: they are the same in every language
const KEY_ESC = 'Esc';

export interface TopSection { id: string; text: string; /** its place kept on the bar while the page reads it (the Examples): shown, not a link yet */ pending?: boolean }
/** a file's path cut in the middle: its folders may end in «…», its file's name never */
export function splitPath(file: string): { dir: string; base: string } {
  const i = file.lastIndexOf('/');
  return i < 0 ? { dir: '', base: file } : { dir: file.slice(0, i + 1), base: file.slice(i + 1) };
}
/** A library's file (inside `node_modules`) by its package's name, «antd» or «@mui/material», not its path inside the
 *  package («node_modules/antd/es/button/button.js» said nothing to a designer). The innermost
 *  package, as pnpm nests them (`node_modules/.pnpm/x@1/node_modules/x/…`) */
export function packageOf(file: string): string | null {
  const parts = file.replace(/\\/g, '/').split('/');
  const at = parts.lastIndexOf('node_modules');
  if (at < 0 || at + 1 >= parts.length) return null;
  const first = parts[at + 1];
  if (first.startsWith('@')) return at + 2 < parts.length ? first + '/' + parts[at + 2] : null;
  return first && !first.startsWith('.') ? first : null;
}
export function TopBar({ name, file, note, className, onClose, children, esc = true, sections = [], active, onSection }: { name: string; file?: string; onClose: () => void;
  /** the page's sections, to go to one */
  sections?: TopSection[]; active?: string | null; onSection?: (id: string) => void;
  /** said beside the name, and again when it changes (how many cases, what they are doing) */
  note?: string; className?: string; /** before ✕: what goes from one thing shown to the next */ children?: ReactNode; /** Esc would close it now: its key is said on the button */ esc?: boolean }) {
  const nav = useRef<HTMLElement>(null);
  // the bar is measured again when its sections change, not only their number (the Examples arriving in their kept place)
  const sectionsKey = sections.map((x) => x.id + (x.pending ? '?' : '')).join('|');
  // the sections that don't fit: an edge fades where there are more, and the one in view is scrolled into the bar
  const [more, setMore] = useState<{ start: boolean; end: boolean }>({ start: false, end: false });
  const edges = () => {
    const el = nav.current;
    if (!el) return;
    const start = el.scrollLeft > 1, end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore((m) => (m.start === start && m.end === end ? m : { start, end }));
  };
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    edges();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(edges) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [sectionsKey]);
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    // no section in view (the page's top): the bar from its start
    if (!active) { el.scrollLeft = 0; edges(); return; }
    const link = el.querySelector('[aria-current]') as HTMLElement | null;
    if (!link) return;
    // only the bar scrolls, never the page around it (scrollIntoView would move every scrolled ancestor); 24 px of the
    // fade kept clear on each side
    const fade = 24, l = link.offsetLeft - el.offsetLeft, r = l + link.offsetWidth;
    if (l - fade < el.scrollLeft) el.scrollLeft = Math.max(0, l - fade);
    else if (r + fade > el.scrollLeft + el.clientWidth) el.scrollLeft = r + fade - el.clientWidth;
    edges();
  }, [active, sectionsKey]);
  const pkg = file ? packageOf(file) : null;
  const path = file ? (pkg ? { dir: '', base: pkg } : splitPath(file)) : null;
  return (
    <header className={[styles.topbar, className].filter(Boolean).join(' ')}>
      {/* the name always, then where it is: the file's name stays whole, its folders give way first */}
      <h1 className={styles.title} title={name}>{name}</h1>
      {note !== undefined && <span className={styles.titleNote} role="status">{note}</span>}
      {path && <span className={styles.file} title={file}>{path.dir && <span className={styles.fileDir}>{path.dir}</span>}<span className={styles.fileBase}>{path.base}</span></span>}
      <span className={styles.spacer} />
      {sections.length > 1 && (
        <nav ref={nav} className={styles.sections} aria-label={t('battery.sections')} onScroll={edges} data-more-start={more.start || undefined} data-more-end={more.end || undefined}>
          {sections.map((x) => (
            <Button key={x.id} variant="ghost" size="xs" className={styles.sectionLink} aria-current={active === x.id ? 'location' : undefined} disabled={x.pending} data-pending={x.pending || undefined} onClick={() => onSection && onSection(x.id)}>{x.text}</Button>
          ))}
        </nav>
      )}
      {children}
      <IconButton label={t('battery.close')} shortcut={esc ? KEY_ESC : undefined} tooltipSide="bottom" onClick={onClose}><X aria-hidden="true" /></IconButton>
    </header>
  );
}

interface DockProps {
  tool: Tool;
  onTool: (tool: Tool) => void;
  dark: boolean;
  onDark: (dark: boolean) => void;
}


/** Centers an absolutely positioned element in its parent on whole pixels, so 1 px rings stay sharp. */
function useWholePixelCenter<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const place = () => { el.style.left = Math.round((parent.clientWidth - el.offsetWidth) / 2) + 'px'; };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el); ro.observe(parent);
    return () => ro.disconnect();
  }, []);
  return ref;
}

export function Dock({ tool, onTool, dark, onDark }: DockProps) {
  const ref = useWholePixelCenter<HTMLDivElement>();
  return (
    <Toolbar ref={ref} className={styles.dock} aria-label={t('dock.label')} data-page-dock="">
      <SelectTool label={t('dock.select')} shortcut="V" pressed={tool === 'select'} onClick={() => onTool('select')} />
      <CommentTool shortcut="C" pressed={tool === 'comment'} onClick={() => onTool('comment')} />
      <Separator />
      <DarkTool dark={dark} onDark={onDark} />
    </Toolbar>
  );
}

export function CommentPin({ n, x, y, status = 'new', active, onClick }: { n: number; x: number; y: number; status?: 'new' | 'read' | 'resolved'; active?: boolean; onClick?: () => void }) {
  return <button type="button" className={styles.pin} style={{ left: x, top: y }} data-status={status} data-active={active || undefined} onClick={onClick} aria-label={t('pin.label', { n })}>{n}</button>;
}

export interface ComposerScope { value: string; label: string }

interface ComposerProps {
  x: number;
  y: number;
  destination: string;
  /** what the comment can be about (a spot or the whole screen): the destination line picks it */
  scopes?: ComposerScope[];
  scope?: string;
  onScope?: (value: string) => void;
  onCancel: () => void;
  onAdd: (text: string) => void;
  /** the place it is about (ui/drafts.ts): what is written stays there until it is sent, or thrown away with Cancel or Esc */
  keep: string;
  /** it was sent and is not there yet (the app's source maps are still being read): said on its button */
  sending?: boolean;
  /** text already written in the box (a request the page makes for the designer) */
  initial?: string;
  /** a request to the agent rather than a comment (the page's «Ask the agent», «+», description): its button, its
   *  placeholder, and the destination in the UI's letter, not the code's */
  request?: { send: string; placeholder: string };
  /** the lowest its bottom may go (in its parent's coordinates); past it, it
   *  opens above, its bottom at `above` (or where it is asked to be) */
  limit?: number | null;
  above?: number;
}

export function Composer({ x, y, destination, scopes, scope, onScope, onCancel, onAdd, keep, sending, initial, request, limit, above }: ComposerProps) {
  // a request the page writes for the designer: there to send or change
  const [text, setText] = useState(() => drafts.get(keep) ?? initial ?? '');
  // written for another spot and not sent: it comes selected, so typing replaces it
  const left = useRef(!!drafts.get(keep)).current;
  // a quick one closes the box before there is anything to say
  const [slow, setSlow] = useState(false);
  useEffect(() => { if (!sending) { setSlow(false); return; } const id = window.setTimeout(() => setSlow(true), 200); return () => window.clearTimeout(id); }, [sending]);
  const ref = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // where it opens: at y, or above when its bottom would pass `limit` (measured once drawn, before it is painted)
  const [top, setTop] = useState(y);
  useLayoutEffect(() => {
    const h = box.current ? box.current.offsetHeight : 0;
    const next = limit != null && h && y + h > limit ? Math.max(0, (above ?? y) - h) : y;
    setTop((t) => (t === next ? t : next));
  }, [y, limit, above]);
  useEffect(() => { const el = ref.current; if (!el) return; el.focus({ preventScroll: true }); el.setSelectionRange(left ? 0 : el.value.length, el.value.length); }, []);
  const submit = () => { if (!text.trim() || sending) return; drafts.drop(keep); onAdd(text.trim()); };
  const cancel = () => { drafts.drop(keep); onCancel(); };
  return (
    <div ref={box} className={styles.composer} style={{ left: x, top }} data-composer="" role="dialog" aria-label={t('composer.add')}
      onKeyDown={(e) => {
        // an Escape that closed the scope menu stays there
        if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); cancel(); }
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
      }}>
      {scopes && onScope ? (
        <Menu side="bottom" align="start" label={t('composer.scope')}
          trigger={<button type="button" className={styles.scope} title={destination}><span className={styles.scopeText}>{destination}</span><ChevronDown aria-hidden="true" /></button>}
          items={scopes.map((s) => ({ id: s.value, label: s.label, checked: s.value === scope, onSelect: () => onScope(s.value) }))} />
      ) : <div className={styles.destination} data-request={request ? '' : undefined} title={destination}>{destination}</div>}
      <textarea ref={ref} className={styles.textarea} value={text} readOnly={sending} onChange={(e) => { setText(e.target.value); drafts.set(keep, e.target.value); }} placeholder={request ? request.placeholder : t('composer.placeholder')} rows={3} />
      <div className={styles.actions}>
        <Button variant="ghost" onClick={cancel}>{t('composer.cancel')}</Button>
        <Button variant="accent" disabled={!text.trim()} aria-disabled={sending || undefined} onClick={submit}>{
          // as wide as the longer of the two all along: Cancel does not move under the pointer
          sending === undefined ? (request ? request.send : t('composer.add')) : <span className={styles.steady} data-other={slow ? t('composer.add') : t('composer.adding')}>{slow ? t('composer.adding') : t('composer.add')}</span>}</Button>
        <span className={styles.said} role="status">{slow ? t('composer.adding') : ''}</span>
      </div>
    </div>
  );
}

export interface PanelComment extends ListedComment { caseLabel: string }

interface PanelProps {
  selectedCase?: { name: string; detail: string; chain: string } | null;
  comments: PanelComment[];
  activeComment?: string | null;
  onComment: (id: string) => void;
  onCopy: () => Promise<void> | void;
  /** the designer's actions, as on the app's screen */
  onDone?: (id: string) => Promise<boolean> | void;
  onDelete?: (id: string) => void;
  /** whether there is something to copy (the ones still to do); every comment when not said */
  canCopy?: boolean;
  /** the page's pins hidden, and the button that hides or shows them */
  pinsOff?: boolean;
  onPins?: () => void;
}

export function Panel({ selectedCase, comments, activeComment, onComment, onCopy, onDone, onDelete, canCopy, pinsOff, onPins }: PanelProps) {
  const [copied, setCopied] = useState(false);
  // the comment whose «done» prune's server did not take
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => { if (!copied) return; const id = window.setTimeout(() => setCopied(false), 1500); return () => window.clearTimeout(id); }, [copied]);
  return (
    <aside className={styles.panel} data-prune-page-comments="">
      <div className={styles.panelScroll}>
        <section className={styles.section}>
          <div className={styles.panelHead}>
            <h2 className={styles.sectionTitle}>{t('panel.comments')}</h2>
            {onPins && (
              <Button variant="ghost" size="xs" data-page-pins-toggle="" disabled={!comments.length} onClick={onPins}>
                {pinsOff ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}{pinsOff ? t('screen.showPins') : t('screen.hidePins')}
              </Button>
            )}
          </div>
          {/* the panel shows only with comments: no empty state */}
          {comments.length === 0 ? null : (
            <CommentGroups>
              <CommentGroup>
                {comments.map((c) => (
                  <CommentItem key={c.id} c={c} where={c.caseLabel} active={c.id === activeComment} failed={failed === c.id} onOpen={() => onComment(c.id)}
                    onDone={onDone && (async () => { const ok = await onDone(c.id); setFailed(ok === false ? c.id : null); })}
                    onDelete={onDelete && (() => { setFailed(null); onDelete(c.id); })} />
                ))}
              </CommentGroup>
            </CommentGroups>
          )}
        </section>
      </div>
      <div className={styles.footer}>
        <UndoNotice className={styles.undo} />
        <Button variant="secondary" size="md" wide disabled={canCopy === undefined ? comments.length === 0 : !canCopy} onClick={async () => { await onCopy(); setCopied(true); }}>
          <Copy aria-hidden="true" />
          <span className={styles.swap}>
            <span data-hidden={copied || undefined}>{t('panel.copyMarkdown')}</span>
            <span data-hidden={!copied || undefined} aria-hidden={!copied}>{t('panel.copied')}</span>
          </span>
        </Button>
      </div>
    </aside>
  );
}

export { styles as batteryStyles };

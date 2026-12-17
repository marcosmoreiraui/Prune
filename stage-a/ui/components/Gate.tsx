import { ArrowUp, Component as ComponentIcon, LayoutGrid } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { t } from '../i18n';
import styles from './gate.module.css';

export interface Rect { x: number; y: number; width: number; height: number }

/** Outline drawn outside the element's box, so it never covers a pixel of the component. */
export function GateOutline({ rect, pinned }: { rect: Rect; pinned?: boolean }) {
  const w = pinned ? 2 : 1;
  // an inset line on a box grown by the line width: the line sits just outside the element
  const style: CSSProperties = { transform: `translate(${rect.x - w}px, ${rect.y - w}px)`, width: rect.width + 2 * w, height: rect.height + 2 * w, boxShadow: `inset 0 0 0 ${w}px var(--pr-accent)` };
  return <div className={styles.outline} data-pinned={pinned || undefined} style={style} />;
}

export function ElementLabel({ rect, name, pinned }: { rect: Rect; name: string; pinned?: boolean }) {
  const w = pinned ? 2 : 1;
  const above = rect.y - w - 4 - 24 >= 0;
  const top = Math.round(above ? rect.y - w - 4 - 24 : rect.y + 4);
  const left = Math.round(Math.max(8, Math.min(rect.x - w, window.innerWidth - 8 - Math.min(280, 40 + name.length * 8))));
  return (
    <div className={styles.label} data-pinned={pinned || undefined} style={{ transform: `translate(${left}px, ${top}px)` }}>
      <ComponentIcon aria-hidden="true" />
      <span className={styles.labelText}>{name}</span>
    </div>
  );
}

export interface ChainEntry { id: string; name: string }

interface GatePanelProps {
  rect: Rect;
  name: string;
  parent: string | null;
  onOpen: () => void;
  /** a click with detail 2 on the menu: true when it was the second click of a double click on the app (it
   *  opened the page); two quick clicks on the menu itself stay clicks */
  onSecondClick?: () => boolean;
  onSelectParent: () => void;
  onClose: () => void;
  viewport: { width: number; height: number };
}

// wide enough for «Select parent: SidebarTrigger…» and its shortcut (cut at 280)
const PANEL_W = 336;
const GAP = 8;
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The menu next to the pinned component: its name, "Go to {name}" first and focused, and the way up.
 *  In select mode a click pins and shows it, then ↵ (or a click on it) opens; a double click opens at once. It never covers the component nor an open menu of
 *  the app (the moment being captured). */
export function GatePanel({ rect, name, parent, onOpen, onSecondClick, onSelectParent, onClose, viewport }: GatePanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => { if (ref.current && ref.current.offsetHeight !== height) setHeight(ref.current.offsetHeight); });
  const pos = useMemo(() => {
    const h = height || 120;
    const avoid = [rect, ...Array.from(document.querySelectorAll('[data-radix-popper-content-wrapper]')).map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })];
    const clampY = (y: number) => Math.round(Math.min(Math.max(8, y), viewport.height - 8 - h));
    const clampX = (x: number) => Math.round(Math.min(Math.max(8, x), viewport.width - 8 - PANEL_W));
    const tries = [
      { x: rect.x + rect.width + 2 + GAP, y: clampY(rect.y - 2) },
      { x: rect.x - 2 - GAP - PANEL_W, y: clampY(rect.y - 2) },
      { x: clampX(rect.x), y: rect.y + rect.height + 2 + GAP },
      { x: clampX(rect.x), y: rect.y - 2 - GAP - h },
    ];
    for (const t of tries) {
      const box = { x: t.x, y: t.y, width: PANEL_W, height: h };
      const inside = t.x >= 8 && t.y >= 8 && t.x + PANEL_W <= viewport.width - 8 && t.y + h <= viewport.height - 8;
      if (inside && !avoid.some((r) => overlaps(box, r))) return { x: Math.round(t.x), y: Math.round(t.y) };
    }
    return { x: clampX(tries[0].x), y: clampY(tries[0].y) };
  }, [rect.x, rect.y, rect.width, rect.height, height, viewport.width, viewport.height]);
  // Focus the first item once the panel has its size, but only if nothing of the app has focus: taking
  // it would change the moment (a focused input loses its focus ring). ↵ opens either way.
  useLayoutEffect(() => {
    const a = document.activeElement;
    if (height && (!a || a === document.body || a.tagName === 'PRUNE-ROOT')) ref.current?.querySelector<HTMLButtonElement>('[data-primary]')?.focus({ preventScroll: true });
  }, [name, height > 0]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
    const root = ref.current?.getRootNode() as ShadowRoot | Document | undefined;
    const i = root ? items.indexOf(root.activeElement as HTMLButtonElement) : -1;
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); onSelectParent(); }
  };
  return (
    <div ref={ref} className={styles.panel} role="menu" aria-label={name} data-prune-gate-bar=""
      style={{ transform: `translate(${pos.x}px, ${pos.y}px)`, visibility: height ? undefined : 'hidden' }} onKeyDown={onKeyDown}
      onClickCapture={(e) => { if (e.detail >= 2 && onSecondClick && onSecondClick()) { e.preventDefault(); e.stopPropagation(); } }}>
      <div className={styles.panelName}><ComponentIcon aria-hidden="true" /><span className={styles.itemLabel}>{name}</span></div>
      <button type="button" role="menuitem" className={styles.item} data-primary="" onClick={onOpen}>
        <LayoutGrid aria-hidden="true" />
        <span className={styles.itemLabel}>{t('gate.openCases', { name })}</span>
        <span className={styles.shortcut}>↵</span>
      </button>
      {parent && (
        <button type="button" role="menuitem" className={styles.item} onClick={onSelectParent}>
          <ArrowUp aria-hidden="true" />
          <span className={styles.itemLabel}>{t('gate.selectParentNamed', { name: parent })}</span>
          <span className={styles.shortcut}>⇧↵</span>
        </button>
      )}
    </div>
  );
}


export function Notice({ text, high }: { text: string; /** over a toolbar at the middle of the bottom */ high?: boolean }) {
  return <div className={styles.notice} data-high={high || undefined} role="status">{text}</div>;
}

import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import * as DropdownPrimitive from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import { usePortalContainer } from '../arc/lib/portal';
import styles from './menu.module.css';

export interface MenuItem {
  id: string;
  label: string;
  onSelect?: () => void;
  shortcut?: string;
  icon?: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
}

export interface MenuHeaderItem { id: string; label: string; current?: boolean; onSelect: () => void }

interface MenuProps {
  trigger: ReactElement;
  items: MenuItem[];
  header?: ReactNode;
  /** Items laid out in a row above the list (the component chain); reachable with the arrow keys. */
  headerItems?: MenuHeaderItem[];
  headerLabel?: string;
  headerClassName?: string;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom';
  label?: string;
  /** how far from its trigger (4 by default; the toolbar's: 8 from the toolbar's edge, as its panel) */
  sideOffset?: number;
  onOpenChange?: (open: boolean) => void;
}

/** Radix DropdownMenu styled after Arc. Animates only when opened with the pointer. */
export function Menu({ trigger, items, header, headerItems, headerLabel, headerClassName, align = 'end', side = 'bottom', label, sideOffset = 4, onOpenChange }: MenuProps) {
  const container = usePortalContainer();
  const viaKeyboard = useRef(false);
  const [keyboard, setKeyboard] = useState(false);
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const hasChecks = items.some((i) => i.checked !== undefined);
  const hasIcons = items.some((i) => i.icon);
  // where the focus went outside the menu while it was open or closing (an item's action focused a box)
  const armed = useRef(false);
  const movedTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onIn = (e: FocusEvent) => {
      if (!armed.current) return;
      const el = e.composedPath()[0] as HTMLElement | undefined;
      // not the document, prune's host (focused when a focused node is removed), the menu or its trigger
      if (!el || !(el instanceof HTMLElement) || el === document.body || el.shadowRoot || el.closest('[data-menu-trigger]')) return;
      if (content.current && content.current.contains(el)) return;
      movedTo.current = el;
    };
    // on prune's own root: its host stops focus events before they reach the window
    const root: Document | ShadowRoot = container && container.getRootNode ? (container.getRootNode() as Document | ShadowRoot) : document;
    root.addEventListener('focusin', onIn as EventListener, true);
    return () => root.removeEventListener('focusin', onIn as EventListener, true);
  }, [container]);
  const change = (next: boolean) => {
    if (next) { armed.current = true; movedTo.current = null; setKeyboard(viaKeyboard.current); }
    setOpen(next);
    onOpenChange?.(next);
  };
  // opened with a key, the first item is the one Enter picks. Radix learns of the key from the document, where prune's
  // host does not let it arrive
  useEffect(() => {
    if (!open || !keyboard) return;
    const id = requestAnimationFrame(() => { const c = content.current; const root = c?.getRootNode() as Document | ShadowRoot | undefined; if (c && root && root.activeElement === c) c.querySelector<HTMLElement>('[role="menuitem"]:not([data-disabled])')?.focus(); });
    return () => cancelAnimationFrame(id);
  }, [open, keyboard]);
  // prune stops its own pointer and focus events at the host, so Radix never sees an "outside"
  // pointerdown that happens inside prune: close here when it lands outside the menu.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      const path = e.composedPath();
      if (content.current && path.includes(content.current)) return;
      if (path.some((n) => n instanceof HTMLElement && n.dataset.menuTrigger === 'open')) return;
      change(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open]);
  return (
    <DropdownPrimitive.Root modal={false} open={open} onOpenChange={change}>
      <DropdownPrimitive.Trigger asChild data-menu-trigger={open ? 'open' : undefined} onPointerDown={() => { viaKeyboard.current = false; }} onKeyDown={() => { viaKeyboard.current = true; }}>
        {trigger}
      </DropdownPrimitive.Trigger>
      <DropdownPrimitive.Portal container={container}>
        <DropdownPrimitive.Content ref={content}
          // an item that moved the focus on (the «+»'s Variant opens a box and focuses it): it goes back there; Radix gives it
          // to the trigger only when nothing outside the menu took it (the item the pointer left took the
          // focus back into the closing menu, and Radix then gave it to the «+», measured on Ant's Button page)
          onCloseAutoFocus={(e) => { const m = movedTo.current; movedTo.current = null; armed.current = false; if (m && m.isConnected) { e.preventDefault(); m.focus({ preventScroll: true }); } }}
          onKeyDown={(e) => { if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); change(false); } }}
          onBlur={(e) => { const to = e.relatedTarget as Node | null; if (to && content.current && !content.current.contains(to)) change(false); }}
          className={styles.menu} data-keyboard={keyboard || undefined} side={side} align={align} sideOffset={sideOffset} collisionPadding={8} loop aria-label={label}>
          {header && <div className={styles.header}>{header}</div>}
          {headerItems && (
            <div className={[styles.header, headerClassName].filter(Boolean).join(' ')} role="group" aria-label={headerLabel}>
              {headerItems.map((h, i) => (
                <Fragment key={h.id}>
                  {i > 0 && <span className={styles.headerSep} aria-hidden="true">›</span>}
                  <DropdownPrimitive.Item className={styles.headerItem} aria-current={h.current || undefined} onSelect={h.onSelect}>{h.label}</DropdownPrimitive.Item>
                </Fragment>
              ))}
            </div>
          )}
          {(header || headerItems) && <DropdownPrimitive.Separator className={styles.separator} />}
          {items.map((item) => (
            <Fragment key={item.id}>
              {item.separatorBefore && <DropdownPrimitive.Separator className={styles.separator} />}
              <DropdownPrimitive.Item className={styles.item} disabled={item.disabled} onSelect={item.onSelect}>
                {hasChecks && <span className={styles.check} aria-hidden="true">{item.checked && <Check />}</span>}
                {hasIcons && <span className={styles.icon} aria-hidden="true">{item.icon}</span>}
                <span className={styles.label}>{item.label}</span>
                {item.shortcut && <span className={styles.shortcut}>{item.shortcut}</span>}
              </DropdownPrimitive.Item>
            </Fragment>
          ))}
        </DropdownPrimitive.Content>
      </DropdownPrimitive.Portal>
    </DropdownPrimitive.Root>
  );
}

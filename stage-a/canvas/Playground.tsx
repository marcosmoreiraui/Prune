// The main example's playground: a
// control per design prop the page varies, with every value it knows. Changing one draws the main example again with
// those props on top of the opened use; nothing else on the page is rebuilt. A preview: the app's code is not changed.
import type { Key } from '../ui/i18n';
import { t } from '../ui/i18n';
import { Button } from '../ui/components/controls';
import { batteryStyles as b } from '../ui/components/Battery';
import { propWords } from './words';

import type { ContentPick } from '../runtime/variants';
export type { ContentPick };

export interface PlayControl { prop: string; kind: 'values' | 'flag' | 'slot' | 'content'; values: (string | null)[]; current: number; def: string | null; generic: boolean;
  /** the playground offers an icon of the app's here (icon-slots.ts: a use, the styles or the type says so) */ icon?: boolean;
  /** which of them (for measuring) */ iconSignals?: string[];
  /** a content control's start: the icon the opened use has there, with its text or alone, and its text as the app wrote it */ start?: { mode: ContentPick['mode']; icon: number; text?: string } }

// sizes, in px: the layout reserves this room at the bottom of the main example's box (canvas/layout.ts, `playground`).
// The strip has prune's own surface, a 1 px line and TOP above its header (never prune's text on the
// app's background); its bottom padding is the box's
const W = 184, GAP_X = 16, ROW = 52, GAP_Y = 12, HEAD = 28, HEAD_GAP = 12, TOP = 1 + 12;
export function playHeight(n: number, width: number): number {
  if (!n) return 0;
  const per = Math.max(1, Math.floor((width + GAP_X) / (W + GAP_X)));
  const rows = Math.ceil(n / per);
  return TOP + HEAD + HEAD_GAP + rows * ROW + (rows - 1) * GAP_Y;
}

/** a text slot takes one cell, or three with the app's icons (its text, text or icon, which icon) */
export const playCount = (controls: PlayControl[], icons: string[]): number => controls.reduce((n, c) => n + (c.kind === 'content' && c.icon && icons.length ? 3 : 1), 0);
const MODES: ContentPick['mode'][] = ['text', 'iconText', 'icon'];
const modeKey = (m: ContentPick['mode']): Key => (m === 'text' ? 'battery.play.mode.text' : m === 'iconText' ? 'battery.play.mode.iconText' : 'battery.play.mode.icon');
/** a slot's pick before the designer touches it: the app's own text there, and the icon the opened use has there, if any */
// (a slot with no text of the app's, an icon-only one, starts with the page's word for when text is turned on)
export const contentDefault = (c?: PlayControl): ContentPick => ({ text: (c && c.start && c.start.text) || t('battery.ex.sampleText'), mode: (c && c.start && c.start.mode) || 'text', icon: (c && c.start && c.start.icon) || 0 });
/** an icon of the app's by its component's name; one with no name says so */
export const iconName = (name: string): string => name || t('battery.play.iconUnnamed');
/** a text slot's pick, said for a comment: “Save”, icon Download + “Save”, icon Download */
export function contentLabel(c: ContentPick, icons: string[]): string {
  const icon = c.icon < icons.length ? iconName(icons[c.icon]) : '';
  if (c.mode === 'text' || !icon) return t('battery.play.textOnly', { text: c.text });
  return c.mode === 'icon' || !c.text ? t('battery.play.iconOnly', { name: icon }) : t('battery.play.iconAndText', { name: icon, text: c.text });
}

/** how a value reads in its control: «not set», On / Off, a slot's content, or the value, «· default» after the default,
 * as the page's grids say it (the playground said «(default)» and the grids «· default») */
export function optionLabel(c: PlayControl, v: string | null): string {
  if (v === null || (v === '' && c.kind !== 'slot')) return t('battery.notSet');
  if (c.kind === 'slot') return t(c.generic ? 'battery.setSample' : 'battery.set');
  const text = c.kind === 'flag' ? t((v === 'true' ? 'battery.play.on' : 'battery.play.off') as Key) : v;
  return c.def !== null && v === c.def ? t('battery.valueDefault', { value: text }) : text;
}

/** A text slot's three fields, named for a designer: React's own slot (`children`, what goes inside the component) by
 * what it holds, «Text», «Content», «Icon»; a prop of the component's own by its name in words («children
 * content»). `children` is React's name for what goes between the tags, the same in every library: the one name the page
 * knows, not a library's prop */
export function contentNames(prop: string): { text: string; mode: string; icon: string } {
  if (prop === 'children') return { text: t('battery.play.text'), mode: t('battery.play.content'), icon: t('battery.play.icon') };
  const name = propWords(prop);
  return { text: name, mode: t('battery.play.slotContent', { prop: name }), icon: t('battery.play.slotIcon', { prop: name }) };
}

/** Which controls show first and which wait under «More» (the playground spoke to
 * a programmer, 18 controls on a button): first the slots' content and every prop the page saw change the drawing or
 * could not tell; under «More» the props whose cases all looked the same as each other or as the component at its
 * defaults (`quiet`, measured by BatteryScreen on the cases it drew, never by a prop's name). A prop the designer moved
 * stays in view */
/** Before the page has judged them (`quiet` null: it is still drawing), every prop but the slots' content waits under
 * «Show N more», so the playground never folds at once when the page settles; a prop the page then
 * sees change comes into view. One alone under «more» is shown: a button that opens one control is a click for nothing */
export function playOrder(controls: PlayControl[], quiet: Set<string> | null, picked: Set<string>): { first: PlayControl[]; more: PlayControl[] } {
  const later = (c: PlayControl) => c.kind !== 'content' && (quiet ? quiet.has(c.prop) : true) && !picked.has(c.prop);
  const more = controls.filter(later);
  if (more.length === 1) return { first: controls.filter((c) => c.kind === 'content').concat(controls.filter((c) => c.kind !== 'content')), more: [] };
  return { first: [...controls.filter((c) => c.kind === 'content'), ...controls.filter((c) => c.kind !== 'content' && !later(c))], more };
}

/** the value a control shows: the designer's pick, else «not set» when the picks cleared it, else the opened use's */
export function shownIndex(c: PlayControl, picks: Record<string, number>, cleared: string[]): number {
  if (c.prop in picks) return picks[c.prop];
  if (cleared.includes(c.prop)) { const i = c.values.indexOf(null); return i >= 0 ? i : c.current; }
  return c.current;
}

export function Playground({ controls, more = 0, open = false, onOpen, picks, cleared, content, icons, onPick, onContent, onReset, style }: {
  /** the controls shown, in order (playOrder: the first ones, then those under «More» when it is open) */
  controls: PlayControl[];
  /** how many wait under «More», and whether it is open */ more?: number; open?: boolean; onOpen?: (open: boolean) => void;
  picks: Record<string, number>; cleared: string[]; content: Record<string, ContentPick>; icons: string[];
  onPick: (prop: string, index: number) => void; onContent: (prop: string, c: ContentPick, typed: boolean) => void; onReset: () => void; style: React.CSSProperties;
}) {
  const field = (key: string, label: string, picked: boolean, control: React.ReactNode, off = false) => (
    <label key={key} className={b.playField} style={{ height: ROW }} data-picked={(picked && !off) || undefined} data-off={off || undefined}>
      <span className={b.playLabel} title={label}>{label}</span>
      {control}
    </label>
  );
  const contentFields = (c: PlayControl) => {
    const start = contentDefault(c);
    const pick = content[c.prop] || start;
    const set = (x: Partial<ContentPick>, typed = false) => onContent(c.prop, { ...pick, ...x }, typed);
    // each cell is marked changed by its own value: the text against the page's word, the icon cells by an icon
    const textChanged = pick.text !== start.text, withIcon = pick.mode !== 'text';
    const iconChanged = pick.mode !== start.mode || (withIcon && pick.icon !== start.icon);
    const offer = !!c.icon && icons.length > 0;
    const textOff = pick.mode === 'icon' && offer;
    const names = contentNames(c.prop);
    const out = [field(c.prop, names.text, textChanged,
      <input className={b.playSelect} data-play={c.prop} data-play-text="" data-picked={textChanged || undefined} value={pick.text} disabled={textOff}
        placeholder={t('battery.play.noText')} spellCheck={false} autoComplete="off"
        // the page's word is replaced, not edited: one click and type
        onFocus={(e) => { if (!textChanged) e.currentTarget.select(); }}
        onChange={(e) => set({ text: e.target.value }, true)} />, textOff)];
    if (!offer) return out;
    out.push(field(c.prop + ':mode', names.mode, pick.mode !== start.mode,
      <select className={b.playSelect} data-play-mode={c.prop} data-picked={pick.mode !== start.mode || undefined} value={pick.mode} onChange={(e) => set({ mode: e.target.value as ContentPick['mode'] })}>
        {MODES.map((m) => <option key={m} value={m}>{t(modeKey(m))}</option>)}
      </select>));
    // picking an icon with none on puts it beside the text; with none on, the select shows none
    out.push(field(c.prop + ':icon', names.icon, iconChanged && withIcon,
      <select className={b.playSelect} data-play-icon={c.prop} data-picked={(iconChanged && withIcon) || undefined} value={withIcon ? pick.icon : -1}
        onChange={(e) => set({ icon: Number(e.target.value), mode: withIcon ? pick.mode : 'iconText' })}>
        {!withIcon && <option value={-1} disabled>{t('battery.play.noIcon')}</option>}
        {icons.map((name, i) => <option key={i} value={i}>{iconName(name)}</option>)}
      </select>));
    return out;
  };
  return (
    <div className={b.play} style={style} data-playground="">
      <div className={b.playHead}>
        <span className={b.playTitle}>{t('battery.play.title')}</span>
        <Button variant="ghost" size="xs" disabled={!Object.keys(picks).length && !Object.keys(content).length} onClick={onReset} data-play-reset="">{t('battery.play.reset')}</Button>
      </div>
      <div className={b.playGrid} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${W}px, 1fr))`, columnGap: GAP_X, rowGap: GAP_Y }}>
        {controls.map((c) => c.kind === 'content' ? contentFields(c) : (
          <label key={c.prop} className={b.playField} style={{ height: ROW }} data-picked={c.prop in picks || undefined}>
            {/* in words («Loading position»); the code's name on hover */}
            <span className={b.playLabel} title={c.prop}>{propWords(c.prop)}</span>
            <select className={b.playSelect} data-play={c.prop} data-picked={c.prop in picks || undefined} value={shownIndex(c, picks, cleared)}
              onChange={(e) => onPick(c.prop, Number(e.target.value))}>
              {c.values.map((v, i) => <option key={i} value={i}>{optionLabel(c, v)}</option>)}
              {c.kind === 'slot' && c.icon && icons.map((name, i) => <option key={'i' + i} value={c.values.length + i}>{t('battery.play.iconOnly', { name: iconName(name) })}</option>)}
            </select>
          </label>
        ))}
        {/* at the grid's end, where the controls it opens appear: it never moves Reset */}
        {more > 0 && onOpen && (
          <div className={b.playMore} style={{ height: ROW }}>
            <Button variant="ghost" size="xs" aria-expanded={open} onClick={() => onOpen(!open)} data-play-more="">{open ? t('battery.play.less') : t('battery.play.more', { n: more })}</Button>
          </div>
        )}
      </div>
    </div>
  );
}

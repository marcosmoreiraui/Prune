// Layout of the battery canvas: the reference on top, then one row per
// family. Frames keep the real size of the case plus a 20 px margin.
export interface Size { width: number; height: number }
export interface FrameBox { id: string; x: number; y: number; width: number; height: number }
export interface FamilyRow { id: string; title: { x: number; y: number }; frames: FrameBox[]; identicalAt?: { x: number; y: number } }
export interface Layout { rows: FamilyRow[]; width: number; height: number }

export const PAD = 20; // around the component inside a frame
const MARGIN = 40, TITLE_GAP = 24, FRAME_TITLE = 24, FRAME_GAP = 32, ROW_GAP = 48;

// k scales the room titles take (1 on the page, read at 100 %).
export function layoutRows(rows: { id: string; frames: { id: string; size: Size }[]; hidden: number }[], k = 1): Layout {
  const TITLE_GAP_K = TITLE_GAP * k, FRAME_TITLE_K = FRAME_TITLE * k, ROW_GAP_K = ROW_GAP * k, TITLE_H = 20 * k;
  let y = MARGIN;
  let maxW = 0;
  const out: FamilyRow[] = [];
  for (const r of rows) {
    const title = { x: MARGIN, y };
    y += TITLE_H + TITLE_GAP_K;
    let x = MARGIN;
    let rowH = 0;
    const frames: FrameBox[] = [];
    for (const f of r.frames) {
      frames.push({ id: f.id, x, y: Math.round(y + FRAME_TITLE_K), width: f.size.width, height: f.size.height });
      x += f.size.width + FRAME_GAP;
      rowH = Math.max(rowH, FRAME_TITLE_K + f.size.height);
    }
    const row: FamilyRow = { id: r.id, title, frames };
    if (r.hidden) { row.identicalAt = { x, y: Math.round(y + FRAME_TITLE_K) }; x += 160 * k; rowH = Math.max(rowH, FRAME_TITLE_K + 24 * k); }
    maxW = Math.max(maxW, x - FRAME_GAP + MARGIN);
    y = Math.round(y + rowH + ROW_GAP_K);
    out.push(row);
  }
  return { rows: out, width: maxW, height: Math.round(y - ROW_GAP_K + MARGIN) };
}

// Frames in reading order, wrapping at maxWidth (world units). One title per frame; k scales the room
// titles take (1 on the page).
export interface FlowLayout { frames: FrameBox[]; width: number; height: number }
export function layoutFlow(items: { id: string; size: Size }[], maxWidth: number, k = 1): FlowLayout {
  const TITLE = 28 * k, GAP_X = 40, GAP_Y = 32 * k;
  let x = MARGIN, y = MARGIN + TITLE, rowH = 0, maxW = 0;
  const frames: FrameBox[] = [];
  for (const it of items) {
    if (x > MARGIN && x + it.size.width > maxWidth) { x = MARGIN; y = Math.round(y + rowH + GAP_Y + TITLE); rowH = 0; }
    frames.push({ id: it.id, x: Math.round(x), y: Math.round(y), width: it.size.width, height: it.size.height });
    x += it.size.width + GAP_X;
    rowH = Math.max(rowH, it.size.height);
    maxW = Math.max(maxW, x - GAP_X + MARGIN);
  }
  return { frames, width: maxW, height: Math.round(y + rowH + MARGIN) };
}

// The documentation page (like vercel.com/geist/button): the component's name on top,
// then one section per property, its title above a box that holds its examples. Inside a box the
// examples have a label above them; a matrix (a style prop × states) gets row headers to the left. A
// section without rows wraps when it is wider than the page. Every box is as wide as the widest one, so
// the page reads as one column. Headers' room is multiplied by k (1 on the page, read at 100 %). A row with a frame that has a note (the tests applied to it) gets room
// for one line below. Lines about the whole page go at the end, whole: each wraps on words to the column.
export interface GridItem { id: string; size: Size; /** said after its section's title (how much smaller it is shown) */ sectionNote?: string; /** said small after its section's title (what its cases have on) */ sectionAside?: string; /** the part of the battery it belongs to (variants, related, similar), titled once */ group?: string; groupLabel?: string; section: string; sectionLabel: string; row: string | null; col: string; colLabel: string; isDefault?: boolean; note?: boolean }
export interface GridHeader { kind: 'title' | 'description' | 'prose' | 'add' | 'group' | 'section' | 'footer' | 'col' | 'row' | 'playground'; text: string; x: number; y: number; width: number; isDefault?: boolean
  /** a section's note after its title, and the section it belongs to */ note?: string; section?: string
  /** said small after a section's title */ aside?: string
  /** a last line's missing variant, before its reason, and the width of the names' column */ name?: string; nameWidth?: number
  /** a last line's button (ask the agent for the missing variant), its label and what it asks */ action?: string; ask?: { prop: string; values?: string[]; inCode?: boolean } }
/** one of the page's last lines: a reason, after a name when it is about one missing variant, and a button after it */
export interface FootItem { name?: string; text: string; action?: string; ask?: { prop: string; values?: string[]; inCode?: boolean } }
export interface GridLayout { frames: FrameBox[]; headers: GridHeader[]; /** one per section, behind its examples */ boxes: { section: string; x: number; y: number; width: number; height: number }[]; /** the cells of each grid, one per example (Propstar-like), with the example's id */ cells: { x: number; y: number; width: number; height: number; id?: string }[];
  /** one per section: where its grid runs (top to bottom) and how far right it goes. A grid wider than the
   *  column (`right` past `clip`) scrolls sideways inside its section; the page never grows past the column */
  bands: { section: string; top: number; bottom: number; left: number; right: number; clip: number; /** where the scrolling part starts: row names stay put to its left */ start: number; /** the grid's last row ends here (its section's padding below) */ gridBottom: number; /** the section's title, if it has one */ label?: string }[];
  width: number; height: number }
const charW = 7.2; // ~13 px UI text, screen px per character
// lines a text takes at a width, wrapping on spaces like the browser does (a word longer than the width
// takes its own line)
export function wrapLines(text: string, width: number, measure: (s: string) => number): number {
  let lines = 1, cur = '';
  for (const w of text.split(' ')) {
    const next = cur ? cur + ' ' + w : w;
    if (cur && measure(next) > width) { lines++; cur = w; } else cur = next;
  }
  return lines;
}
// Lines a text takes when it wraps at spaces and a word wider than the width breaks anywhere (CSS `overflow-wrap:
// anywhere`): the word is cut a character at a time where the line is full
export function breakLines(text: string, width: number, measure: (s: string) => number): number {
  let lines = 1, cur = '';
  for (const w of text.split(' ')) {
    const next = cur ? cur + ' ' + w : w;
    if (measure(next) <= width) { cur = next; continue; }
    if (cur && measure(w) <= width) { lines++; cur = w; continue; }
    // the word does not fit on a line of its own: it starts a line (the space is a break before it) and breaks a
    // character at a time
    if (cur) lines++;
    let line = '';
    for (const ch of w) {
      if (line && measure(line + ch) > width) { lines++; line = ch; } else line += ch;
    }
    cur = line;
  }
  return lines;
}
export const BOX_PAD = 24;
/** the main example's box, at least this tall (in a taller one a small
 *  component sat alone in a tall empty box) */
const MAIN_H = 160;
/** between two of the last lines, and room below the last for the dock (52 px and its 16 px margin, plus 32) */
const FOOT_GAP = 12, FOOT_END = 100;
/** between a last line's name and its reason (px) */
export const FOOT_NAME_GAP = 16;
/** the widest the last lines get (px, about 90 characters of 13 px text) */
export const FOOT_MAX = 640;
/** room a last line's button takes past its label: its gap and padding, measured as spaces of 13 px text */
const ACTION_PAD = '      ';
/** a name at weight 500 against the regular text it is measured in */
const NAME_WEIGHT = 1.06;
/** the widest a column label makes its column (px): a longer one ends in «…» and shows whole on hover */
export const MAX_LABEL_W = 360;
export function layoutGrid(items: GridItem[], maxWidth: number, k = 1, labelWidth = (s: string) => s.length * charW, footer: (string | FootItem)[] = [], defaultLabel = 'default', footerWidth: (s: string) => number = labelWidth, title?: string, page: { description?: boolean; add?: boolean; /** the description's height once the .md has one */ descriptionHeight?: number;
  /** the .md's sections, in order after the page's own: a title, text as tall as `height` says at a width, then its variants */
  doc?: { id: string; title: string; height: (width: number) => number }[];
  /** the main example's playground: its controls under the example, in the same box, as tall as this says
   *  at the box's inner width */
  playground?: (width: number) => number } = {}): GridLayout {
  const DESCRIPTION = 76 * k, ADD = 40 * k, CELL_X = 32, CELL_Y = 24;
  const PAGE_TITLE = 64 * k, GROUP_TITLE = 40 * k, SEC_TITLE = 36 * k, SEC_GAP = 48 * k, COL_HEAD = 28 * k, NOTE = 24 * k, ROW_GAP = 16 * k, GAP_X = 32, FOOT_LINE = 20 * k;
  const frames: FrameBox[] = [];
  const headers: GridHeader[] = [];
  const boxes: GridLayout['boxes'] = [];
  const cells: GridLayout['cells'] = [];
  const sections: string[] = [];
  const bands: GridLayout['bands'] = [];
  for (const it of items) if (!sections.includes(it.section)) sections.push(it.section);
  let y = MARGIN, right = 0;
  let group: string | undefined;
  if (title) { headers.push({ kind: 'title', text: title, x: MARGIN, y, width: labelWidth(title) * k * 2.6 }); y += PAGE_TITLE; }
  // what the component is for: written in its .md by the agent; empty until then (its width is the page's, set below)
  if (page.description) { headers.push({ kind: 'description', text: '', x: MARGIN, y, width: 0 }); y += page.descriptionHeight ? Math.round(page.descriptionHeight + 24 * k) : DESCRIPTION; }
  const left = MARGIN + BOX_PAD;
  // the page is a column maxWidth wide: its content ends one margin before
  const colRight = Math.max(maxWidth - MARGIN, MARGIN + 200);
  // the .md's sections go last, in its order, also those with text only
  const docIds = (page.doc || []).map((d) => d.id);
  const order = [...sections.filter((s) => !docIds.includes(s)), ...docIds];
  for (const s of order) {
    const its = items.filter((i) => i.section === s);
    const doc = (page.doc || []).find((d) => d.id === s);
    if (doc) {
      if (doc.title) { headers.push({ kind: 'section', text: doc.title, x: MARGIN, y, width: labelWidth(doc.title) * k * 1.6 }); y += SEC_TITLE; }
      const h = doc.height(colRight - MARGIN);
      if (h) { headers.push({ kind: 'prose', text: s, x: MARGIN, y, width: 0 }); y += Math.round(h + 16 * k); }
      if (!its.length) { y = Math.round(y - 16 * k + SEC_GAP); continue; }
    }
    // a new part of the battery: its title once, above its first section
    if (its[0].group && its[0].group !== group) {
      group = its[0].group;
      headers.push({ kind: 'group', text: its[0].groupLabel || group, x: MARGIN, y, width: labelWidth(its[0].groupLabel || group) * k * 1.4 });
      y += GROUP_TITLE;
    }
    // a section with no title of its own (designs found in the app, among the variants) takes no room for one
    if (its[0].sectionLabel && !doc) {
      // section titles are 20 px, labels 13 px: room for the larger letters
      const tw = labelWidth(its[0].sectionLabel) * k * 1.6 + (its[0].sectionNote ? 8 + labelWidth(its[0].sectionNote) * k * 1.2 : 0) + (its[0].sectionAside ? 8 + labelWidth(its[0].sectionAside) * k : 0);
      headers.push({ kind: 'section', text: its[0].sectionLabel, x: MARGIN, y, width: tw, ...(its[0].sectionNote ? { note: its[0].sectionNote, section: s } : {}), ...(its[0].sectionAside ? { aside: its[0].sectionAside } : {}) });
      y += SEC_TITLE;
    }
    const boxY = y;
    // the main example alone has no label above it: no room for one
    const labelled = its.some((i) => i.colLabel);
    // a grid (labelled) starts where its title does, with no box around it; the main example
    // sits in a box with its padding
    const gx = labelled ? MARGIN : left;
    const pad = labelled ? 0 : BOX_PAD;
    let secRight = 0, secStart = gx;
    y += pad;
    const rows: (string | null)[] = [];
    const cols: string[] = [];
    for (const it of its) { if (!rows.includes(it.row)) rows.push(it.row); if (!cols.includes(it.col)) cols.push(it.col); }
    const hasRows = rows.some((r) => r != null);
    // a row header is its value and, for the default one, the word "default" after it
    const rowW = (r: string | null) => labelWidth(r || '') + (its.some((i) => i.row === r && i.isDefault) ? 8 + labelWidth(defaultLabel) : 0);
    const rowHeadW = hasRows ? Math.max(...rows.map(rowW)) * k + 24 * k : 0;
    secStart = gx + rowHeadW;
    const cell = (r: string | null, c: string) => its.find((i) => i.row === r && i.col === c);
    // a long label (the code an Example computes) widens its column up to MAX_LABEL_W at most: past that it ends in
    // «…» and is whole on hover
    const ownW = (c: string) => Math.max(Math.min(labelWidth(its.find((i) => i.col === c)!.colLabel), MAX_LABEL_W) * k, ...its.filter((i) => i.col === c).map((i) => i.size.width));
    // a row of values with no row names: every cell as wide as the widest
    const evenW = !hasRows && labelled ? Math.max(...cols.map(ownW)) : 0;
    const colW = (c: string) => evenW || ownW(c);
    // split the columns into lines that fit (sections without rows only), the same number in each line
    // (no value left alone on a line of its own)
    const lines: string[][] = [];
    let line: string[] = [], lw = 0;
    for (const c of cols) {
      const w = colW(c) + (labelled ? CELL_X : GAP_X);
      if (!hasRows && line.length && gx + lw + w > colRight) { lines.push(line); line = []; lw = 0; }
      line.push(c); lw += w;
    }
    if (line.length) lines.push(line);
    // as even as it gets: the first lines one value more than the rest (7 on 3 lines: 3, 2, 2)
    if (lines.length > 1) { const n = lines.length, base = Math.floor(cols.length / n), extra = cols.length % n; lines.length = 0; let i = 0; for (let l = 0; l < n; l++) { const k = base + (l < extra ? 1 : 0); lines.push(cols.slice(i, i + k)); i += k; } }
    // a grid like Figma's Propstar: values named on the axes, one cell per example, the example
    // centred in it. The main example alone is not a grid
    for (const ln of lines) {
      // the main example alone: centred in its box
      const alone = !labelled && ln.length === 1 && rows.length === 1;
      // wider than its box: from the box's start, and the band scrolls to its end (centred, its start was cut off)
      let x = alone ? Math.max(gx, Math.round((gx + colRight - BOX_PAD - colW(ln[0])) / 2)) : gx + rowHeadW + (labelled ? CELL_X / 2 : 0);
      const xs = ln.map((c) => { const at = x; x += colW(c) + (labelled ? CELL_X : GAP_X); return at; });
      if (labelled) {
        ln.forEach((c, i) => { const it = its.find((j) => j.col === c)!; headers.push({ kind: 'col', text: it.colLabel, x: xs[i], y, width: colW(c), isDefault: !hasRows && it.isDefault }); });
        y += COL_HEAD;
      }
      for (const r of rows) {
        const present = ln.map((c) => cell(r, c)).filter(Boolean) as GridItem[];
        if (!present.length) continue;
        let h = 0;
        ln.forEach((c) => { const it = cell(r, c); if (it) h = Math.max(h, it.size.height); });
        const top = labelled ? y + CELL_Y / 2 : y;
        if (hasRows && r != null) { const it = its.find((i) => i.row === r)!; headers.push({ kind: 'row', text: r, x: gx, y: Math.round(top + h / 2 - 10 * k), width: rowHeadW - 16 * k, isDefault: it.isDefault }); }
        ln.forEach((c, i) => {
          const it = cell(r, c);
          if (labelled) cells.push({ x: Math.round(xs[i] - CELL_X / 2), y: Math.round(y), width: Math.round(colW(c) + CELL_X), height: Math.round(h + CELL_Y), ...(it ? { id: it.id } : {}) });
          if (!it) return;
          // the main example: its box at least MAIN_H tall, the example in its middle
          const room = alone ? Math.max(h, MAIN_H - 2 * BOX_PAD) : h;
          frames.push({ id: it.id, x: Math.round(xs[i] + (colW(c) - it.size.width) / 2), y: Math.round(top + (room - it.size.height) / 2), width: it.size.width, height: it.size.height });
          if (alone) h = room;
        });
        y = Math.round(labelled ? y + h + CELL_Y + (present.some((it) => it.note) ? NOTE : 0) : y + h + ROW_GAP);
      }
      secRight = Math.max(secRight, x - (labelled ? CELL_X / 2 : GAP_X) + BOX_PAD);
      if (labelled && ln !== lines[lines.length - 1]) y = Math.round(y + ROW_GAP);
    }
    // the playground's controls, in the main example's box under it
    const playH = s === 'reference' && !labelled && page.playground ? page.playground(colRight - left - BOX_PAD) : 0;
    // a strip as wide as the box, down to its bottom (its own surface: canvas/Playground.tsx)
    if (playH) { const py = Math.round(y - ROW_GAP + BOX_PAD); headers.push({ kind: 'playground', text: '', x: MARGIN, y: py, width: colRight - MARGIN }); y = py + playH + ROW_GAP; }
    const gridBottom = Math.round(y - (labelled ? 0 : ROW_GAP));
    y = Math.round(y - (labelled ? 0 : ROW_GAP) + pad);
    boxes.push({ section: s, x: MARGIN, y: boxY, width: 0, height: y - boxY });
    // the band's right is the grid's own edge (its last cell), not the section's padding after it
    bands.push({ section: s, top: boxY, bottom: y, left: MARGIN, right: Math.round(secRight - BOX_PAD), clip: 0, start: secStart, gridBottom, label: its[0].sectionLabel || undefined });
    right = Math.max(right, secRight);
    y = Math.round(y + SEC_GAP);
  }
  // one column of a fixed width, whatever the component's size: every box as wide as it; a wider grid
  // scrolls inside it
  right = colRight;
  for (const bx of boxes) bx.width = right - MARGIN;
  for (const bd of bands) bd.clip = right;
  for (const hd of headers) if (hd.kind === 'description' || hd.kind === 'prose') hd.width = right - MARGIN;
  const maxW = right + MARGIN;
  // ask the agent for what the code can't say: another variant, a section of text
  if (page.add) { headers.push({ kind: 'add', text: '', x: MARGIN, y, width: right - MARGIN }); y += ADD + SEC_GAP; }
  // the last lines, as wide as the column; room below them for the dock
  // at most FOOT_MAX wide, a line that reads in one go
  const footW = Math.min(right - MARGIN, FOOT_MAX);
  // on the 4 px grid
  y = Math.ceil(y / 4) * 4;
  // a line with a name has it in a column of its own, as wide as the widest name (at
  // most a third of the column), and its reason wraps beside it. Names are medium weight, a little wider than
  // the regular text they are measured in: NAME_WEIGHT makes room for that
  const foot = footer.map((f) => (typeof f === 'string' ? { text: f } as FootItem : f));
  const named = foot.filter((f) => f.name);
  const nameOf = (s: string) => footerWidth(s) * NAME_WEIGHT;
  const nameW = named.length ? Math.ceil(Math.min(footW / 3, Math.max(...named.map((f) => nameOf(f.name!))))) : 0;
  for (const f of foot) {
    // an empty line separates two groups of lines (the props', the Examples'): extra space, no header
    if (!f.text) { y += FOOT_GAP * k; continue; }
    // the button after the reason takes the room of its label and its own padding (ACTION_PAD)
    const said = f.action ? f.text + ' ' + f.action + ACTION_PAD : f.text;
    const lines = f.name ? Math.max(breakLines(f.name, nameW, nameOf), wrapLines(said, footW - nameW - FOOT_NAME_GAP, footerWidth)) : wrapLines(said, footW, footerWidth);
    headers.push({ kind: 'footer', text: f.text, x: MARGIN, y, width: footW * k, ...(f.name ? { name: f.name, nameWidth: nameW * k } : {}), ...(f.action ? { action: f.action, ask: f.ask } : {}) });
    y = Math.round(y + lines * FOOT_LINE + FOOT_GAP * k);
  }
  // the last line ends FOOT_GAP above y; without lines the last section ends SEC_GAP above it
  // with no last lines the last section has the same room below it: the dock never sits over the last cases
  return { frames, headers, boxes, cells, bands, width: maxW, height: Math.round(footer.length ? y - FOOT_GAP * k + FOOT_END : y - SEC_GAP + FOOT_END) };
}

// A grid wider than the column scrolls sideways inside its section. These place what belongs to it (cases,
// cells, labels, notes, pins) by its scroll, and say what of it is out of the visible part.
type Band = GridLayout['bands'][number];
/** the section at y, when its grid is wider than the column (only those scroll) */
export function scrollingBandAt(bands: Band[], y: number): Band | null {
  const bd = bands.find((x) => y >= x.top && y < x.bottom);
  return bd && bd.right > bd.clip ? bd : null;
}
/** how far the grid at y is scrolled, within its range */
export function shiftAt(bands: Band[], scroll: Record<string, number>, y: number): number {
  const bd = scrollingBandAt(bands, y);
  return bd ? Math.min(Math.max(0, scroll[bd.section] || 0), bd.right - bd.clip) : 0;
}
/** what to cut of a box at x (already scrolled), w wide, in the grid at y: from where the grid starts (row
 *  names stay put to its left) to the column's edge. Null when nothing is cut */
export function cutAt(bands: Band[], x: number, w: number, y: number): { left: number; right: number } | null {
  const bd = scrollingBandAt(bands, y);
  if (!bd) return null;
  const left = Math.min(w, Math.max(0, bd.start - x)), right = Math.min(w, Math.max(0, x + w - bd.clip));
  return left || right ? { left, right } : null;
}
/** a point (a comment pin) of the grid at y, out of its visible part */
export function outOfViewAt(bands: Band[], x: number, y: number): boolean {
  const bd = scrollingBandAt(bands, y);
  return !!bd && (x < bd.start || x > bd.clip);
}

/** Where a scrolled grid goes on, the fades over its cases at the band's edges: one per case (its cell, or its
 *  frame where the section has no cells) that the edge cuts, as tall as that case and in its background. Never over
 *  the page between cases (a row's title, the playground): a fade of the case's colour there would be a smear. */
export function edgeFades(bd: Band, shift: number, boxes: { x: number; y: number; width: number; height: number; bg?: string | null }[], size = 32): { side: 'start' | 'end'; x: number; y: number; height: number; bg?: string | null }[] {
  const range = bd.right - bd.clip;
  const out: { side: 'start' | 'end'; x: number; y: number; height: number; bg?: string | null }[] = [];
  for (const r of boxes) {
    if (r.y + r.height <= bd.top || r.y >= bd.gridBottom) continue;
    const x = r.x - shift;
    if (shift > 0 && x < bd.start && x + r.width > bd.start) out.push({ side: 'start', x: bd.start, y: r.y, height: r.height, bg: r.bg });
    if (shift < range && x < bd.clip && x + r.width > bd.clip) out.push({ side: 'end', x: bd.clip - size, y: r.y, height: r.height, bg: r.bg });
  }
  return out;
}

/** The most room a case has on a page this wide: the column, less its margins, the main example's box padding and
 *  the frame's own padding. A component that filled its container in the app is drawn this wide when it was wider. */
export const caseRoom = (pageWidth: number): number => Math.max(200, Math.round(pageWidth - 2 * MARGIN - 2 * BOX_PAD - 2 * PAD));

/** A section with a case taller than this is shown smaller on the page, all its cases at one zoom, as Figma shows
 * frames zoomed out, and whole at a click (a page of dialogs one under the
 *  other read as one long scroll). Small enough that its tallest case fits CASE_H and two of its widest fit side by side
 *  in `room` (the column; a section of one case only has to fit it), never under SHRINK_MIN. The main example is never shown smaller: it is the component as it is. */
export const CASE_H = 320, SHRINK_MIN = 0.5;
/** A zoom above this is not worth it: the section is shown at 100 % (at 80 % and 88 % a
 *  page read as a size that is not the real one for little room gained). Measured on shadcn-admin:
 * of its four shrunk sections, States at 80 % and On / off and Slots at
 *  88 % go back to 100 %; On / off at 51 % (Dialog) stays */
export const SHRINK_MAX = 0.75;
export function sectionShrink(sizes: Size[], room: number): number {
  if (!sizes.length) return 1;
  const tall = Math.max(...sizes.map((x) => x.height)), wide = Math.max(...sizes.map((x) => x.width));
  if (tall <= CASE_H) return 1;
  const s = Math.max(SHRINK_MIN, Math.min(1, Math.floor(Math.min(CASE_H / tall, (sizes.length > 1 ? room / 2 - 32 : room) / wide) * 100) / 100));
  return s > SHRINK_MAX ? 1 : s;
}

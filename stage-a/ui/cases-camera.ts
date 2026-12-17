// Where each case goes on the canvas of a review, and what its camera shows. A place is in the cases' own
// pixels; the camera puts it on the window: `x + place * k`.
export interface Camera { x: number; y: number; k: number }
export interface Box { left: number; top: number; width: number; height: number }
export interface Placed { boxes: Box[]; groups: { left: number; top: number; width: number; last: boolean }[]; width: number; height: number }
export interface Plan { columns: number; row: number; first: number }
export interface Room { width: number; height: number; top: number; bottom: number; side: number }

const GAP = 64;
const GROUP_GAP = 200;
export const MOST = 2;
/** how wide a case is at least on the window to have its name over it */
export const NAMED = 72;
/** how wide for every name to be whole in two lines, between that and `most`; a longer name ends in «…». `measure`: the width
 *  of a text; `beside`: what goes before the name */
export function widthForNames(names: { name: string; beside: number }[], measure: (text: string) => number, most: number): number {
  let width = NAMED;
  for (const { name, beside } of names) {
    const words = name.trim().split(/\s+/);
    // the best place to break it in two: the widest of the two lines, at its least
    let best = beside + measure(name);
    for (let i = 1; i < words.length; i++) best = Math.min(best, Math.max(beside + measure(words.slice(0, i).join(' ')), measure(words.slice(i).join(' '))));
    width = Math.max(width, Math.ceil(best));
  }
  return Math.min(width, Math.max(NAMED, most));
}
/** what a name of two lines and the line under it take over a case, on the window. Always: a case that gets its line after
 *  a change does not move the rest */
export const NAME = 72;

/** the groups one beside the other while they fit in the plan's columns, each with its cases in rows. `sizes`: the cases' real
 *  heights, by group; a row is as tall as its tallest */
export function place(sizes: number[][], width: number, { columns, row: over, first }: Plan): Placed {
  const boxes: Box[] = []; const groups: Placed['groups'] = [];
  let x = 0, y = 0, used = 0, tall = 0, right = 0;
  for (const g of sizes) {
    const cols = Math.min(columns, g.length);
    if (used && used + cols > columns) { groups[groups.length - 1].last = true; y += tall; x = 0; used = 0; tall = 0; }
    groups.push({ left: x, top: y, width: cols * (width + GAP) - GAP, last: false });
    let top = y;
    for (let i = 0; i < g.length; i += cols) {
      const row = g.slice(i, i + cols);
      top += i ? over : first;
      row.forEach((height, j) => boxes.push({ left: x + j * (width + GAP), top, width, height }));
      top += Math.max(...row);
    }
    right = Math.max(right, x + cols * (width + GAP) - GAP);
    tall = Math.max(tall, top - y);
    x += cols * (width + GAP) - GAP + GROUP_GAP; used += cols;
  }
  // nothing at its right: its name can go on past its cases
  if (groups.length) groups[groups.length - 1].last = true;
  return { boxes, groups, width: right, height: y + tall };
}

const inside = (r: Room) => ({ width: Math.max(80, r.width - 2 * r.side), height: Math.max(80, r.height - r.top - r.bottom) });

/** the room over the cases for their names, which keep their size on the window: the farther, the more of the canvas
 *  they take */
export function spaced(sizes: number[][], width: number, columns: number, room: Room, name = NAME, named = NAMED): Plan {
  const row = 112, first = 184;
  let plan: Plan = { columns, row, first };
  for (let i = 0; i < 6; i++) {
    // farther than this the names are not shown: no room is kept for them
    const k = Math.max(seeAll(place(sizes, width, plan), room).k, Math.min(1, named / width));
    // the group's name is over the cases', and clear of the group above
    plan = { columns, row: Math.max(row, name / k), first: Math.max(first, (name + 56) / k) };
  }
  return plan;
}

/** the columns that show all the cases biggest. By the size of a screen, not by what each case grew to: they do not
 *  change column while they load */
export function columnsFor(counts: number[], width: number, height: number, room: Room, named = NAMED): number {
  const total = counts.reduce((a, b) => a + b, 0);
  const sizes = counts.map((n) => Array(n).fill(height) as number[]);
  let best = 1, most = 0;
  for (let columns = 1; columns <= total; columns++) {
    const p = place(sizes, width, spaced(sizes, width, columns, room, NAME, named));
    if (columns > 1 && inside(room).width / p.width * width < named) break;
    const { k } = seeAll(p, room);
    if (k > most * 1.001) { most = k; best = columns; }
  }
  return best;
}

/** everything, in the middle */
export function seeAll(p: { width: number; height: number }, room: Room): Camera {
  const r = inside(room);
  const k = Math.min(1, r.width / p.width, r.height / p.height);
  return { k, x: room.side + (r.width - p.width * k) / 2, y: room.top + (r.height - p.height * k) / 2 };
}

/** what it opens with: everything, unless the cases would be too small to have a name. Then from the top, as wide as the
 *  window, and the rest is farther down */
export function overview(p: { width: number; height: number }, width: number, room: Room, named = NAMED): Camera {
  const all = seeAll(p, room), r = inside(room);
  const k = Math.min(1, r.width / p.width, Math.max(all.k, named / width));
  return k <= all.k ? all : { k, x: room.side + (r.width - p.width * k) / 2, y: room.top };
}

/** one case: whole when it is as tall as a screen; a taller one from its top, as wide as a screen's would be */
export function seeOne(b: Box, screen: number, room: Room): Camera {
  const r = inside(room);
  const k = Math.min(1, r.width / b.width, r.height / Math.min(b.height, screen));
  const spare = r.height - b.height * k;
  return { k, x: room.side + (r.width - b.width * k) / 2 - b.left * k, y: room.top + Math.max(0, spare / 2) - b.top * k };
}

/** closer or farther with the point under the pointer still */
export function zoomAt(c: Camera, k: number, x: number, y: number, least: number): Camera {
  const to = Math.max(least, Math.min(MOST, k));
  return { k: to, x: x - (x - c.x) * (to / c.k), y: y - (y - c.y) * (to / c.k) };
}

/** never so far that nothing is left in sight */
export function keepInSight(c: Camera, p: { width: number; height: number }, win: { width: number; height: number }): Camera {
  const m = 80;
  return { k: c.k, x: Math.min(win.width - m, Math.max(m - p.width * c.k, c.x)), y: Math.min(win.height - m, Math.max(m - p.height * c.k, c.y)) };
}

/** moved as little as needed to have the case in sight */
export function bringIn(c: Camera, b: Box, room: Room): Camera {
  const l = c.x + b.left * c.k, t = c.y + b.top * c.k, w = b.width * c.k, h = b.height * c.k;
  const dx = l < room.side ? room.side - l : Math.min(0, Math.max(room.width - room.side - (l + w), room.side - l));
  const dy = t < room.top ? room.top - t : Math.min(0, Math.max(room.height - room.bottom - (t + h), room.top - t));
  return { k: c.k, x: c.x + dx, y: c.y + dy };
}

/** big enough to be looked at, and most of what fits of it in sight */
export function readable(c: Camera, b: Box, win: { width: number; height: number }): boolean {
  if (c.k < .5) return false;
  const l = c.x + b.left * c.k, t = c.y + b.top * c.k, w = b.width * c.k, h = b.height * c.k;
  const across = Math.min(win.width, l + w) - Math.max(0, l), down = Math.min(win.height, t + h) - Math.max(0, t);
  return across > .7 * Math.min(w, win.width) && down > .6 * Math.min(h, win.height);
}

/** one camera on the way to another: the zoom by equal steps, and what is in the middle of the window goes straight */
export function between(a: Camera, b: Camera, t: number, win: { width: number; height: number }): Camera {
  const k = a.k * (b.k / a.k) ** t;
  // how much of the way the point in the middle made, so the place and the zoom arrive together
  const s = Math.abs(b.k - a.k) < 1e-4 ? t : (1 / k - 1 / a.k) / (1 / b.k - 1 / a.k);
  const mid = (c: Camera) => ({ x: (win.width / 2 - c.x) / c.k, y: (win.height / 2 - c.y) / c.k });
  const p = mid(a), q = mid(b);
  return { k, x: win.width / 2 - (p.x + (q.x - p.x) * s) * k, y: win.height / 2 - (p.y + (q.y - p.y) * s) * k };
}

// The text of a component's .md on its page: paragraphs, headings («### destructive»), "- " and "1. " lists,
// fenced code, `code`, **bold** and *italics*, rendered as elements (never as HTML), and how tall it is at a width, for
// the page's layout. Before, a heading or a code block showed as its raw text («### destructive»).
import type { CSSProperties, ReactNode } from 'react';
import { breakLines } from './layout';

type Block = { list: false; text: string; heading?: number; code?: boolean } | { list: true; items: string[]; ordered?: boolean };
// read once per text: the page measures it on every layout
const blocksCache = new Map<string, Block[]>();
export function blocksOf(md: string): Block[] {
  const hit = blocksCache.get(md);
  if (hit) return hit;
  if (blocksCache.size > 50) blocksCache.clear();
  const out: Block[] = [];
  blocksCache.set(md, out);
  const FENCE = /^(`{3,}|~{3,})/;
  // fenced code first (a blank line inside it is the code's), then headings, then paragraphs and lists
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let para: string[] = [];
  const flush = () => {
    const ls = para.map((l) => l.trim()).filter(Boolean);
    para = [];
    if (!ls.length) return;
    if (ls.every((l) => /^[-*]\s+/.test(l))) out.push({ list: true, items: ls.map((l) => l.replace(/^[-*]\s+/, '')) });
    else if (ls.every((l) => /^\d+[.)]\s+/.test(l))) out.push({ list: true, ordered: true, items: ls.map((l) => l.replace(/^\d+[.)]\s+/, '')) });
    else out.push({ list: false, text: ls.join(' ') });
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fence = FENCE.exec(l.trim());
    if (fence) {
      flush();
      const body: string[] = [];
      let j = i + 1;
      for (; j < lines.length && !lines[j].trim().startsWith(fence[1]); j++) body.push(lines[j]);
      if (body.length) out.push({ list: false, code: true, text: body.join('\n') });
      i = j;
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l.trim());
    if (h) { flush(); if (h[2]) out.push({ list: false, heading: h[1].length, text: h[2] }); continue; }
    if (!l.trim()) { flush(); continue; }
    para.push(l);
  }
  flush();
  return out;
}

// marks: `code`, **bold**, *italics*; links keep their text
const plain = (s: string) => s.replace(/\[([^\]\n]{1,200})\]\([^)\n]{0,500}\)/g, '$1');
function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let at = 0, m: RegExpExecArray | null, k = 0;
  const t = plain(s);
  while ((m = re.exec(t))) {
    if (m.index > at) out.push(t.slice(at, m.index));
    out.push(m[1] != null ? <code key={k++}>{m[1]}</code> : m[2] != null ? <strong key={k++}>{m[2]}</strong> : <em key={k++}>{m[3]}</em>);
    at = m.index + m[0].length;
  }
  if (at < t.length) out.push(t.slice(at));
  return out;
}
const bare = (s: string) => plain(s).replace(/`|\*\*|\*/g, '');

export function DocText({ text, className, style }: { text: string; className?: string; style?: CSSProperties }) {
  return (
    <div className={className} style={style}>
      {blocksOf(text).map((b, i) => (b.list
        ? (b.ordered ? <ol key={i}>{b.items.map((x, j) => <li key={j}>{inline(x)}</li>)}</ol> : <ul key={i}>{b.items.map((x, j) => <li key={j}>{inline(x)}</li>)}</ul>)
        : b.code ? <pre key={i}><code>{b.text}</code></pre>
        // a heading of the .md, under the section's own title: one size, 14 px at 600 (its level is not a size here)
        : b.heading ? <p key={i} role="heading" aria-level={Math.min(6, b.heading + 2)} data-heading="">{inline(b.text)}</p>
        : <p key={i}>{inline(b.text)}</p>))}
    </div>
  );
}

/** 14 px text on 22 px lines, 12 px between blocks; a list item is indented 20 px */
export const LINE = 22, GAP = 12, INDENT = 20;
export function docTextHeight(text: string, width: number, measure: (s: string) => number): number {
  const bs = blocksOf(text);
  if (!bs.length) return 0;
  let h = 0;
  for (const b of bs) {
    // a code block keeps its lines (it scrolls sideways when one is longer than the width)
    const lines = b.list ? b.items.reduce((n, x) => n + breakLines(bare(x), width - INDENT, measure), 0) : b.code ? b.text.split('\n').length : breakLines(bare(b.text), width, measure);
    h += lines * LINE;
  }
  return h + GAP * (bs.length - 1);
}

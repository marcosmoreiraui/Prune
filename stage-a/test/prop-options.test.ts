import { describe, expect, it } from 'vitest';
import { optionsFromSource, ownPart } from '../runtime/prop-options';
import { compose } from '../runtime/variants';

const SRC = `
export type ButtonBaseProps = { color?: ButtonColor; tooltipSide?: "top" | "right" | "bottom" | "left" };
export const buttonClasses = cva("group inline-flex", {
  variants: {
    variant: { button: "", icon: "flex justify-center", fab: "min-w-14 radix-state-open:rotate-45" },
    color: {
      primary: ["bg-brand", "not-disabled:hover:bg-brand-emphasis"], // comment, with: colon
      secondary: ["border"],
      "minimal": "text-subtle",
      destructive: ["hover:bg-error"],
    },
    size: { xs: "h-6", sm: "h-7", base: "px-2.5", lg: "px-3" },
    loading: { true: "cursor-wait", false: "" },
  },
  compoundVariants: [{ variant: "icon", size: "base", className: "h-9" }],
  defaultVariants: { variant: "button", color: "primary", size: "base" },
});`;

describe('optionsFromSource', () => {
  const o = optionsFromSource(SRC);
  it('reads cva variants with their defaults', () => {
    expect(o.color).toEqual({ values: ['primary', 'secondary', 'minimal', 'destructive'], def: 'primary', from: 'variants' });
    expect(o.size.values).toEqual(['xs', 'sm', 'base', 'lg']);
    expect(o.variant.def).toBe('button');
  });
  it('skips boolean variants and reads string unions', () => {
    expect(o.loading).toBeUndefined();
    expect(o.tooltipSide).toEqual({ values: ['top', 'right', 'bottom', 'left'], from: 'union' });
  });
});

import { emulateStates } from '../runtime/replica';
describe('emulateStates', () => {
  it('turns hover into an attribute but keeps the hover media query', () => {
    expect(emulateStates('@media (hover:hover){.a:hover{color:red}} .g:hover .b{x:y}', 'hover')).toBe('@media (hover:hover){.a[data-pr-hover]{color:red}} .g[data-pr-hover] .b{x:y}');
  });
  it('maps focus, focus-visible and focus-within', () => {
    expect(emulateStates('.a:focus-visible{} .b:focus{} .c:focus-within{}', 'focus')).toBe('.a[data-pr-focus-visible]{} .b[data-pr-focus]{} .c[data-pr-focus-within]{}');
  });
});

describe('emulateStates with escaped class names', () => {
  it('keeps "\\:hover" inside a class name and replaces the real pseudo-class', () => {
    const css = '.\\[\\:hover\\,\\[data-pressed\\]\\]\\:bg-accent:is(:hover, [data-pressed]) { color: red; }';
    expect(emulateStates(css, 'hover')).toBe('.\\[\\:hover\\,\\[data-pressed\\]\\]\\:bg-accent:is([data-pr-hover], [data-pressed]) { color: red; }');
  });
});

describe('emulateStates pressed', () => {
  it('maps :active and :hover together', () => {
    expect(emulateStates('.a:active{} .b:hover{}', 'active')).toBe('.a[data-pr-active]{} .b[data-pr-hover]{}');
  });
});

import { aliasOptions, unionAliases } from '../runtime/prop-options';
describe('named prop types', () => {
  it('resolves a prop typed with an alias from another file', () => {
    const other = 'export type BadgeTone = "neutral" | "success" | "warning";\nexport enum Size { S = "sm", L = "lg" }';
    const own = 'type Props = { tone?: BadgeTone; size: Size; label: string };';
    const o = aliasOptions(own, unionAliases(other));
    expect(o.tone.values).toEqual(['neutral', 'success', 'warning']);
    expect(o.size.values).toEqual(['sm', 'lg']);
    expect(o.label).toBeUndefined();
  });
});

describe('compose', () => {
  it('adds the tests up on a case', () => {
    const v = compose({ id: 'opt-variant-ghost', family: 'style', label: 'variant → ghost', at: { src: 'props', path: ['variant'], fn: () => 'ghost' } },
      [{ id: 'text-x3', family: 'text', label: 'text ×3', str: (s) => s + s, i18n: true }, { id: 'dark', family: 'theme', label: 'dark', dark: true }, { id: 'width-375', family: 'width', label: 'w', width: 375 }]);
    expect(v.id).toBe('opt-variant-ghost+text-x3+dark+width-375');
    expect(v.at!.fn(undefined)).toBe('ghost');
    expect(v.str!('a')).toBe('aa');
    expect(v.dark).toBe(true);
    expect(v.width).toBe(375);
  });
});

describe('a file with more than one component', () => {
  const TWO = `import { DatePicker } from "./x";
type DayProps = { selected?: boolean; tone?: "plain" | "accent" };
const dayStyles = cva("day", { variants: { size: { sm: "a", lg: "b" } } });
export function Day({ selected, tone }: DayProps) {
  return <button className={dayStyles({})}>{selected ? <Picker open /> : null}</button>;
}

interface PickerProps { open?: boolean; side?: "top" | "bottom" }
export const Picker = ({ open, side }: PickerProps) => {
  return <div data-side={side}>{open && "don't"}</div>;
};
`;
  const of = (text: string, name?: string, line?: number) => Object.keys(optionsFromSource(ownPart(text, name, line) ?? '')).sort();
  const lineOf = (text: string, part: string) => text.split('\n').findIndex((l) => l.includes(part)) + 1;
  it('reads only the props of the component asked for, with the types and configs it uses', () => {
    expect(of(TWO, 'Day')).toEqual(['selected', 'size', 'tone']);
    expect(of(TWO, 'Picker')).toEqual(['open', 'side']);
  });
  it('by a line inside it: memo(function …), a displayName, an anonymous component', () => {
    const memo = TWO.replace('export function Day', 'export const Day = memo(function DayInner');
    expect(of(memo, 'DayInner', lineOf(memo, '<button'))).toEqual(['selected', 'size', 'tone']);
    const shown = TWO.replace('export function Day', 'export function Btn') + '\nBtn.displayName = "Daybutton";\n';
    expect(of(shown, 'Daybutton', lineOf(shown, '<button'))).toEqual(['selected', 'size', 'tone']);
    const anon = TWO.replace('export function Day', 'export default function ');
    expect(of(anon, 'Anonymous', lineOf(anon, '<button'))).toEqual(['selected', 'size', 'tone']);
  });
  it('a file that declares other components and not this one is a caller: nothing', () => {
    expect(ownPart(TWO, 'Memo', 10)).toBeNull();
  });
});

// @vitest-environment jsdom
// The gate's menu in words a designer reads: the component's name once, «Open page» (not «Go to <name>»,
// which said the name twice) and «Select parent: <name>» for the way up (a name like `Main` alone said nothing).
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { GatePanel } from '../ui/components/Gate';
import en from '../../locales/en.json';
import es from '../../locales/es-AR.json';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('the gate menu', () => {
  it('says the name once, «Open page», and the way up as the parent', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => root.render(<GatePanel rect={{ x: 10, y: 10, width: 40, height: 20 }} name="TeamSwitcher" parent="Main"
      onOpen={() => {}} onSelectParent={() => {}} onClose={() => {}} viewport={{ width: 800, height: 600 }} />));
    const items = [...el.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent);
    expect(items[0]).toContain('Open page');
    expect(items[1]).toContain('Select parent: Main');
    expect((el.textContent || '').split('TeamSwitcher').length - 1).toBe(1);
    act(() => root.unmount());
  });
  it('both languages carry the two texts', () => {
    expect(en['gate.openCases']).toBe('Open page');
    expect(es['gate.openCases']).not.toMatch(/\{name\}/);
    expect(es['gate.selectParentNamed']).toMatch(/\{name\}/);
  });
});

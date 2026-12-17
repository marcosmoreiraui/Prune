// @vitest-environment jsdom
// How prune turns the app's light and dark on (runtime/app-theme.ts).
import { describe, expect, it } from 'vitest';
import { turnTheme } from '../runtime/app-theme';

const turned = (theme: string | null, dark: boolean) => { const h = document.createElement('html'); if (theme !== null) h.dataset.theme = theme; turnTheme(h, dark); return h; };
describe("the app's theme", () => {
  it('turns the class, the browser\'s own colours and a data-theme that says light or dark', () => {
    const h = turned('light', true);
    expect([h.className, h.dataset.theme, h.style.colorScheme]).toEqual(['dark', 'dark', 'dark']);
    expect(turned('github-light', true).dataset.theme).toBe('github-dark');
    expect(turned('system', true).dataset.theme).toBe('dark');
    expect(turned('dark', false).dataset.theme).toBe('light');
  });
  it('leaves a data-theme that says something else, and adds none', () => {
    expect(turned('rose', true).dataset.theme).toBe('rose');
    expect(turned('lightning', true).dataset.theme).toBe('lightning');
    expect(turned(null, true).hasAttribute('data-theme')).toBe(false);
  });
});

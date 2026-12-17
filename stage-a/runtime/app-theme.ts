// The app's light and dark, the way prune reads it and turns the other one on: the class on <html>, its `data-theme` when it
// has one, and `color-scheme`. In one place for a component's page (runtime/replica.ts), the case that shows the other
// theme (runtime/variants.ts) and a case's document (runtime/case-frame.ts). No part of prune's interface.

/** whether these attributes of an app's <html> say dark */
export const saysDark = (a: { class?: string | null; 'data-theme'?: string | null; style?: string | null }): boolean =>
  /(^|\s)dark(\s|$)/.test(a.class || '') || /dark/.test(a['data-theme'] || '') || /color-scheme:\s*dark/.test(a.style || '');

/** the theme turned on in a document of the app's. `scheme`: with `color-scheme`, which by itself changes the browser's
 *  default colours in an app with no theme */
export function turnTheme(html: HTMLElement, dark: boolean, scheme = true): void {
  html.classList.toggle('dark', dark); html.classList.toggle('light', !dark);
  // one that says light or dark («github-light» too), or leaves it to the system; a brand's («rose») is not ours to change
  const own = html.dataset.theme, to = dark ? 'dark' : 'light';
  if (own) html.dataset.theme = /^(system|auto)$/i.test(own) ? to : own.replace(/(^|[^a-z])(light|dark)(?![a-z])/i, `$1${to}`);
  if (scheme) html.style.colorScheme = dark ? 'dark' : 'light';
}

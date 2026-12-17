// Rules copied out of a linked sheet lose its base URL: make their url()s absolute against it.
export function absoluteUrls(css: string, base: string): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => {
    if (/^(data:|blob:|#|[a-z][a-z0-9+.-]*:)/i.test(u)) return m;
    try { return `url(${q}${new URL(u, base).href}${q})`; } catch { return m; }
  });
}

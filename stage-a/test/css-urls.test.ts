import { describe, expect, it } from 'vitest';
import { absoluteUrls } from '../runtime/css-urls';

describe('absoluteUrls', () => {
  const base = 'http://localhost:3600/_next/static/css/app.css';
  it('resolves relative urls against the sheet', () => {
    expect(absoluteUrls('@font-face { src: url("../media/a.woff2"); }', base)).toBe('@font-face { src: url("http://localhost:3600/_next/static/media/a.woff2"); }');
    expect(absoluteUrls('a { background: url(/img/x.png) }', base)).toBe('a { background: url(http://localhost:3600/img/x.png) }');
  });
  it('leaves absolute, data and fragment urls alone', () => {
    for (const css of ['a { b: url("data:image/png;base64,AAA") }', 'a { b: url("https://x.test/y.png") }', 'a { mask: url("#m") }']) expect(absoluteUrls(css, base)).toBe(css);
  });
});

// The pictures and documents of a case: `files: { '/avatars/*': 'photo', '/receipt.pdf': 'pdf' }`.

// a made-up photo
const PHOTO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><rect width="640" height="480" fill="#cfd8dc"/><circle cx="470" cy="130" r="52" fill="#f5f5f5"/><path d="M0 400 190 210 330 340 430 250 640 430V480H0z" fill="#90a4ae"/></svg>');
// a page that stands for a document: a browser does not show a real PDF inside a closed frame
const PDF = 'data:text/html,' + encodeURIComponent('<!doctype html><body style="margin:0;background:#e5e5e5;font:16px/1.6 serif"><main style="margin:24px auto;max-width:420px;min-height:560px;padding:40px;background:#fff;box-sizing:border-box"><b>Sample document</b><p>Page 1</p></main></body>');

/** what to load for an address: the file the case wrote, the picture next/image was asked for, or null (as it is) */
export function fileFor(files: Record<string, string>, href: string, resolve: (href: string) => URL): string | null {
  let url: URL;
  let optimized: string | null = null;
  try {
    url = resolve(href);
    // next/image asks its own server for the picture: what counts is the picture
    if (/\/_next\/image$/.test(url.pathname) && url.searchParams.get('url')) { optimized = url.searchParams.get('url')!; url = resolve(optimized); }
  } catch { return null; }
  for (const [key, value] of Object.entries(files)) {
    const full = /^https?:\/\//.test(key);
    const re = new RegExp('^' + key.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
    if (!re.test(full ? url.origin + url.pathname : url.pathname)) continue;
    return value === 'photo' ? PHOTO : value === 'pdf' ? PDF : /^data:/.test(value) ? value : optimized;
  }
  return optimized;
}

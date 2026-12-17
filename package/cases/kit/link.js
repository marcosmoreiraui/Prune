// next/link, for the copy of a file a case draws: Next's own asks a router that a case does not have. The same
// anchor with the same handlers; where it would go is said by prune, and nothing moves.
import { createElement, forwardRef } from 'react';

const address = (h) => (typeof h === 'string' ? h : h && typeof h === 'object' ? (h.href || `${h.pathname || ''}${h.query ? '?' + new URLSearchParams(h.query) : ''}${h.hash || ''}`) : '');
const Link = forwardRef(function Link({ href, as, replace, scroll, shallow, passHref, prefetch, unstable_dynamicOnHover, locale, onNavigate, transitionTypes, legacyBehavior, ...rest }, ref) {
  return createElement('a', { ...rest, href: address(as || href), ref });
});
export default Link;
export const useLinkStatus = () => ({ pending: false });

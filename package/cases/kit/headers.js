// next/headers, for the copy of a file a case draws: the cookies and headers the case wrote, and nothing else.
const current = () => (typeof window !== 'undefined' && window.__pruneCurrent) || {};
const jar = (o = {}) => ({
  get: (k) => (k in o ? { name: k, value: String(o[k]) } : undefined), getAll: () => Object.entries(o).map(([name, value]) => ({ name, value: String(value) })),
  has: (k) => k in o, set() {}, delete() {}, toString: () => Object.entries(o).map(([k, v]) => `${k}=${v}`).join('; '),
});
export const cookies = async () => jar(current().cookies);
export const headers = async () => new Headers(current().headers);
export const draftMode = async () => ({ isEnabled: false, enable() {}, disable() {} });

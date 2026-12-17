// What was written in a box and not sent yet, by the place it is about (a screen of the app, a component's page, a
// case): closing the box any way but Cancel or Esc keeps it, and the next box opened there has it.
// In memory only, for this page's life.
const kept = new Map<string, string>();

export const drafts = {
  get: (place: string): string | undefined => kept.get(place),
  set(place: string, text: string) { if (text.trim()) kept.set(place, text); else kept.delete(place); },
  drop(place: string) { kept.delete(place); },
  /** something is written there: a click elsewhere does not close its box */
  has: (place: string) => kept.has(place),
  reset() { kept.clear(); },
};

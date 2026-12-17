// A prop's name as the page says it to a designer («loadingPosition» read as code):
// its words, the first one with a capital, «loadingPosition» → «Loading position», «full-width» → «Full width», «iconURL»
// → «Icon URL». Only how the name is written is read, never which prop it is: the same for any component or library.
// What goes to the agent (a comment's change, a request's missing prop) keeps the code's name.

/** the words of a camelCase, PascalCase, kebab-case or snake_case name */
export function nameWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean);
}

/** «loadingPosition» → «Loading position»; an all-caps word (an acronym) stays as it is. `inText`: inside a sentence,
 *  every word in lower case («with loading position») */
export function propWords(name: string, inText = false): string {
  const ws = nameWords(name);
  if (!ws.length) return name;
  return ws.map((w, i) => {
    if (w.length > 1 && w === w.toUpperCase() && /[A-Z]/.test(w)) return w;
    const low = w.toLowerCase();
    return i === 0 && !inText ? low.charAt(0).toUpperCase() + low.slice(1) : low;
  }).join(' ');
}

/** A prop the component keeps for itself: JavaScript's convention, a name that starts with «_» (Ant's `_skipSemantic`).
 *  Not a design choice for the designer: no section, no control in the playground and no line at the page's end */
export const internalProp = (name: string | undefined | null): boolean => !!name && name.startsWith('_');

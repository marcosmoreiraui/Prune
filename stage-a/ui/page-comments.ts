// The comments of a component's page, as the page shows them: the ones of this
// page's memory, the ones prune's server has from before a reload, and what the agent did with each, asked again
// every two seconds while one waits for it. Mark as done and delete work as on the app's screen, with Undo.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { bootOf, commentsStore, serverOf } from '../canvas/comments';
import type { CommentRecord } from '../canvas/comments';
import { undo } from './undo';

const POLL_MS = 2000;

export function usePlaceComments(place: string): CommentRecord[] {
  const comments = useSyncExternalStore(commentsStore.subscribe, () => commentsStore.of(place));
  useServerOf([place], comments.some((c) => c.status !== 'resolved' && !c.lost));
  return comments;
}

/** The same for several places at once (the cases of a review): one question to the server for all of them. */
export function usePlacesComments(places: string[]): { of: (place: string) => CommentRecord[]; /** the server's were asked for once */ read: boolean } {
  useSyncExternalStore(commentsStore.subscribe, commentsStore.rev);
  const read = useServerOf(places, places.some((p) => commentsStore.of(p).some((c) => c.status !== 'resolved' && !c.lost)));
  return { of: commentsStore.of, read };
}

function useServerOf(places: string[], waiting: boolean): boolean {
  const which = JSON.stringify(places);
  const [read, setRead] = useState('');
  useEffect(() => {
    const base = serverOf();
    if (which === '[]') return;
    if (!base) { setRead(which); return; }
    let on = true;
    const pull = () => {
      const stamp = commentsStore.stamp();
      return fetch(base + '/comments').then(async (r) => {
        const list = r.ok ? await r.json() : [];
        if (on && Array.isArray(list)) for (const place of JSON.parse(which) as string[]) commentsStore.merge(place, list, { boot: bootOf(r), stamp });
      }).catch(() => { /* the ones this page has */ }).then(() => { if (on) setRead(which); });
    };
    void pull();
    if (!waiting) return () => { on = false; };
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void pull(); }, POLL_MS);
    return () => { on = false; window.clearInterval(id); };
  }, [which, waiting]);
  return read === which;
}

/** Delete with Undo: out of view now, on prune's server a few seconds later. */
export function deletePageComment(c: CommentRecord) {
  commentsStore.hide(c.id);
  undo.schedule({ n: c.n, commit: (leaving) => commentsStore.drop(c.id, leaving), restore: () => commentsStore.unhide(c.id) });
}

// @vitest-environment jsdom
// A read of prune's server that started before the designer marked a comment done or deleted it does not undo
// that, and a deleted comment never comes back.
import { afterEach, expect, it } from 'vitest';
import { screenComments } from '../ui/ScreenComments';

afterEach(() => screenComments.reset());
const server = (id: string, status: 'open' | 'resolved' = 'open') => ({ id, kind: 'screen', n: 1, text: 'x', route: '/', status });

it('drops a read started before a delete, and never brings a deleted comment back', () => {
  screenComments.merge([server('a'), server('b')]);
  const before = screenComments.stamp();
  screenComments.remove('a');
  screenComments.merge([server('a'), server('b')], before);
  expect(screenComments.all().map((c) => c.id)).toEqual(['b']);
  // a later read that still has it (the delete had not reached the server yet)
  screenComments.merge([server('a'), server('b')], screenComments.stamp());
  expect(screenComments.all().map((c) => c.id)).toEqual(['b']);
});

it('drops a read started before «done»: the comment stays done', () => {
  screenComments.merge([server('c')]);
  const before = screenComments.stamp();
  screenComments.done('c');
  screenComments.merge([server('c', 'open')], before);
  expect(screenComments.all()[0].status).toBe('resolved');
});

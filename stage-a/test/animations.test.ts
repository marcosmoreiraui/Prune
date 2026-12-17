// @vitest-environment jsdom
// A case is read at rest: a transition the state emulation started (a hover background fading in) is run
// to its end before the signature and the screenshot, or two readings of the same case differ.
import { describe, expect, it } from 'vitest';
import { settleAnimations } from '../runtime/replica';

describe('animations in a replica', () => {
  it('runs transitions to their end and holds an endless one halfway through its first round (a spinner shows there)', () => {
    const log: string[] = [];
    const finite = { finish: () => log.push('finish'), pause: () => log.push('pause'), currentTime: 120 };
    const endless = { finish: () => { throw new Error('InvalidStateError'); }, pause: () => log.push('pause-endless'), currentTime: 300, effect: { getComputedTiming: () => ({ duration: 1400, delay: 0 }) } };
    const doc = { getAnimations: () => [finite, endless] } as unknown as Document;
    expect(settleAnimations(doc)).toBe(2);
    expect(log).toEqual(['finish', 'pause-endless']);
    expect(endless.currentTime).toBe(700);
  });

  it('does nothing where the document has no animations API', () => {
    expect(settleAnimations({} as Document)).toBe(0);
  });
});

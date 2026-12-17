// The cut of the screen around a screen comment's element: the box drawn, the
// server keeping it in memory (only a JPEG or PNG data URL, only on a screen comment, out of the list), and
// get_comment giving it to the agent as an image.
import { describe, expect, it } from 'vitest';
import { cropBox } from '../ui/screen-capture';
// @ts-ignore plain ESM
import { withImage, line } from '../server/mcp.mjs';

describe('the box of the cut', () => {
  const view = { width: 1280, height: 800 };
  it('is the element and a margin around it', () => {
    expect(cropBox({ x: 300, y: 300, width: 120, height: 40 }, view)).toEqual({ x: 204, y: 204, width: 312, height: 232 });
  });
  it('stays inside the window', () => {
    expect(cropBox({ x: 0, y: 0, width: 60, height: 30 }, view)).toMatchObject({ x: 0, y: 0 });
    const b = cropBox({ x: 1250, y: 780, width: 30, height: 20 }, view);
    expect(b.x + b.width).toBeLessThanOrEqual(1280);
    expect(b.y + b.height).toBeLessThanOrEqual(800);
  });
  it('cuts a large element around its centre, at most 800 × 600', () => {
    const b = cropBox({ x: 0, y: 0, width: 1280, height: 800 }, view);
    expect(b).toEqual({ x: 240, y: 100, width: 800, height: 600 });
  });
});

describe('get_comment with its cut', () => {
  it('gives the text and the image the model sees', () => {
    const r = withImage({ id: 'x', text: 'Bigger', hasImage: true }, 'data:image/jpeg;base64,AAAA');
    expect(r.content[0].type).toBe('text');
    expect(r.content[1]).toEqual({ type: 'image', data: 'AAAA', mimeType: 'image/jpeg' });
    expect(withImage({ id: 'y' }, undefined).content).toHaveLength(1);
  });
  it('list_comments says there is one', () => {
    expect(line({ kind: 'screen', n: 1, id: 'x', status: 'open', route: '/a', hasImage: true, text: 't' })).toContain('with a cut of the screen');
  });
});

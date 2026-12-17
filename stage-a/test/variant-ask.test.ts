// A variant the designer asks for goes into the component's code first and then into its .md:
// what reaches the agent over MCP says so; a description or a section stays in the .md only.
import { describe, expect, it } from 'vitest';
import { DOC_FORMAT } from '../server/doc.mjs';
import { docAsk, line } from '../server/mcp.mjs';

const base = { n: 3, id: 'k', status: 'open', component: 'Button', file: 'src/ui/button.tsx:3', doc: 'src/ui/Button.prune.md', text: 'A warning one' };

describe('a request for a variant', () => {
  it('a line says the width, the theme and the place of a comment on a case, and what to do with a .md, both', () => {
    const l = line({ ...base, caseId: 'md-1', caseLabel: 'Paid', at: '390 px, dark theme', where: 'button «Pay» in Order' });
    expect(l).toContain('seen at 390 px, dark theme'); expect(l).toContain('button «Pay» in Order'); expect(l).toContain(`comes from ${base.doc}`);
    // with no place for its .md, it is said too
    expect(line({ ...base, doc: undefined, caseId: 'variant', caseLabel: 'x', at: '390 px, dark theme' })).toContain("doesn't know where");
  });
  it('asks to add it to the component\'s code, then to document it in the .md with its props', () => {
    const l = line({ ...base, caseId: 'variant', caseLabel: 'New variant of Button' });
    expect(l).toContain("Add it to the component's code (src/ui/button.tsx:3), then document it in src/ui/Button.prune.md as a variant with its props");
    expect(l.indexOf('code')).toBeLessThan(l.indexOf('document it'));
  });
  it('a description or a section stays in the .md', () => {
    expect(docAsk({ ...base, caseId: 'description' })).toBe('Write it in src/ui/Button.prune.md (format: doc_format)');
    expect(docAsk({ ...base, caseId: 'section' })).not.toMatch(/code/);
  });
  it('a value the code has that the page did not draw goes into the .md as a variant, not into the code', () => {
    expect(docAsk({ ...base, caseId: 'document' })).toBe("Document it in src/ui/Button.prune.md as a variant with its props (format: doc_format); it is already in the component's code");
  });
  it('a comment on a case the .md draws names that .md', () => {
    expect(docAsk({ ...base, caseId: 'md-02' })).toBe('This variant comes from src/ui/Button.prune.md: change it there (format: doc_format)');
  });
  it('the format no longer forbids the code for a variant', () => {
    expect(DOC_FORMAT).not.toMatch(/don't change the component's code/);
    expect(DOC_FORMAT).toMatch(/first add it to the component's code/);
    expect(DOC_FORMAT).toMatch(/For a description or a section of text, edit only the \.prune\.md/);
  });
});

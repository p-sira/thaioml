import type { Editor } from '@tiptap/core';
import { act } from '@testing-library/react';
import { markerNoteDocument } from '@/components/cms/extensions/MarkerNote';
import type { MarkerNoteFormat } from '@/lib/marker-note';
import { stringifyArticleDocument } from '@/lib/article-document';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/app/actions/github', () => ({ saveMarkdownFile: jest.fn(async (_path: string, content: string) => ({ success: true, content, sha: 'saved-sha' })), moveMarkdownFile: jest.fn() }));
jest.mock('@/app/actions/medical', () => ({ autoLinkContent: jest.fn(), getSnomedSuggestion: jest.fn() }));
// jsdom does not calculate popup geometry; keep TipTap's real suggestion lifecycle.
jest.mock('@floating-ui/dom', () => ({
  ...jest.requireActual('@floating-ui/dom'),
  computePosition: async () => ({ x: 0, y: 0, placement: 'bottom-start', strategy: 'absolute', middlewareData: {} }),
  autoUpdate: (_reference: unknown, _floating: unknown, update: () => void) => { update(); return () => {}; },
}));

export const source = stringifyArticleDocument('- Claim [@b; @a]. Repeat [@b].', {
  title: 'Test', review_status: 'drafting', active_author: 'user_writer', references: [{ id: 'a', text: 'First source' }, { id: 'b', text: 'Second source' }], comments: [],
});

// jsdom has no layout engine; ProseMirror uses Range geometry when focusing.
const rangeRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects');
const rangeBounds = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect');
beforeAll(() => {
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
});
afterAll(() => {
  if (rangeRects) Object.defineProperty(Range.prototype, 'getClientRects', rangeRects);
  else Reflect.deleteProperty(Range.prototype, 'getClientRects');
  if (rangeBounds) Object.defineProperty(Range.prototype, 'getBoundingClientRect', rangeBounds);
  else Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
});
beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
});

export function noteEditor(note: HTMLElement) {
  return (note as HTMLElement & { editor: Editor }).editor;
}

export function setNoteText(note: HTMLElement, text: string, format?: MarkerNoteFormat) {
  act(() => { noteEditor(note).commands.setContent(markerNoteDocument(text, format)); });
}

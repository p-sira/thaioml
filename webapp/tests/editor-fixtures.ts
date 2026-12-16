// Shared editor fixtures and server-action mocks. Import before the editor.
// Mock useRouter
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
}));

// Mock GitHub server actions
jest.mock('@/app/actions/github', () => ({
  saveMarkdownFile: jest.fn(async (_path: string, content: string) => ({ success: true, content, sha: 'saved-sha' })),
  confirmArticleSave: jest.fn(async () => null),
  moveMarkdownFile: jest.fn(),
  rejectArticleRevision: jest.fn(),
  loadArticleComparison: jest.fn(),
  listArticleRevisions: jest.fn(),
  loadArticleRevision: jest.fn(),
}));

// Mock medical actions
jest.mock('@/app/actions/medical', () => ({
  autoLinkContent: jest.fn().mockResolvedValue('Updated markdown'),
  getSnomedSuggestion: jest.fn().mockResolvedValue({
    candidates: [{ id: '38341003', term: 'Hypertension', fsn: 'Hypertension (disorder)' }],
  }),
}));

export const sampleMarkdown = `---
title: "Management of Essential Hypertension"
snomed_id: "38341003"
abstract: "Clinical guideline summary"
review_status: drafting
active_author: "user_authorSomchai"
contributor_names: {user_authorSomchai: Dr Somchai}
comments:
  - id: "comment_test_1"
    createdAt: "2026-10-08T10:00:00.000Z"
    author:
      id: "usr_rev_1"
      name: "Dr. Reviewer"
      username: "reviewer1"
    content: "Consider adding renal function contraindications."
    highlightedText: "ACE inhibitors first-line"
    status: "open"
    resolvedBy: null
    resolvedAt: null
    replies: []
---

# Management of Essential Hypertension

For stage 1 hypertension, <mark data-comment-id="comment_test_1">ACE inhibitors first-line</mark> therapy is indicated.
`;

export const mockCurrentUser = {
  id: 'user_editorSira',
  name: 'Sira Editor',
  username: 'p-sira',
  avatar: 'https://example.com/avatar.jpg',
  role: 'editor',
};

export const authorMarkdown = sampleMarkdown.replace('active_author: "user_authorSomchai"', `active_author: "${mockCurrentUser.id}"`);

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
});

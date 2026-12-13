import '@testing-library/jest-dom';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Editor from '@/components/cms/Editor';
import * as githubActions from '@/app/actions/github';

// Mock useRouter
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
}));

// Mock GitHub server actions
jest.mock('@/app/actions/github', () => ({
  saveMarkdownFile: jest.fn(async (_path: string, content: string) => ({ success: true, content, sha: 'saved-sha' })),
  moveMarkdownFile: jest.fn(),
}));

// Mock medical actions
jest.mock('@/app/actions/medical', () => ({
  autoLinkContent: jest.fn().mockResolvedValue('Updated markdown'),
  getSnomedSuggestion: jest.fn().mockResolvedValue({ id: '38341003', name: 'Hypertension' }),
}));

describe('Editor Component Integration', () => {
  const sampleMarkdown = `---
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

  const mockCurrentUser = {
    id: 'user_editor_sira',
    name: 'Sira Editor',
    username: 'p-sira',
    avatar: 'https://example.com/avatar.jpg',
    role: 'editor',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens details as a narrow-screen overlay and retains panel input across collapse', async () => {
    const original = window.matchMedia;
    let narrow = true;
    const listeners = new Set<() => void>();
    window.matchMedia = jest.fn(() => ({
      get matches() { return narrow; },
      addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
    } as unknown as MediaQueryList));

    try {
      render(<Editor initialContent={sampleMarkdown} filePath="webapp/content/docs/editorial/hypertension.md" isEditor currentUser={mockCurrentUser} />);
      const expand = await screen.findByRole('button', { name: 'Expand article details' });
      expect(expand).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('complementary', { name: 'Article details' })).not.toBeInTheDocument();

      fireEvent.click(expand);
      const panel = screen.getByRole('complementary', { name: 'Article details' });
      expect(screen.getByRole('button', { name: 'Dismiss article details' })).toBeInTheDocument();
      expect(panel.previousElementSibling?.previousElementSibling).toHaveAttribute('inert');
      const metadata = screen.getByRole('button', { name: 'Metadata' });
      const comments = screen.getByRole('button', { name: /Comments/ });
      expect(metadata).toHaveAttribute('aria-pressed', 'true');
      expect(metadata.nextElementSibling).toBe(comments);
      fireEvent.click(comments);
      const search = screen.getByPlaceholderText('Search comments or authors...');
      fireEvent.change(search, { target: { value: 'renal' } });
      fireEvent.keyDown(panel, { key: 'Escape' });
      expect(panel).not.toBeVisible();
      expect(screen.queryByRole('button', { name: 'Dismiss article details' })).not.toBeInTheDocument();
      fireEvent.click(expand);
      expect(search).toHaveValue('renal');

      fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
      fireEvent.click(screen.getByRole('button', { name: 'Close article details' }));
      fireEvent.click(expand);
      expect(screen.getByRole('button', { name: 'Metadata' })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss article details' }));

      act(() => { narrow = false; listeners.forEach(listener => listener()); });
      expect(panel).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Dismiss article details' })).not.toBeInTheDocument();
      act(() => { narrow = true; listeners.forEach(listener => listener()); });
      expect(panel).not.toBeVisible();
    } finally {
      window.matchMedia = original;
    }
  });

  it('warns when another active author has permission to edit', () => {
    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
        showActiveAuthorWarning={true}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Dr Somchai is currently the active author',
    );
  });

  it('does not warn when the active author lacks permission to edit', () => {
    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
        showActiveAuthorWarning={false}
      />
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('replaces the division picker with its sections and saves overlapping folders', async () => {
    const existing = sampleMarkdown.replace('review_status: drafting', 'review_status: drafting\neditorial_section: Bacteria');
    render(<Editor initialContent={existing} filePath="webapp/content/docs/editorial/hypertension.md"
      isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Metadata' }));
    fireEvent.change(screen.getByLabelText('Editorial division'), { target: { value: 'Medicine' } });
    expect(screen.queryByLabelText('Editorial division')).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Cardiology' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Urology' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change division' }));
    fireEvent.change(screen.getByLabelText('Editorial division'), { target: { value: 'Medicine' } });
    fireEvent.change(screen.getByLabelText('Medicine section'), { target: { value: 'Medicine / Cardiology' } });
    fireEvent.change(screen.getByLabelText('Editorial division'), { target: { value: 'Orthopedics' } });
    fireEvent.change(screen.getByLabelText('Orthopedics section'), { target: { value: 'Orthopedics / Spine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Orthopedics' }));
    expect(screen.queryByText('Orthopedics / Spine')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Editorial division'), { target: { value: 'Surgery' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Surgery only' }));
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalled());
    const saved = jest.mocked(githubActions.saveMarkdownFile).mock.calls[0][1];
    expect(saved).toContain('editorial_division:\n  - Medicine\n  - Surgery');
    expect(saved).toContain('editorial_section:\n  - Bacteria\n  - Medicine / Cardiology');
  });

  it('resolves a comment and updates frontmatter when saved to GitHub', async () => {
    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Comments/ }));

    // Click resolve on the existing comment
    const resolveBtn = screen.getByTitle('Mark as resolved');
    fireEvent.click(resolveBtn);

    // Click Save to GitHub
    const saveBtn = screen.getByRole('button', { name: /save to github/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(githubActions.saveMarkdownFile).toHaveBeenCalledTimes(1);
    });

    const [savedPath, savedContent] = (githubActions.saveMarkdownFile as jest.Mock).mock.calls[0];
    expect(savedPath).toBe('guidelines/hypertension.md');
    // Verify comment status is marked as resolved in saved markdown frontmatter
    expect(savedContent).toContain('status: resolved');
    expect(savedContent).toContain('Sira Editor');
  });

  it('opens custom link dialog instead of browser prompt when clicking link toolbar button', async () => {
    const promptSpy = jest.spyOn(window, 'prompt');

    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
      />
    );

    const linkBtn = screen.getByTitle('Insert / Edit Link');
    fireEvent.click(linkBtn);

    // Verify window.prompt was NOT called
    expect(promptSpy).not.toHaveBeenCalled();

    // Verify custom LinkDialog modal is open
    expect(screen.getByRole('dialog', { name: /link/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /insert link/i })).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/https:\/\/example.com or snomed:38341003/i);
    expect(input).toBeInTheDocument();

    // Enter URL and save
    fireEvent.change(input, { target: { value: 'https://thaioml.org/protocol' } });
    const insertBtn = screen.getByRole('button', { name: /insert link/i });
    fireEvent.click(insertBtn);

    // Modal closes
    expect(screen.queryByRole('dialog', { name: /link/i })).not.toBeInTheDocument();

    promptSpy.mockRestore();
  });

  it('shows cumulative credits in contributor fields and lets editors undo new selections', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ id: 'user_new', name: 'New Author', username: 'new' }],
    });
    try {
      const source = '---\ntitle: Draft\nreview_status: drafting\nauthors: [user_author]\neditors: [user_editor]\nreviewers: [user_reviewer]\ncontributor_names: {user_author: Saved Author, user_editor: Saved Editor, user_reviewer: Saved Reviewer}\n---\n\nClinical content.\n';
      render(<Editor initialContent={source} filePath="test.md" isEditor currentUser={mockCurrentUser} />);
      const authors = within(screen.getByRole('group', { name: 'Authors' }));
      expect(authors.getByText('Saved Author')).toBeInTheDocument();
      expect(authors.queryByRole('button', { name: 'Remove Saved Author' })).not.toBeInTheDocument();
      const editors = within(screen.getByRole('group', { name: 'Editors' }));
      expect(editors.getByText('Saved Editor')).toBeInTheDocument();
      const reviewers = within(screen.getByRole('group', { name: 'Reviewers (current saved revision)' }));
      expect(reviewers.getByText('Saved Reviewer')).toBeInTheDocument();
      expect(reviewers.queryByRole('textbox')).not.toBeInTheDocument();
      fireEvent.change(authors.getByRole('textbox'), { target: { value: 'New Author' } });
      fireEvent.click(await authors.findByText('New Author'));
      fireEvent.click(authors.getByRole('button', { name: 'Remove New Author' }));
      expect(authors.queryByText('New Author')).not.toBeInTheDocument();
      expect(authors.getByText('Saved Author')).toBeInTheDocument();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('records a confirmed proxy review against the exact saved revision and displays server credits', async () => {
    const source = '---\ntitle: Review draft\nreview_status: in_review\nactive_author: user_sira\nauthors: [user_sira]\nassigned_reviewers: [user_professor]\nassigned_student_reviewers: [user_student]\ncontributor_names: {user_professor: Professor}\n---\n\nClinical content.\n';
    const canonical = source.replace('in_review', 'approved').replace('---\n\nClinical', 'reviewers: [user_professor]\nlast_medical_review: "2026-12-12"\nreview_history:\n  - reviewer: user_professor\n    kind: professional\n    revision: abc\n    reviewed_at: "2026-12-12T00:00:00Z"\n    recorded_by: user_sira\n---\n\nClinical');
    jest.mocked(githubActions.saveMarkdownFile).mockResolvedValueOnce({ success: true, content: canonical, sha: 'approved-sha' });
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="webapp/content/docs/editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    const record = screen.getByRole('button', { name: 'Record review' });
    expect(record).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /received verbal or written confirmation from Professor/i }));
    expect(record).toBeEnabled();
    fireEvent.click(record);
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(
      'webapp/content/docs/editorial/test.md', source, expect.any(String), 'draft-sha',
      { kind: 'professional', reviewer: 'user_professor', confirmed: true },
    ));
    await waitFor(() => expect(screen.getByText('Review history (1)')).toBeInTheDocument());
    expect(screen.getByDisplayValue('Approved')).toBeInTheDocument();
    expect(screen.getByText('2026-12-12')).toBeInTheDocument();
    expect(record).toBeDisabled();
  });

  it('lets an assigned student reviewer confirm their own review without enabling article editing', async () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nactive_author: user_sira\nauthors: [user_sira]\nassigned_reviewers: [user_professor]\nassigned_student_reviewers: [user_student]\ncontributor_names: {user_professor: Professor}\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="webapp/content/docs/editorial/test.md" isStudentReviewer currentUser="user_student" />);
    expect(screen.getByTitle('Bold (Ctrl+B)')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    expect(screen.getByDisplayValue('Draft')).toBeDisabled();
    expect(screen.getByLabelText('Review type')).toHaveValue('student');
    expect(screen.getByRole('option', { name: 'Approved' })).toBeDisabled();
    expect(screen.queryByRole('option', { name: 'Professor' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm that I have reviewed/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Record review' }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(
      'webapp/content/docs/editorial/test.md', source, expect.any(String), 'draft-sha',
      { kind: 'student', reviewer: 'user_student', confirmed: true },
    ));
  });

  it('lets an editor approve a saved article and then select Published without a reviewer', async () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nactive_author: user_sira\nauthors: [user_sira]\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="webapp/content/docs/editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    expect(screen.getByRole('option', { name: 'Approved' })).toBeEnabled();
    expect(screen.getByRole('option', { name: 'Published' })).toBeDisabled();
    fireEvent.change(screen.getByDisplayValue('In Review'), { target: { value: 'approved' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(screen.getByRole('option', { name: 'Published' })).toBeEnabled());
  });

  it('requires a saved revision before recording reviews', () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nactive_author: user_sira\nauthors: [user_sira]\nassigned_reviewers: [user_professor]\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="webapp/content/docs/editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    fireEvent.change(screen.getByDisplayValue('Draft'), { target: { value: 'Changed title' } });
    expect(screen.getByRole('button', { name: 'Record review' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /received verbal or written confirmation/i })).toBeDisabled();
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });
});

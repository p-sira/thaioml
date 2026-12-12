import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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
active_author: "author_dr_somchai"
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

  it('renders the editor toolbar, content area, and comments sidebar with existing comments', async () => {
    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
      />
    );

    // Verify main toolbar buttons
    expect(screen.getByTitle(/Undo/i)).toBeInTheDocument();
    expect(screen.getByTitle(/Bold/i)).toBeInTheDocument();
    expect(screen.getByTitle(/Heading 1/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save to github/i })).toBeInTheDocument();

    // Verify comment is displayed in sidebar
    expect(
      screen.getByText(/Consider adding renal function contraindications/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Dr. Reviewer')).toBeInTheDocument();
    expect(screen.getAllByText(/ACE inhibitors first-line/i).length).toBe(2);

    // Verify word count & active user footer
    expect(screen.getByText(/Signed in as/i)).toBeInTheDocument();
    expect(screen.getByText('Sira Editor')).toBeInTheDocument();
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
      '@author_dr_somchai is currently the active author',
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

  it('edits overlapping virtual folder labels and saves them as arrays', async () => {
    render(<Editor initialContent={sampleMarkdown} filePath="webapp/content/docs/editorial/hypertension.md"
      isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Metadata' }));
    fireEvent.change(screen.getByLabelText('Editorial divisions'), {
      target: { value: 'Medical Microbiology, Infectious Diseases' },
    });
    fireEvent.change(screen.getByLabelText('Editorial sections'), {
      target: { value: 'Bacteria, Teaching / Revision' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save to github/i }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalled());
    const saved = jest.mocked(githubActions.saveMarkdownFile).mock.calls[0][1];
    expect(saved).toContain('editorial_division:\n  - Microbiology\n  - Infectious Diseases');
    expect(saved).toContain('editorial_section:\n  - Bacteria\n  - Teaching / Revision');
  });

  it('switches between Comments and Metadata sidebar tabs', async () => {
    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
      />
    );

    // Click Metadata tab
    const metadataTabBtn = screen.getByRole('button', { name: /metadata/i });
    fireEvent.click(metadataTabBtn);

    // Verify metadata fields are displayed
    expect(screen.getByDisplayValue('Management of Essential Hypertension')).toBeInTheDocument();
    expect(screen.getByDisplayValue('38341003')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Clinical guideline summary')).toBeInTheDocument();

    // Switch back to Comments tab
    const commentsTabBtn = screen.getByRole('button', { name: /comments/i });
    fireEvent.click(commentsTabBtn);

    expect(
      screen.getByText(/Consider adding renal function contraindications/i)
    ).toBeInTheDocument();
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

  it('collapses and expands the sidebar', async () => {
    render(
      <Editor
        initialContent={sampleMarkdown}
        filePath="guidelines/hypertension.md"
        isEditor={true}
        currentUser={mockCurrentUser}
      />
    );

    const toggleSidebarBtn = screen.getByTitle('Collapse Sidebar');
    fireEvent.click(toggleSidebarBtn);

    // Comments tab should be hidden when collapsed
    expect(screen.queryByPlaceholderText(/search comments/i)).not.toBeInTheDocument();

    // Re-expand sidebar
    const expandSidebarBtn = screen.getByTitle('Expand Sidebar');
    fireEvent.click(expandSidebarBtn);

    expect(screen.getByPlaceholderText(/search comments/i)).toBeInTheDocument();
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

  it('records a confirmed proxy review against the exact saved revision and displays server credits', async () => {
    const source = '---\ntitle: Review draft\nreview_status: in_review\nactive_author: sira\nauthors: [sira]\nassigned_reviewers: [professor]\nassigned_student_reviewers: [kk]\n---\n\nClinical content.\n';
    const canonical = source.replace('in_review', 'approved').replace('---\n\nClinical', 'reviewers: [professor]\nlast_medical_review: "2026-12-12"\nreview_history:\n  - reviewer: professor\n    kind: professional\n    revision: abc\n    reviewed_at: "2026-12-12T00:00:00Z"\n    recorded_by: p-sira\n---\n\nClinical');
    jest.mocked(githubActions.saveMarkdownFile).mockResolvedValueOnce({ success: true, content: canonical, sha: 'approved-sha' });
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="webapp/content/docs/editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    const record = screen.getByRole('button', { name: 'Record review' });
    expect(record).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /received verbal or written confirmation from @professor/i }));
    expect(record).toBeEnabled();
    fireEvent.click(record);
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(
      'webapp/content/docs/editorial/test.md', source, expect.any(String), 'draft-sha',
      { kind: 'professional', reviewer: 'professor', confirmed: true },
    ));
    await waitFor(() => expect(screen.getByText('Review history (1)')).toBeInTheDocument());
    expect(screen.getByDisplayValue('Approved')).toBeInTheDocument();
    expect(screen.getByText('2026-12-12')).toBeInTheDocument();
    expect(record).toBeDisabled();
  });

  it('lets an assigned student reviewer confirm their own review without enabling article editing', async () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nactive_author: sira\nauthors: [sira]\nassigned_reviewers: [professor]\nassigned_student_reviewers: [kk]\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="webapp/content/docs/editorial/test.md" isStudentReviewer currentUser="kk" />);
    expect(screen.getByTitle('Bold (Ctrl+B)')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    expect(screen.getByDisplayValue('Draft')).toBeDisabled();
    expect(screen.getByLabelText('Review type')).toHaveValue('student');
    expect(screen.queryByRole('option', { name: '@professor' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm that I have reviewed/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Record review' }));
    await waitFor(() => expect(githubActions.saveMarkdownFile).toHaveBeenCalledWith(
      'webapp/content/docs/editorial/test.md', source, expect.any(String), 'draft-sha',
      { kind: 'student', reviewer: 'kk', confirmed: true },
    ));
  });

  it('requires a saved revision before recording reviews', () => {
    const source = '---\ntitle: Draft\nreview_status: in_review\nactive_author: sira\nauthors: [sira]\nassigned_reviewers: [professor]\n---\n\nClinical content.\n';
    render(<Editor initialContent={source} initialSha="draft-sha" initialIsStaged filePath="webapp/content/docs/editorial/test.md" isEditor currentUser={mockCurrentUser} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    fireEvent.change(screen.getByDisplayValue('Draft'), { target: { value: 'Changed title' } });
    expect(screen.getByRole('button', { name: 'Record review' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /received verbal or written confirmation/i })).toBeDisabled();
    expect(githubActions.saveMarkdownFile).not.toHaveBeenCalled();
  });
});

import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import ArticleCredits from '@/components/ArticleCredits';

describe('Public article credits', () => {
  it('renders publication metadata even without individual credits', () => {
    render(<ArticleCredits metadata={{}} publication={{ version: 2, first_published: '2026-10-15', last_modified: '2026-12-01' }} />);
    const details = within(screen.getByRole('contentinfo', { name: 'Article credits' }));
    expect(details.getByText('Version:')).toBeInTheDocument();
    expect(details.getByText('2')).toBeInTheDocument();
    expect(details.getByText('2026-10-15')).toHaveAttribute('datetime', '2026-10-15');
    expect(details.getByText('2026-12-01')).toHaveAttribute('datetime', '2026-12-01');
  });

  it('renders completed contributions as profile links with their distinct roles', () => {
    render(<ArticleCredits metadata={{
      authors: ['sira', 'kk'],
      student_reviewers: ['student'],
      reviewers: ['professor'],
      editors: ['editor'],
      last_medical_review: '2026-12-12',
    }} />);

    const credits = within(screen.getByRole('contentinfo', { name: 'Article credits' }));
    expect(credits.getByText('Authors:')).toBeInTheDocument();
    expect(credits.getByText('Student reviewers:')).toBeInTheDocument();
    expect(credits.getByText('Reviewers:')).toBeInTheDocument();
    expect(credits.getByText('Editors:')).toBeInTheDocument();
    for (const username of ['sira', 'kk', 'student', 'professor', 'editor']) {
      expect(credits.getByRole('link', { name: `@${username}` })).toHaveAttribute('href', `/user/${username}`);
    }
    expect(credits.getByText('2026-12-12')).toHaveAttribute('datetime', '2026-12-12');
  });

  it('omits reviewer credits for authors and empty categories', () => {
    render(<ArticleCredits metadata={{
      authors: ['sira', 'kk'],
      student_reviewers: ['KK'],
      reviewers: ['sira', 'professor', 'professor'],
    }} />);
    expect(screen.getAllByRole('link', { name: '@sira' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: '@kk' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: '@professor' })).toHaveLength(1);
    expect(screen.queryByText('Student reviewers:')).not.toBeInTheDocument();
    expect(screen.queryByText('Editors:')).not.toBeInTheDocument();
    expect(screen.queryByText('Last medical review:')).not.toBeInTheDocument();
  });

  it('does not credit assignments or display an orphaned medical review date', () => {
    const metadata = {
      authors: [],
      active_author: 'assigned-author',
      assigned_student_reviewers: ['assigned-student'],
      assigned_reviewers: ['assigned-professor'],
      assigned_editor: 'assigned-editor',
      last_medical_review: '2026-12-12',
    };
    const { container } = render(<ArticleCredits metadata={metadata} />);
    expect(container).toBeEmptyDOMElement();
  });
});

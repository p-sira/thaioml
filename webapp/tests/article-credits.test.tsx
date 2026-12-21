import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import ArticleCredits from '@/components/ArticleCredits';

describe('Public article credits', () => {
  it('describes AI drafting alongside credited authors without claiming independent review', () => {
    render(<ArticleCredits metadata={{ ai_assistance: 'ai_drafted', authors: ['user_Sira'], contributor_names: { user_Sira: 'Sira' } }} />);
    expect(screen.getByRole('link', { name: 'Sira' })).toBeInTheDocument();
    expect(screen.getByText(/AI contributed to initial drafting or evidence synthesis/)).toHaveTextContent('The credited authors are responsible for the final content');
    expect(screen.queryByText('Reviewers:')).not.toBeInTheDocument();
  });
  it('shows compact article actions even without publication metadata or credits', () => {
    render(<ArticleCredits metadata={{}} compact><button>Share</button></ArticleCredits>);
    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Article details' })).not.toBeInTheDocument();
  });

  it('makes the autonomous release disclosure visible above the article', () => {
    const publication = { version: 0, first_published: '2026-12-21', last_modified: '2026-12-21' };
    render(<ArticleCredits metadata={{ ai_assistance: 'ai_generated' }} publication={publication} compact />);
    expect(screen.getByText('Version 0 · Updated')).toBeVisible();
    expect(screen.getByText('thaiomlbot generated this article entirely using AI. It was published without human verification or medical review.', { selector: 'p' })).toBeVisible();
  });

  it('shows publication details and credits in the popover with the concept ID', () => {
    const metadata = { snomed_id: '38341003', authors: ['user_Sira'], contributor_names: { user_Sira: 'Sira' } };
    const publication = { version: 2, first_published: '2026-10-15', last_modified: '2026-12-01' };
    render(<>
      <ArticleCredits metadata={metadata} publication={publication} compact />
      <ArticleCredits metadata={metadata} publication={publication} />
    </>);
    expect(screen.getByText('Version 2 · Updated')).toBeInTheDocument();
    expect(screen.getByText('Dec 1, 2026')).toHaveAttribute('datetime', '2026-12-01');
    const trigger = screen.getByRole('button', { name: 'Article details' });
    const popover = document.getElementById(trigger.getAttribute('popovertarget')!);
    expect(popover).toHaveAttribute('popover', 'auto');
    expect(popover).toBeInTheDocument();
    expect(within(popover!).getByText('SNOMED CT ID:')).toBeInTheDocument();
    expect(within(popover!).getByText('38341003')).toBeInTheDocument();
    expect(within(popover!).getByRole('link', { name: 'Sira' })).toBeInTheDocument();
    const footer = within(screen.getByRole('contentinfo', { name: 'Article credits' }));
    expect(footer.getByRole('link', { name: 'Sira' })).toBeInTheDocument();
    expect(footer.queryByText('SNOMED CT ID:')).not.toBeInTheDocument();
    expect(footer.queryByText('38341003')).not.toBeInTheDocument();
  });

  it('shows Article details when the only metadata is a legacy concept ID', () => {
    render(<ArticleCredits metadata={{ id: 38341003 }} compact />);
    const trigger = screen.getByRole('button', { name: 'Article details' });
    const popover = document.getElementById(trigger.getAttribute('popovertarget')!);
    expect(within(popover!).getByText('38341003')).toBeInTheDocument();
  });

  it('renders publication metadata even without individual credits', () => {
    render(<ArticleCredits metadata={{}} publication={{ version: 2, first_published: '2026-10-15', last_modified: '2026-12-01' }} />);
    const details = within(screen.getByRole('contentinfo', { name: 'Article credits' }));
    expect(details.getByText('Version:')).toBeInTheDocument();
    expect(details.queryByText('SNOMED CT ID:')).not.toBeInTheDocument();
    expect(details.getByText('2')).toBeInTheDocument();
    expect(details.getByText('2026-10-15')).toHaveAttribute('datetime', '2026-10-15');
    expect(details.getByText('2026-12-01')).toHaveAttribute('datetime', '2026-12-01');
  });

  it('renders completed contributions as profile links with their distinct roles', () => {
    render(<ArticleCredits metadata={{
      contributor_names: { user_Sira: 'Sira', user_kk: 'KK', user_student: 'Student', user_professor: 'Professor', user_editor: 'Editor' },
      authors: ['user_Sira', 'user_kk'],
      student_reviewers: ['user_student'],
      reviewers: ['user_professor'],
      editors: ['user_editor'],
      last_medical_review: '2026-12-12',
    }} />);

    const credits = within(screen.getByRole('contentinfo', { name: 'Article credits' }));
    expect(credits.getByText('Authors:')).toBeInTheDocument();
    expect(credits.getByText('Student reviewers:')).toBeInTheDocument();
    expect(credits.getByText('Reviewers:')).toBeInTheDocument();
    expect(credits.getByText('Editors:')).toBeInTheDocument();
    for (const [id, name] of Object.entries({ user_Sira: 'Sira', user_kk: 'KK', user_student: 'Student', user_professor: 'Professor', user_editor: 'Editor' })) {
      expect(credits.getByRole('link', { name })).toHaveAttribute('href', `/user/${id}`);
    }
    expect(credits.getByText('2026-12-12')).toHaveAttribute('datetime', '2026-12-12');
  });

  it('shows recorded qualifications alongside the credited reviewer only', () => {
    render(<ArticleCredits metadata={{
      contributor_names: { user_professor: 'Professor', user_legacy: 'Legacy reviewer' },
      reviewers: ['user_professor', 'user_legacy'],
      reviewer_qualifications: {
        user_professor: { verifiedMD: true, specialties: ['Internal Medicine'] },
        user_uncredited: { verifiedMD: true, specialties: ['Cardiology'] },
      },
    }} />);
    const credits = within(screen.getByRole('contentinfo', { name: 'Article credits' }));
    expect(credits.getByText('(Board-certified in Internal Medicine)')).toBeInTheDocument();
    expect(credits.getByRole('link', { name: 'Legacy reviewer' })).toBeInTheDocument();
    expect(credits.queryByText(/Cardiology/)).not.toBeInTheDocument();
  });

  it('omits reviewer credits for authors and empty categories', () => {
    render(<ArticleCredits metadata={{
      contributor_names: { user_Sira: 'Sira', user_kk: 'KK', user_student: 'Student', user_professor: 'Professor', user_editor: 'Editor' },
      authors: ['user_Sira', 'user_kk'],
      student_reviewers: ['user_kk'],
      reviewers: ['user_Sira', 'user_professor', 'user_professor'],
    }} />);
    expect(screen.getAllByRole('link', { name: 'Sira' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'KK' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Professor' })).toHaveLength(1);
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

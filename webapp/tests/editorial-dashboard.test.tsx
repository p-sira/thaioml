import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import DashboardClient from '@/app/editorial/DashboardClient';

describe('Editorial dashboard', () => {
  it('paginates active drafts for an admin acting as their author and searches the entire library', () => {
    const articles = Array.from({ length: 1304 }, (_, index) => ({
      path: `webapp/content/docs/editorial/topic-${index}.md`,
      data: { title: `Topic ${index + 1}`, review_status: 'drafting', active_author: 'psira' },
    }));
    render(<DashboardClient articles={articles} currentUser="psira" isAdmin isEditor
      isAuthor={false} isReviewer={false} isStudentReviewer={false} />);
    expect(screen.getAllByRole('article')).toHaveLength(24);
    expect(screen.getByText('Page 1 of 55 · 1304 articles')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Page 2 of 55 · 1304 articles')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Topic 25' })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'Topic 1304' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Topic 1304' })).toBeInTheDocument();
  });

  it('combines folder membership with search, status, pagination and the viewer’s assignments', () => {
    const articles = Array.from({ length: 60 }, (_, index) => ({
      path: `webapp/content/docs/editorial/topic-${index}.md`,
      data: {
        title: `Topic ${index + 1}`,
        review_status: index % 2 === 0 ? 'drafting' : 'in_review',
        active_author: index === 59 ? 'someone-else' : 'psira',
        specialty: index < 30 ? ['Microbiology'] : ['Pediatrics'],
        editorial_section: index < 30 ? ['Bacteria'] : [],
      },
    }));
    render(<DashboardClient articles={articles} currentUser="psira" isAdmin={false} isEditor={false}
      isAuthor isReviewer={false} isStudentReviewer={false} />);
    expect(screen.getByRole('button', { name: 'All articles 59' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Microbiology 30' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bacteria 30' }));
    expect(screen.getByText('Page 1 of 2 · 30 articles')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getAllByRole('article')).toHaveLength(6);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'drafting' } });
    expect(screen.getAllByRole('article')).toHaveLength(15);
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'Topic 1' } });
    expect(screen.getAllByRole('article')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Pediatrics 29' }));
    expect(screen.getByText('No articles found.')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search articles...'), { target: { value: 'Topic 60' } });
    expect(screen.getByText('No articles found.')).toBeInTheDocument();
  });
});

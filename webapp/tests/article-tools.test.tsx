import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useUser } from '@clerk/nextjs';
import ArticleContents from '@/components/ArticleContents';
import ArticleCredits from '@/components/ArticleCredits';
import ArticleTools, { PrintArticle } from '@/components/ArticleTools';
import { studioRevisionHref } from '@/lib/studio-article-route';

jest.mock('@clerk/nextjs', () => ({ useUser: jest.fn() }));

describe('Article navigation and tools', () => {
  it.each([
    ['signed-out visitor', null, false],
    ['author', { roles: ['author'] }, false],
    ['editor outside the article scope', { roles: ['division_editor'], editorialDivisions: ['Surgery'] }, false],
    ['editor in the article scope', { roles: ['division_editor'], editorialDivisions: ['Medicine'] }, true],
    ['administrator', { roles: ['admin'] }, true],
  ])('shows the Studio revision action in Article details for a %s when permitted', (_, metadata, permitted) => {
    jest.mocked(useUser).mockReturnValue({
      isLoaded: true, user: metadata && { id: 'user_editor', publicMetadata: metadata },
    } as ReturnType<typeof useUser>);
    render(<ArticleCredits metadata={{}} compact actions={
      <ArticleTools title="Asthma" path="/articles/asthma" citation="Asthma. ThaiOML" revision={{
        href: studioRevisionHref('articles/asthma.md'),
        scope: { editorial_division: ['Medicine'] },
      }} />
    } />);

    const details = screen.getByRole('region', { name: 'Article details' });
    const action = within(details).queryByRole('link', { name: 'Revise' });
    if (permitted) expect(action).toHaveAttribute('href', '/studio/editorial/asthma?revise=1');
    else expect(action).not.toBeInTheDocument();
  });

  it('uses compiled heading anchors and avoids nested links in contents', () => {
    const { container } = render(<ArticleContents mobile items={[
      { title: <>Clinical <a href="https://example.org/findings">findings</a></>, url: '#clinical-findings', depth: 2 },
      { title: 'References', url: '#article-references', depth: 2 },
    ]} />);
    expect(container.querySelector('details')).not.toHaveAttribute('open');
    const links = container.querySelectorAll('a');
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('href', '#clinical-findings');
    expect(links[0]).toHaveTextContent('Clinical findings');
    expect(links[1]).toHaveAttribute('href', '#article-references');
  });

  it('offers an email report with the article and version and invokes browser printing', () => {
    const print = jest.spyOn(window, 'print').mockImplementation(() => {});
    try {
      render(<>
        <ArticleTools title="Gram stain" path="/articles/gram-stain/" citation="Gram stain. ThaiOML" version={3} />
        <PrintArticle />
      </>);
      const href = screen.getByRole('link', { name: 'Report an error' }).getAttribute('href')!;
      const mail = new URL(href);
      expect(mail.pathname).toBe('info@thaioml.org');
      expect(mail.searchParams.get('subject')).toBe('Article error: Gram stain');
      expect(mail.searchParams.get('body')).toContain('Version: 3');
      expect(mail.searchParams.get('body')).toContain('/articles/gram-stain/');
      fireEvent.click(screen.getByRole('button', { name: 'Print' }));
      expect(print).toHaveBeenCalledTimes(1);
    } finally {
      print.mockRestore();
    }
  });
});

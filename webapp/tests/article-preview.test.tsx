/* eslint-disable @next/next/no-html-link-for-pages -- Exercise the native anchors produced by the MDX renderer. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ArticleAbstractPreviews from '@/components/ArticleAbstractPreviews';
import { articlePreviewAttributes, articlePreviewPath } from '@/lib/article-preview';

describe('Article abstract previews', () => {
  it('prints collapsed teaching content and restores its original disclosure state afterward', () => {
    const { container } = render(<ArticleAbstractPreviews>
      <ul><li className="article-disclosure"><details><summary>Closed</summary>Teaching content</details></li>
        <li className="article-disclosure"><details open><summary>Open</summary>More content</details></li></ul>
      <details><summary>Contents</summary>Navigation</details>
    </ArticleAbstractPreviews>);
    const [closed, open, navigation] = container.querySelectorAll('details');
    fireEvent(window, new Event('beforeprint'));
    expect(closed.open).toBe(true);
    expect(open.open).toBe(true);
    expect(navigation.open).toBe(false);
    fireEvent(window, new Event('afterprint'));
    expect(closed.open).toBe(false);
    expect(open.open).toBe(true);
  });

  const current = '/articles/current';
  const abstract = 'A concise summary of the target article.';
  const lookup = (path: string) => path === '/articles/target' ? { title: 'Target article', abstract } : undefined;

  it('resolves internal article destinations and preserves original link behavior', () => {
    for (const href of ['/articles/target', '/articles/target/#overview', 'target', './target', 'https://thaioml.org/articles/target']) {
      expect(articlePreviewAttributes(href, current, lookup)).toEqual({
        'data-article-title': 'Target article',
        'data-article-abstract': abstract,
      });
    }
  });

  it('excludes external links, citations, self-links, drafts, missing destinations and missing abstracts', () => {
    for (const href of ['https://example.com/articles/target', '//example.com/articles/target',
      'https://thaioml.org.example.com/articles/target', '#reference-a', '?mode=read',
      '/articles/current#overview', '/stub/123', '/studio/target', 'snomed:123',
      'javascript:alert(1)', '/articles/target/child']) {
      expect(articlePreviewPath(href, current)).toBeUndefined();
    }
    expect(articlePreviewAttributes('/articles/missing', current, lookup)).toEqual({});
    expect(articlePreviewAttributes('/articles/target', current, () => ({ title: 'Target', abstract: '  ' }))).toEqual({});
  });

  it('opens on keyboard focus, safely renders plain text, and dismisses with Escape', async () => {
    const view = render(<ArticleAbstractPreviews>
      <a href="/articles/target" data-article-title="Target article" data-article-abstract={'Plain <strong>text</strong>'}>Read target</a>
      <a href="https://example.com">External link</a>
    </ArticleAbstractPreviews>);
    const target = screen.getByRole('link', { name: 'Read target' });
    act(() => target.focus());
    const tooltip = await screen.findByRole('tooltip');
    await waitFor(() => expect(tooltip).toHaveTextContent('Plain <strong>text</strong>'));
    expect(tooltip.querySelector('p strong')).toBeNull();
    expect(target).toHaveAttribute('href', '/articles/target');
    expect(target.getAttribute('aria-describedby')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
    act(() => screen.getByRole('link', { name: 'External link' }).focus());
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    view.unmount();
  });

  it('opens on pointer hover and cleans up on unmount', async () => {
    const view = render(<ArticleAbstractPreviews>
      <a href="/articles/target" {...articlePreviewAttributes('/articles/target', current, lookup)}>Read target</a>
    </ArticleAbstractPreviews>);
    fireEvent.mouseOver(screen.getByRole('link'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(abstract);
    view.unmount();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('previews the cited reference without changing its bibliography link', async () => {
    const view = render(<ArticleAbstractPreviews>
      <a href="#reference-study" data-reference-label="Reference 2" data-reference-preview={'Study authors. <Clinical paper>. 2026.'}>2</a>
    </ArticleAbstractPreviews>);
    const citation = screen.getByRole('link', { name: '2' });
    act(() => citation.focus());
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Reference 2');
    expect(tooltip).toHaveTextContent('Study authors. <Clinical paper>. 2026.');
    expect(tooltip.querySelector('clinical')).toBeNull();
    expect(citation).toHaveAttribute('href', '#reference-study');
    view.unmount();
  });

  it('shows the contextual expansion for a terminology stub without an abstract', async () => {
    const view = render(<ArticleAbstractPreviews>
      <a href="/stub/123" data-terminology-label="Mitral stenosis">MS</a>
    </ArticleAbstractPreviews>);
    const link = screen.getByRole('link', { name: 'MS' });
    act(() => link.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Mitral stenosis');
    expect(link).toHaveAttribute('href', '/stub/123');
    view.unmount();
  });

  it('opens an information marker on click, with a standardized title and plain text explanation', async () => {
    const view = render(<ArticleAbstractPreviews>
      <button type="button" aria-label="Institution dependent" data-article-info="institution-dependent" data-info-label="Institution dependent" data-info-text={'Local <strong>policy</strong> may vary.'}>i</button>
    </ArticleAbstractPreviews>);
    const marker = screen.getByRole('button', { name: 'Institution dependent' });
    fireEvent.click(marker);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.querySelector('strong')).toHaveTextContent('Institution dependent');
    expect(tooltip).toHaveTextContent('Local <strong>policy</strong> may vary.');
    expect(tooltip.querySelector('p strong')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
    view.unmount();
  });
});

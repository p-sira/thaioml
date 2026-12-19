/* eslint-disable @next/next/no-html-link-for-pages -- Exercise the native anchors produced by the MDX renderer. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ArticleAbstractPreviews from '@/components/ArticleAbstractPreviews';
import ArticlePreview from '@/components/cms/ArticlePreview';
import { articleInfoMarkdown } from '@/lib/article-info';
import { citationGroups } from '@/lib/citations';
import { explicitSnomedLinks } from '@/lib/explicit-snomed-links';
import { articlePreviewAttributes, articlePreviewPath } from '@/lib/article-preview';

// The published corpus is not present in a clean CI checkout.
jest.mock('../public/studio-articles.json', () => [
  { path: 'articles/target.md', data: { title: 'Target article', abstract: 'A concise summary of the target article.' } },
]);

describe('Article abstract previews', () => {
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
    const explanation = 'Local <strong>policy</strong> may vary.\n\nCheck locally.';
    const view = render(<ArticleAbstractPreviews>
      <button type="button" aria-label="Information" data-article-info="information" data-info-label="Information" data-info-text={explanation}>i</button>
    </ArticleAbstractPreviews>);
    const marker = screen.getByRole('button', { name: 'Information' });
    fireEvent.click(marker);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.querySelector('strong')).toHaveTextContent('Information');
    const note = tooltip.querySelector('p');
    expect(note?.textContent).toBe(explanation);
    expect(note).toHaveClass('whitespace-pre-wrap');
    expect(note?.querySelector('strong')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
    view.unmount();
  });

  it('renders formatted notes with resolved terminology links and article-wide citations', async () => {
    const note = '**Key** *tip* [Diabetes](snomed:73211009) [@note]\n<img src=x> [Unsafe](javascript:alert(1))';
    const mark = articleInfoMarkdown('treatment', note, 'markdown');
    const body = `| Note |\n| --- |\n| Teaching ${mark} |\n\nAn ordinary citation [@other] and a repeat [@note].`;
    const references = [{ id: 'other', text: 'Second in article' }, { id: 'note', text: 'First in article', url: 'https://example.org/study' }];
    expect(citationGroups(body)).toEqual([['note'], ['other'], ['note']]);
    expect(explicitSnomedLinks(body)).toEqual([{ id: '73211009', label: 'Diabetes' }]);
    const view = render(<ArticlePreview body={body} metadata={{ references }} filePath="articles/test.md" />);
    const marker = screen.getByRole('button', { name: 'Treatment details' });
    expect(marker).toHaveAttribute('aria-haspopup', 'dialog');
    act(() => marker.focus());
    fireEvent.click(marker);
    const dialog = within(await screen.findByRole('dialog', { name: 'Treatment details' }));
    expect(dialog.getByText('Key').tagName).toBe('STRONG');
    expect(dialog.getByText('tip').tagName).toBe('EM');
    const snomed = dialog.getByRole('link', { name: 'Diabetes' });
    expect(snomed.getAttribute('href')).toMatch(/^\/(?:stub\/73211009|articles\/)/);
    expect(dialog.getByRole('link', { name: 'Reference 1' })).toHaveAttribute('href', '#reference-note');
    expect(dialog.queryByRole('img')).toBeNull();
    expect(dialog.queryByRole('link', { name: 'Unsafe' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Reference 2' })).toHaveAttribute('href', '#reference-other');
    const noteReference = view.container.querySelector('#reference-note')!;
    expect(noteReference).toHaveTextContent(/^\^ a b First in article$/);
    const noteLinks = within(noteReference as HTMLElement);
    const firstBacklink = noteLinks.getByRole('link', { name: 'Back to citation 1 of reference 1' });
    expect(firstBacklink).toHaveAttribute('href', '#marker-note-1');
    expect(firstBacklink.closest('sup')).toHaveTextContent('a b');
    expect(noteLinks.getByRole('link', { name: 'Back to citation 2 of reference 1' })).toHaveAttribute('href', '#citation-2');
    expect(noteLinks.getByRole('link', { name: 'Source for reference 1' })).toHaveAttribute('href', 'https://example.org/study');
    expect(screen.getByRole('link', { name: 'Back to citation 1 of reference 2' })).toHaveTextContent('^');
    await waitFor(() => expect(snomed).toHaveFocus());
    fireEvent.keyDown(snomed, { key: 'Escape' });
    await waitFor(() => expect(marker).toHaveFocus());
    view.unmount();
  });

  it('opens unlinked treatment details by keyboard and provides numbered bibliography links', async () => {
    const view = render(<ArticleAbstractPreviews>
      <span data-treatment-details={'First line\n<em>Plain text</em>'} data-treatment-refs="study" data-treatment-reference-numbers="2">Treatment</span>
      <ol><li id="reference-other">Other source</li><li id="reference-study">Study source</li></ol>
    </ArticleAbstractPreviews>);
    const marker = screen.getByRole('button', { name: 'Treatment' });
    expect(marker).toHaveAttribute('aria-haspopup', 'dialog');
    act(() => marker.focus());
    const popup = await screen.findByRole('dialog', { name: 'Treatment details' });
    expect(popup.querySelector('.article-preview-treatment')?.textContent).toBe('First line\n<em>Plain text</em>');
    expect(popup.querySelector('em')).toBeNull();
    const link = screen.getByRole('link', { name: 'Reference 2' });
    expect(link).toHaveAttribute('href', '#reference-study');
    fireEvent.keyDown(marker, { key: 'Enter' });
    await waitFor(() => expect(link).toHaveFocus());
    fireEvent.keyDown(link, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(marker).toHaveFocus();
    view.unmount();
  });

  it('combines a linked treatment with its abstract, preserves navigation in the popup and modified clicks', async () => {
    const view = render(<ArticleAbstractPreviews>
      <span data-treatment-details="Treatment once daily" data-treatment-refs="study" data-treatment-reference-numbers="1">
        <a href="/articles/target" target="_blank" {...articlePreviewAttributes('/articles/target', current, lookup)}>Treatment</a>
      </span>
      <ol><li id="reference-study">Study source</li></ol>
    </ArticleAbstractPreviews>);
    const marker = screen.getByRole('link', { name: 'Treatment' });
    expect(marker.parentElement).not.toHaveAttribute('role');
    expect(marker.parentElement).not.toHaveAttribute('tabindex');
    expect(marker).toHaveAttribute('href', '/articles/target');
    expect(fireEvent.click(marker)).toBe(false);
    const popup = await screen.findByRole('dialog');
    expect(popup).toHaveTextContent(abstract);
    expect(popup).toHaveTextContent('Treatment once daily');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    const orderLink = within(popup).getByRole('link', { name: 'Treatment' });
    expect(orderLink).toHaveAttribute('href', expect.stringContaining('/articles/target'));
    expect(orderLink).toHaveAttribute('target', '_blank');
    expect(popup).not.toHaveTextContent('Open Target article');
    expect(fireEvent.click(marker, { ctrlKey: true })).toBe(true);
    view.unmount();
  });

  it('preserves formatted selected Markdown and automatic terminology links in Studio Preview', async () => {
    const view = render(<ArticlePreview
      filePath="editorial/test.md"
      body={'- Use <span data-treatment-details="Salbutamol&#10;Ipratropium&#10;&lt;b&gt;Plain&lt;/b&gt;" data-treatment-refs="study">**Salbutamol**</span>.'}
      metadata={{ references: [{ id: 'study', text: 'Study source' }], snomed_links: { Salbutamol: { target: '372897005 | Salbutamol', matchCase: false }, ipratropium: { target: '372898000 | Ipratropium', matchCase: false } } }}
    />);
    const link = screen.getByRole('link', { name: 'Salbutamol' });
    expect(link.closest('strong')).toBeTruthy();
    expect(link.closest('[data-treatment-details]')).toHaveAttribute('data-treatment-details', 'Salbutamol\nIpratropium\n<b>Plain</b>');
    fireEvent.mouseOver(link);
    const popup = await screen.findByRole('dialog');
    expect(popup).toHaveTextContent('<b>Plain</b>');
    expect(popup.querySelector('b')).toBeNull();
    expect(screen.getByRole('link', { name: 'Reference 1' })).toHaveAttribute('href', '#reference-study');
    expect(within(popup).getByRole('link', { name: 'Salbutamol' })).toHaveAttribute('href', expect.stringContaining(link.getAttribute('href')!));
    expect(within(popup).getByRole('link', { name: 'Ipratropium' })).toHaveAttribute('href', '/stub/372898000');
    expect(popup.querySelector('.article-preview-treatment')?.textContent).toBe('Salbutamol\nIpratropium\n<b>Plain</b>');
    view.unmount();
  });

  it('rejects a treatment annotation with unsupported HTML attributes', () => {
    render(<ArticlePreview
      filePath="editorial/test.md"
      body={'- <span data-treatment-details="Unsafe" data-treatment-refs="study" onclick="alert(1)">Rejected mark</span>.'}
      metadata={{ references: [{ id: 'study', text: 'Study source' }] }}
    />);
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid treatment details mark.');
  });

  it('unifies an authored link and its treatment annotation on focus', async () => {
    const view = render(<ArticlePreview
      filePath="editorial/test.md"
      body={'[<span data-treatment-details="Details" data-treatment-refs="study">Treatment</span>](/articles/target)'}
      metadata={{ references: [{ id: 'study', text: 'Study source' }] }}
    />);
    const link = screen.getByRole('link', { name: 'Treatment' });
    expect(link.closest('[data-treatment-details]')).not.toHaveAttribute('tabindex');
    act(() => link.focus());
    const popup = await screen.findByRole('dialog');
    expect(link).toHaveAttribute('data-article-abstract', abstract);
    expect(popup).toHaveTextContent(abstract);
    expect(popup).toHaveTextContent('Details');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    view.unmount();
  });

  it.each(['inline', 'reference'])('gives each occurrence in an authored %s link its own popup and retains unmarked navigation', async kind => {
    const label = 'Unmarked **<span data-treatment-details="First details" data-treatment-refs="a">First drug</span> and <span data-treatment-details="Second details" data-treatment-refs="b">Second drug</span>** tail';
    const destination = '/articles/target';
    const body = kind === 'inline' ? `[${label}](${destination})` : `[${label}][article]\n\n[article]: ${destination}`;
    const view = render(<ArticlePreview filePath="editorial/test.md" body={body}
      metadata={{ references: [{ id: 'a', text: 'First study' }, { id: 'b', text: 'Second study' }] }} />);
    const first = screen.getByRole('link', { name: 'First drug' });
    const second = screen.getByRole('link', { name: 'Second drug' });
    const plain = screen.getByRole('link', { name: 'Unmarked' });
    for (const link of [first, second, plain, screen.getByRole('link', { name: 'and' }), screen.getByRole('link', { name: 'tail' })]) {
      expect(link).toHaveAttribute('href', '/studio/editorial/target?linked=1');
    }
    expect(first.querySelector('strong')).toHaveTextContent('First drug');
    expect(second.querySelector('strong')).toHaveTextContent('Second drug');
    expect(first.closest('[data-treatment-details]')).toHaveAttribute('id', 'treatment-1');
    expect(second.closest('[data-treatment-details]')).toHaveAttribute('id', 'treatment-2');
    expect(first.closest('[data-treatment-details]')).not.toHaveAttribute('tabindex');
    expect(second.closest('[data-treatment-details]')).not.toHaveAttribute('tabindex');
    expect(plain.closest('[data-treatment-details]')).toBeNull();
    expect(plain).not.toHaveAttribute('aria-haspopup');

    fireEvent.mouseOver(first);
    let popup = await screen.findByRole('dialog');
    expect(popup).toHaveTextContent('First details');
    expect(popup).not.toHaveTextContent('Second details');
    expect(screen.getByRole('link', { name: 'Reference 1' })).toHaveAttribute('href', '#reference-a');
    expect(screen.queryByRole('link', { name: 'Reference 2' })).not.toBeInTheDocument();
    expect(fireEvent.click(second)).toBe(false);
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('Second details'));
    popup = screen.getByRole('dialog');
    expect(popup).not.toHaveTextContent('First details');
    expect(screen.getByRole('link', { name: 'Reference 2' })).toHaveAttribute('href', '#reference-b');
    expect(screen.queryByRole('link', { name: 'Reference 1' })).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    act(() => plain.focus());
    const tooltip = await screen.findByRole('tooltip');
    expect(plain).toHaveAttribute('data-article-abstract', abstract);
    expect(tooltip).toHaveTextContent(abstract);
    expect(fireEvent.click(plain)).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    view.unmount();
  });
});

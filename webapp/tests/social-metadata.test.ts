import { articleSocialImagePath, articleSocialMetadata, homeMetadata } from '@/lib/social-metadata';

describe('public social previews', () => {
  it('uses the canonical homepage and a large branded image', () => {
    expect(homeMetadata.alternates?.canonical?.toString()).toBe('https://thaioml.org/');
    expect(homeMetadata.openGraph).toMatchObject({ type: 'website', siteName: 'ThaiOML', images: [{ url: new URL('https://thaioml.org/social-preview.png') }] });
    expect(homeMetadata.twitter).toMatchObject({ card: 'summary_large_image' });
  });

  it('uses the article abstract, canonical URL and publication dates', () => {
    const metadata = articleSocialMetadata({ title: 'Gram stain', abstract: '  Differential bacterial\n staining.  ', description: 'Other description' }, '/articles/gram-stain', {
      version: 2, first_published: '2026-12-01', last_modified: '2026-12-13',
    });
    expect(metadata.alternates?.canonical?.toString()).toBe('https://thaioml.org/articles/gram-stain');
    const imagePath = articleSocialImagePath('/articles/gram-stain', { title: 'Gram stain', abstract: 'Differential bacterial staining.' })!;
    expect(metadata.openGraph).toMatchObject({ type: 'article', title: 'Gram stain', description: 'Differential bacterial staining.', publishedTime: '2026-12-01', modifiedTime: '2026-12-13', images: [{ url: new URL(imagePath, 'https://thaioml.org'), width: 1200, height: 630, alt: 'Gram stain — ThaiOML' }] });
    expect(metadata.twitter).toMatchObject({ title: 'Gram stain', description: 'Differential bacterial staining.', card: 'summary_large_image' });
  });

  it('falls back to a description or a title-based summary without inventing dates', () => {
    expect(articleSocialMetadata({ title: 'Gram stain', abstract: ' ', description: 'Staining method.' }, '/articles/gram-stain').description).toBe('Staining method.');
    const metadata = articleSocialMetadata({ title: 'Gram stain' }, '/articles/gram-stain');
    expect(metadata.description).toBe('Read Gram stain in the Open Medical Library of Thailand.');
    expect(metadata.openGraph).not.toHaveProperty('publishedTime');
  });

  it('uses stable, distinct paths that change with the article text', () => {
    const data = { title: 'Gram stain', abstract: 'Differential bacterial staining.' };
    const path = articleSocialImagePath('/articles/gram-stain', data);
    expect(path).toMatch(/^\/social-preview\/gram-stain-[a-f0-9]{16}\.png$/);
    expect(articleSocialImagePath('/articles/gram-stain/', { ...data, abstract: '  Differential bacterial\n staining. ' })).toBe(path);
    expect(articleSocialImagePath('/articles/gram-stain', { ...data, abstract: 'Updated abstract.' })).not.toBe(path);
    expect(articleSocialImagePath('/articles/another-article', data)).not.toBe(path);
    expect(articleSocialImagePath('/studio/private', data)).toBeUndefined();
  });
});

'use server';

import { ArticleInputError } from '@/lib/article-input-error';
import { saveStudioRedirects } from '@/lib/studio-redirects';

export async function saveRedirects(input: unknown, revision: unknown) {
  try {
    return { data: await saveStudioRedirects(input, revision) };
  } catch (error) {
    if (error instanceof ArticleInputError) return { error: error.message };
    console.error('Studio redirect save failed', error);
    return { error: 'The save could not be confirmed. Reload the editor to check the latest saved redirects.' };
  }
}

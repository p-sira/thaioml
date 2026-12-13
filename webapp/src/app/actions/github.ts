'use server';

import {
  saveMarkdownFile as saveDraft,
  moveMarkdownFile as publishDraft,
  removeArticleMedia as removeMedia,
} from '@/lib/studio-github';
import { ArticleInputError } from '@/lib/article-input-error';
import type { ReviewRequest } from '@/lib/editorial-review';

/** Return expected failures through the Server Action transport. React masks thrown
 * server exceptions in production; never serialize raw GitHub or Clerk errors. */
async function runMutation<T extends object>(initialStage: string, run: (report: (stage: string) => void) => Promise<T>) {
  let stage = initialStage;
  try {
    const result = await run(value => { stage = value; });
    return { ...result, success: true as const };
  } catch (error) {
    if (error instanceof ArticleInputError) {
      return { success: false as const, error: error.message };
    }
    const reference = crypto.randomUUID();
    const status = typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number'
      ? error.status : undefined;
    // Avoid logging SDK request objects, which may contain credentials or drafts.
    console.error('Studio mutation failed', {
      reference, stage, status,
      name: error instanceof Error ? error.name : 'Unknown error',
      frames: error instanceof Error ? error.stack?.split('\n').filter(line => /^\s+at /.test(line)).slice(0, 6) : undefined,
    });
    const upstream = status === undefined ? '' : ` (HTTP ${status})`;
    const hint = status === 409 || status === 422
      ? ' Reload the article and check for concurrent changes or GitHub branch rules before retrying.'
      : status === 403
        ? ' Check the content repository credential and branch permissions.'
        : ' Contact an administrator if the problem persists.';
    return { success: false as const, error: `Could not ${stage}${upstream}.${hint} Reference: ${reference}` };
  }
}

export async function saveMarkdownFile(filePath: string, content: string, message: string, expectedSha?: string | null, reviewRequest?: ReviewRequest) {
  return runMutation('prepare the editorial draft', report => saveDraft(filePath, content, message, expectedSha, reviewRequest, report));
}

export async function moveMarkdownFile(oldPath: string, newPath: string, content: string, message: string, expectedSha?: string | null) {
  return runMutation('prepare the approved article for publication', report => publishDraft(oldPath, newPath, content, message, expectedSha, report));
}

export async function removeArticleMedia(filePath: string, expectedSha: string, id: string) {
  return runMutation('prepare image removal', report => removeMedia(filePath, expectedSha, id, report));
}

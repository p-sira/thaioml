'use server';

import {
  saveMarkdownFile as saveDraft,
  confirmArticleSave as confirmSave,
  moveMarkdownFile as publishDraft,
  removeArticleMedia as removeMedia,
  rejectArticleRevision as rejectRevision,
  getArticleComparison,
  listArticleRevisions as listRevisions,
  loadArticleRevision as loadRevision,
} from '@/lib/studio-github';
import { ArticleInputError, ArticleRevisionChangedError } from '@/lib/article-input-error';
import type { ArticleWriteRequest } from '@/lib/editorial-review';
import type { ArticlePublicationOptions } from '@/lib/author-contribution';
import type { ArticleComparisonBase } from '@/lib/article-comparison';
import { EditorialBranchChangedError, EditorialWriteUnconfirmedError } from '@/lib/github-media';
import { isRateLimited, upstreamStatus } from '@/lib/github-query';

/** Return expected failures through the Server Action transport. React masks thrown
 * server exceptions in production; never serialize raw GitHub or Clerk errors. */
async function runMutation<T extends object>(initialStage: string, run: (report: (stage: string) => void) => Promise<T>,
  operation?: 'save' | 'review' | 'publish',
) {
  let stage = initialStage;
  const started = performance.now();
  let stageStarted = started;
  const stages: Record<string, number> = {};
  let retries = 0;
  let outcome = 'error';
  const recordStage = (now: number) => {
    stages[stage] = (stages[stage] ?? 0) + now - stageStarted;
    stageStarted = now;
  };
  try {
    const result = await run(value => {
      if (operation) {
        recordStage(performance.now());
        if (value === 'wait to retry the branch update') retries++;
      }
      stage = value;
    });
    outcome = 'confirmed';
    return { ...result, success: true as const };
  } catch (error) {
    if (error instanceof ArticleRevisionChangedError) {
      outcome = 'revision_changed';
      return { success: false as const, code: error.revision === 'publication' ? 'publication_changed' as const : 'article_changed' as const, error: error.message };
    }
    if (error instanceof ArticleInputError) {
      outcome = 'invalid';
      return { success: false as const, error: error.message };
    }
    if (error instanceof EditorialBranchChangedError) {
      outcome = 'busy';
      return { success: false as const, code: 'busy' as const, error: 'Studio is temporarily busy. Your edits are preserved. Please try again.' };
    }
    if (error instanceof EditorialWriteUnconfirmedError) {
      outcome = 'unconfirmed';
      console.warn('Studio write unconfirmed', { stage, status: upstreamStatus(error.cause) });
      return { success: false as const, code: 'unconfirmed' as const, error: error.message };
    }
    const reference = crypto.randomUUID();
    const status = upstreamStatus(error);
    const rateLimited = isRateLimited(error);
    if (rateLimited) outcome = 'rate_limited';
    // Avoid logging SDK request objects, which may contain credentials or drafts.
    console.error('Studio mutation failed', {
      reference, stage, status, rateLimited,
      name: error instanceof Error ? error.name : 'Unknown error',
      frames: error instanceof Error ? error.stack?.split('\n').filter(line => /^\s+at /.test(line)).slice(0, 6) : undefined,
    });
    let hint = 'Try again. If the problem persists, share the reference below with a Studio administrator.';
    if (rateLimited) {
      hint = 'A service is limiting Studio requests. Wait a few minutes before trying again.';
    } else if (stage === 'verify your Studio session' || stage === 'validate contributor and review details') {
      hint = 'Studio could not verify account or article details. Try again. If the problem persists, share the reference below with a Studio administrator.';
    } else if (status === 401 || status === 403 || status === 404) {
      hint = 'Ask a Studio administrator to check GitHub repository access and editorial branch permissions.';
    } else if (status === 409 || status === 422) {
      hint = stage === 'update the editorial branch'
        ? 'GitHub rejected the branch update. Ask a Studio administrator to check the editorial branch rules.'
        : 'GitHub rejected the changes during validation. Share the reference below with a Studio administrator.';
    } else if (stage === 'update the editorial branch') {
      hint = 'GitHub did not confirm the save. Keep this tab open and check the saved revision in another tab before retrying.';
    }
    return { success: false as const, error: `Could not ${stage}. ${hint}\nReference: ${reference}` };
  } finally {
    if (operation) {
      const now = performance.now();
      recordStage(now);
      console.info('Studio article save timing', {
        operation, outcome, retries, durationMs: Math.round(now - started),
        stageMs: Object.fromEntries(Object.entries(stages).map(([name, ms]) => [name, Math.round(ms)])),
      });
    }
  }
}

export async function saveMarkdownFile(filePath: string, content: string, message: string, expectedSha?: string | null, reviewRequest?: ArticleWriteRequest) {
  return runMutation('validate the proposed article', report => saveDraft(filePath, content, message, expectedSha, reviewRequest, report),
    reviewRequest && 'kind' in reviewRequest ? 'review' : 'save');
}

export async function moveMarkdownFile(oldPath: string, newPath: string, content: string, message: string, expectedSha: string | null, expectedPublishedSha: string | null, options?: ArticlePublicationOptions) {
  return runMutation('validate the proposed article', report => publishDraft(oldPath, newPath, content, message, expectedSha, expectedPublishedSha, report, options), 'publish');
}

export async function confirmArticleSave(filePath: string, content: string, expectedSha: string | null, reviewRequest?: ArticleWriteRequest, publication?: ArticlePublicationOptions & { expectedSha: string | null }) {
  try {
    const result = await confirmSave(filePath, content, expectedSha, reviewRequest, publication);
    return result ? { ...result, success: true as const } : null;
  } catch (error) {
    console.warn('Studio save verification unavailable', { status: upstreamStatus(error), name: error instanceof Error ? error.name : 'Unknown error' });
    return null;
  }
}

export async function removeArticleMedia(filePath: string, expectedSha: string, id: string) {
  return runMutation('prepare image removal', report => removeMedia(filePath, expectedSha, id, report));
}

export async function rejectArticleRevision(filePath: string, expectedSha: string, expectedPublishedSha: string) {
  return runMutation('verify your Studio session', report => rejectRevision(filePath, expectedSha, expectedPublishedSha, report));
}

export async function loadArticleComparison(filePath: string, base: ArticleComparisonBase) {
  try {
    return { success: true as const, comparison: await getArticleComparison(filePath, base) };
  } catch (error) {
    if (error instanceof ArticleInputError) return { success: false as const, error: error.message };
    console.error('Studio comparison lookup failed', { status: upstreamStatus(error), name: error instanceof Error ? error.name : 'Unknown error' });
    return { success: false as const, error: 'Unable to load the comparison revision. Try again.' };
  }
}

export async function listArticleRevisions(filePath: string, page: number) {
  try {
    return { success: true as const, history: await listRevisions(filePath, page) };
  } catch (error) {
    if (error instanceof ArticleInputError) return { success: false as const, error: error.message };
    console.error('Studio history lookup failed', { status: upstreamStatus(error), name: error instanceof Error ? error.name : 'Unknown error' });
    return { success: false as const, error: 'Unable to load the article history. Try again.' };
  }
}

export async function loadArticleRevision(filePath: string, version: number) {
  try {
    return { success: true as const, comparison: await loadRevision(filePath, version) };
  } catch (error) {
    if (error instanceof ArticleInputError) return { success: false as const, error: error.message };
    console.error('Studio revision lookup failed', { status: upstreamStatus(error), name: error instanceof Error ? error.name : 'Unknown error' });
    return { success: false as const, error: 'Unable to load the comparison revision. Try again.' };
  }
}

import { uploadArticleMedia } from '@/lib/studio-github';
import { maxImageBytes } from '@/lib/article-media';
import { ArticleInputError, ArticleRevisionChangedError } from '@/lib/article-input-error';
import { EditorialBranchChangedError, EditorialWriteUnconfirmedError } from '@/lib/github-media';
import { auth } from '@clerk/nextjs/server';

export async function POST(request: Request) {
  const headers = { 'Cache-Control': 'no-store' };
  // Unlike a Server Action, a multipart Route Handler needs an explicit
  // same-origin check. Clerk and draft ownership are checked by the action.
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ error: 'Invalid request origin.' }, { status: 403, headers });
  }
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data;')) {
    return Response.json({ error: 'Expected multipart image upload.' }, { status: 415, headers });
  }
  const length = Number(request.headers.get('content-length'));
  if (length > maxImageBytes + 65536) {
    return Response.json({ error: 'Image uploads are limited to 5 MB.' }, { status: 413, headers });
  }
  try {
    const { userId } = await auth();
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401, headers });
    // Read a bounded body even when Content-Length is missing or false.
    const reader = request.body?.getReader();
    if (!reader) throw new Error('Missing upload.');
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxImageBytes + 65536) {
        await reader.cancel();
        return Response.json({ error: 'Image uploads are limited to 5 MB.' }, { status: 413, headers });
      }
      chunks.push(value);
    }
    const form = await new Response(new Blob(chunks as BlobPart[]), {
      headers: { 'Content-Type': request.headers.get('content-type')! },
    }).formData();
    const path = form.get('filePath');
    const sha = form.get('expectedSha');
    if (typeof path !== 'string' || typeof sha !== 'string' || !sha) throw new Error('Save the draft first.');
    const result = await uploadArticleMedia(path, sha, form);
    return Response.json(result, { headers });
  } catch (error) {
    if (error instanceof ArticleRevisionChangedError) {
      return Response.json({ code: 'article_changed', error: error.message }, { status: 409, headers });
    }
    if (error instanceof EditorialBranchChangedError) {
      return Response.json({ code: 'busy', error: 'Studio is temporarily busy. Your edits are preserved. Please try again.' }, { status: 409, headers });
    }
    if (error instanceof EditorialWriteUnconfirmedError) {
      console.warn('Studio image upload unconfirmed');
      return Response.json({ code: 'unconfirmed', error: error.message }, { status: 503, headers });
    }
    // Do not include upstream request objects, GitHub responses or credentials.
    const message = error instanceof Error && !('status' in error) ? error.message : 'Image upload failed. Check the draft and storage configuration.';
    return Response.json({ error: message }, { status: error instanceof ArticleInputError ? error.httpStatus ?? 400 : 400, headers });
  }
}

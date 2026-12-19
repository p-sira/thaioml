'use server';

import { ArticleInputError } from '@/lib/article-input-error';
import {
  approveCertificatePreview, cosignCertificate, previewCertificate, revokeCertificate, searchCertificateRecipients, updateSavedSignature,
} from '@/lib/studio-certificates';

async function result<T>(run: () => Promise<T>) {
  try {
    return { data: await run() };
  } catch (error) {
    return { error: error instanceof ArticleInputError ? error.message : 'Studio certificates are unavailable. Please try again.' };
  }
}

export async function searchRecipients(query: string) {
  return result(() => searchCertificateRecipients(query));
}
export async function preview(input: unknown) {
  return result(() => previewCertificate(input));
}
export async function approve(id: string, input: unknown, token: string, rank: unknown) {
  return result(() => approveCertificatePreview(id, input, token, rank));
}
export async function cosign(id: string, rank: unknown) {
  return result(() => cosignCertificate(id, rank));
}
export async function revoke(id: string) {
  return result(() => revokeCertificate(id));
}

export async function saveSignature(input: unknown, revision: string | null) {
  return result(() => updateSavedSignature(input, revision));
}

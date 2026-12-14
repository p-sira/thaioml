'use server';

import { auth } from '@clerk/nextjs/server';
import { backendConfigurationError, getBackendUrl } from '@/lib/backend-url';
import { conceptId } from '@/lib/terminology';

export interface SnomedCandidate {
  id: string;
  term: string;
  fsn: string;
}

export interface SnomedSuggestion {
  candidates: SnomedCandidate[];
  id?: string;
  term?: string;
}

const getHeaders = async () => {
  const authObj = await auth();
  const token = await authObj.getToken({ template: 'jwt-ask-library' });
  if (!token) throw new Error("Not authenticated");
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`
  };
};

export async function getSnomedSuggestion(query: string): Promise<SnomedSuggestion | { error: string }> {
  try {
    const headers = await getHeaders();
    const backendUrl = getBackendUrl();
    if (!backendUrl) return { error: backendConfigurationError };
    const res = await fetch(`${backendUrl}/snomed-suggest`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ query }),
    });

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`SNOMED suggestion request failed (${res.status}).`);
    }

    const data = await res.json();
    if (!Array.isArray(data?.candidates)) {
      throw new Error('SNOMED suggestion response is invalid.');
    }
    const candidates = new Map<string, SnomedCandidate>();
    for (const candidate of data.candidates) {
      const id = conceptId(candidate?.id);
      if (!id || typeof candidate?.term !== 'string' || !candidate.term.trim()
          || typeof candidate?.fsn !== 'string' || !candidate.fsn.trim()) {
        throw new Error('SNOMED suggestion contains an invalid candidate.');
      }
      candidates.set(id, { id, term: candidate.term, fsn: candidate.fsn });
    }
    const verified = [...candidates.values()];
    const selected = verified.length === 1 ? verified[0] : undefined;
    return selected ? { candidates: verified, id: selected.id, term: selected.term } : { candidates: verified };
  } catch (error) {
    console.error('SNOMED suggestion failed');
    throw error;
  }
}

export async function autoLinkContent(body: string, title?: string, snomedId?: string): Promise<{ body: string; links: unknown } | { error: string }> {
  try {
    const headers = await getHeaders();
    const backendUrl = getBackendUrl();
    if (!backendUrl) return { error: backendConfigurationError };
    const res = await fetch(`${backendUrl}/auto-link`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ body, title, snomed_id: snomedId }),
    });

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`Auto-link request failed (${res.status}).`);
    }

    return await res.json();
  } catch (error) {
    console.error('Auto-link failed');
    throw error;
  }
}

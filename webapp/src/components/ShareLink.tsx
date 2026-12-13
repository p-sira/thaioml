'use client';

import { useState } from 'react';
import { Check, Copy, Link as LinkIcon, Share2 } from 'lucide-react';

export default function ShareLink({ title, path, mode = 'article', citation }: { title: string; path: string; mode?: 'article' | 'section' | 'citation' | 'profile'; citation?: string }) {
  const [copied, setCopied] = useState(false);
  const [manualText, setManualText] = useState('');
  const label = mode === 'citation' ? 'Copy article citation' : mode === 'section' ? 'Copy section link' : mode === 'profile' ? 'Share profile' : 'Share article';
  const Icon = copied ? Check : mode === 'citation' ? Copy : mode === 'section' ? LinkIcon : Share2;

  async function share() {
    const url = new URL(path, window.location.origin).href;
    setCopied(false);
    setManualText('');
    if ((mode === 'article' || mode === 'profile') && navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    const value = mode === 'citation' ? `${citation ?? title}. Available from: ${url}` : url;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setManualText(value);
    }
  }

  return <>
    <button type="button" onClick={share} className={`article-ui not-prose inline-flex items-center gap-1 rounded cursor-pointer text-sm text-foreground-muted hover:text-accent focus-visible:outline-2 focus-visible:outline-accent ${mode === 'section' ? 'article-section-link' : ''}`} aria-label={label} title={label}>
      <Icon aria-hidden="true" size={14} />{mode === 'article' ? 'Share' : mode === 'profile' ? 'Share profile' : mode === 'citation' ? 'Copy citation' : null}
    </button>
    <span role="status" className={copied && mode !== 'section' ? 'article-ui not-prose text-sm text-foreground-muted' : 'sr-only'}>{copied ? mode === 'citation' ? 'Citation copied' : 'Link copied' : manualText ? 'Copy the text manually' : ''}</span>
    {manualText && <input aria-label={mode === 'citation' ? 'Article citation' : mode === 'profile' ? 'Profile link' : 'Article link'} readOnly value={manualText} onFocus={event => event.currentTarget.select()} className="article-ui not-prose w-full rounded border border-border bg-background px-2 py-1 text-sm text-foreground" />}
  </>;
}

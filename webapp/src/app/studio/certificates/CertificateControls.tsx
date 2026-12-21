'use client';

import Link from 'next/link';
import { needsReload, reloadMessage } from '@/lib/studio-version';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { signerTitles, type SignerRank } from '@/lib/certificate-policy';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/SelectField';
import { approve, cosign, revoke } from './actions';

type Props = { id: string; ranks: SignerRank[]; canRevoke?: boolean; first?: { input: unknown; token: string } };

export default function CertificateControls({ id, ranks, canRevoke, first }: Props) {
  const router = useRouter();
  const [rank, setRank] = useState(ranks[0]);
  const [pending, setPending] = useState(false);
  const [confirmRevocation, setConfirmRevocation] = useState(false);
  const [error, setError] = useState('');

  async function submit(revoking: boolean) {
    setError('');
    setPending(true);
    try {
      const response = revoking ? await revoke(id) : first
        ? await approve(id, first.input, first.token, rank)
        : await cosign(id, rank);
      if (response.error) setError(response.error);
      else if (first) router.push(`/studio/certificates/${id}`);
      else router.refresh();
    } catch (error) {
      setError(needsReload(error) ? reloadMessage : 'The submission could not be confirmed. Retry the same approval or revocation.');
    } finally {
      setPending(false);
    }
  }

  return <div className="space-y-3">
    {ranks.length > 0 && <form className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void submit(false); }}>
      <div className="grid gap-1">
        <label htmlFor="certificate-rank">Sign as</label>
        <SelectField id="certificate-rank" value={rank} onValueChange={value => setRank(value as SignerRank)}
          disabled={pending} options={ranks.map(value => [value, signerTitles[value]])} />
      </div>
      <Button type="submit" disabled={pending}>{first ? 'Approve certificate' : 'Cosign and issue'}</Button>
      <Link href="/studio/certificates/signature" target="_blank" rel="noopener noreferrer" prefetch={false}
        className="text-sm text-accent underline">Signature settings (opens in a new tab)</Link>
    </form>}
    {canRevoke && <form className="grid gap-2 justify-items-start" onSubmit={event => { event.preventDefault(); void submit(true); }}>
      <label className="flex items-center gap-2"><input type="checkbox" checked={confirmRevocation}
        onChange={event => setConfirmRevocation(event.target.checked)} disabled={pending} /> Confirm permanent revocation</label>
      <Button type="submit" variant="secondary" disabled={pending || !confirmRevocation}>Revoke certificate</Button>
    </form>}
    {pending && <p role="status">Saving to the editorial repository…</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

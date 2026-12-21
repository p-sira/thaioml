'use client';

import { SelectField } from '@/components/ui/SelectField';
import { needsReload, reloadMessage } from '@/lib/studio-version';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { certificateId, certificateTiers, certificateTypes } from '@/lib/certificate-policy';
import { editorialDivisions, editorialSectionDivisions } from '@/lib/editorial-taxonomy';
import { Button } from '@/components/ui/Button';
import { fieldStyles } from '@/components/ui/FormField';
import { preview, searchRecipients } from './actions';
import CertificateDetails from './CertificateDetails';
import CertificateControls from './CertificateControls';

export default function CertificateForm({ signingEnabled }: { signingEnabled: boolean }) {
  const router = useRouter();
  const [type, setType] = useState<keyof typeof certificateTypes>('editor_in_chief');
  const [search, setSearch] = useState<Awaited<ReturnType<typeof searchRecipients>>['data']>();
  const [review, setReview] = useState<{ result: NonNullable<Awaited<ReturnType<typeof preview>>['data']>; input: unknown }>();
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const scopes = type === 'division_editor' ? [...editorialDivisions.keys()] :
    type === 'section_editor' || type === 'author_section' ? [...editorialSectionDivisions.keys()] : [];

  return <div className="space-y-6">
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
      event.preventDefault();
      const target = String(new FormData(event.currentTarget).get('certificate') || '').trim();
      let id = target;
      if (!certificateId.test(id)) {
        const url = URL.parse(target, window.location.origin);
        id = url?.pathname.split('/').filter(Boolean).at(-1) || '';
      }
      if (certificateId.test(id)) router.push(`/studio/certificates/${id}`);
      else setError('Enter a certificate ID or link.');
    }}>
      <label className="grid flex-1 gap-1">Certificate link or ID
        <input className={fieldStyles} name="certificate" maxLength={512} required />
      </label>
      <Button type="submit" variant="secondary">Open</Button>
    </form>

    {signingEnabled ? <>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault();
        const query = String(new FormData(event.currentTarget).get('query') || '');
        setReview(undefined);
        setError('');
        startTransition(async () => {
          const result = await searchRecipients(query).catch(error => ({
            data: undefined, error: needsReload(error) ? reloadMessage : 'Could not load certificate details.',
          }));
          setSearch(result.data);
          setError(result.error || '');
        });
      }}>
        <label className="grid flex-1 gap-1">Find recipient
          <input className={fieldStyles} name="query" placeholder="Name or username" maxLength={100} required />
        </label>
        <Button type="submit" disabled={pending}>Search</Button>
      </form>
      {search?.more && <p>Refine your search to see additional accounts.</p>}
      {search && (search.recipients.length ? <form className="grid gap-3 justify-items-start" onSubmit={event => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const input = { recipientId: values.get('recipient'), request: { type, scope: values.get('scope'), tier: values.get('tier') } };
        setError('');
        setReview(undefined);
        startTransition(async () => {
          const response = await preview(input).catch(error => ({
            data: undefined, error: needsReload(error) ? reloadMessage : 'Could not load certificate details.',
          }));
          if (response.data) setReview({ result: response.data, input });
          setError(response.error || '');
        });
      }}>
        <div className="grid w-full gap-1">
          <label htmlFor="certificate-recipient">Recipient</label>
          <SelectField id="certificate-recipient" name="recipient" defaultValue={search.recipients[0].id}
            onValueChange={() => setReview(undefined)}
            options={search.recipients.map(({ id, name, username }) => [id, username ? `${name} (@${username})` : name])} />
        </div>
        <div className="grid w-full gap-1">
          <label htmlFor="certificate-type">Certificate</label>
          <SelectField id="certificate-type" value={type}
            onValueChange={value => { setType(value as typeof type); setReview(undefined); }}
            options={Object.entries(certificateTypes)} />
        </div>
        {scopes.length > 0 && <div className="grid w-full gap-1">
          <label htmlFor="certificate-scope">Scope</label>
          <SelectField key={type} id="certificate-scope" name="scope" defaultValue={scopes[0]}
            onValueChange={() => setReview(undefined)} options={scopes.map(scope => [scope, scope])} />
        </div>}
        {type.startsWith('author_') && <div className="grid w-full gap-1">
          <label htmlFor="certificate-tier">Tier</label>
          <SelectField id="certificate-tier" name="tier" defaultValue={Object.keys(certificateTiers)[0]}
            onValueChange={() => setReview(undefined)}
            options={Object.entries(certificateTiers).map(([value, tier]) => [value, tier.label])} />
        </div>}
        <Button type="submit" disabled={pending}>Preview certificate</Button>
      </form> : <p>No matching recipients.</p>)}
      {review && <section className="space-y-4 rounded-lg border border-border p-5">
        <h2 className="font-semibold">Certificate preview</h2>
        <CertificateDetails award={review.result.award} evidence={review.result.evidence} />
        {!('tier' in review.result.award.request) &&
          <p>Issue a Certificate of Appreciation at your discretion for substantial editorial service.</p>}
        {!review.result.eligible ? <p>The recipient does not meet the requirements for this certificate.</p> :
          !review.result.ranks.length ? <p>Your current role and scope cannot approve this certificate first.</p> :
          <CertificateControls key={review.result.id} id={review.result.id} ranks={review.result.ranks}
            first={{ input: review.input, token: review.result.token }} />}
      </section>}
    </> : <p>Certificate signing is unavailable. You can still open an existing certificate.</p>}
    {pending && <p role="status">Loading…</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

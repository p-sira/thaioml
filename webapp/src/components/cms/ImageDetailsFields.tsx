'use client';

import { SelectField } from '@/components/ui/SelectField';
import { useId } from 'react';
import { imageDisplaySizes, imageDisplaySizeLabels, isImageDisplaySize, type ImageDisplaySize } from '@/lib/article-media';
import { imageLicenses, otherImageLicense, type ImageAttribution } from '@/lib/image-attribution';

const licenseOptions = [
  ['', 'Select license'],
  ...[...imageLicenses, otherImageLicense].map(license => [license, license] as const),
] as const;
const sizeOptions = imageDisplaySizes.map(value => [value, imageDisplaySizeLabels[value]] as const);

export const imageDetailsInputClass = 'w-full rounded border border-border bg-background p-2 text-sm';

export default function ImageDetailsFields({ attribution, onFieldChange, size, onSizeChange, title, legacyAttribution, required = true }: {
  attribution: ImageAttribution;
  onFieldChange: (field: keyof ImageAttribution, value: string) => void;
  size: ImageDisplaySize;
  onSizeChange: (size: ImageDisplaySize) => void;
  title: string;
  legacyAttribution?: string;
  required?: boolean;
}) {
  const licenseId = useId();
  const sizeId = useId();
  const customLicense = attribution.license === otherImageLicense || attribution.license.startsWith(`${otherImageLicense}: `);
  return <>
    {legacyAttribution && <div className="rounded border border-border p-2">
      <p className="font-medium">Previous attribution</p>
      <p className="break-words">{legacyAttribution}</p>
      <p className="text-foreground-muted">To revise the attribution, complete the fields below and preserve the original credits and modification details. Existing attribution with a recognized license is kept if these fields are unchanged.</p>
    </div>}
    <label className="block">Caption (required)<textarea className={imageDetailsInputClass} value={attribution.caption} onChange={event => onFieldChange('caption', event.target.value)} maxLength={2000} required={required} /></label>
    <label className="block">Creator (required)<input className={imageDetailsInputClass} value={attribution.creator} onChange={event => onFieldChange('creator', event.target.value)} maxLength={500} required={required} /></label>
    <label className="block">Source (required)<input className={imageDetailsInputClass} value={attribution.source} onChange={event => onFieldChange('source', event.target.value)} placeholder="Source URL or original work" maxLength={1000} required={required} /></label>
    <div>
      <label htmlFor={licenseId} className="block">License (required)</label>
      <SelectField id={licenseId} value={customLicense ? otherImageLicense : attribution.license}
        onValueChange={value => onFieldChange('license', value)} required={required}
        options={licenseOptions} />
    </div>
    {customLicense && <label className="block">Permission or license terms (required)<textarea className={imageDetailsInputClass} value={attribution.license.slice(otherImageLicense.length + 2)} onChange={event => onFieldChange('license', `${otherImageLicense}: ${event.target.value}`)} maxLength={500} required={required} /></label>}
    <label className="block">Modification and attribution notes (if applicable)<textarea className={imageDetailsInputClass} value={attribution.notes} onChange={event => onFieldChange('notes', event.target.value)} maxLength={1000} /></label>
    {title && title !== legacyAttribution && <p className="text-foreground-muted break-words">{title}</p>}
    <div>
      <label htmlFor={sizeId} className="block">Display size</label>
      <SelectField id={sizeId} value={size} options={sizeOptions}
        onValueChange={value => { if (isImageDisplaySize(value)) onSizeChange(value); }} />
    </div>
  </>;
}

import { SelectField } from '@/components/ui/SelectField';
import { useId, useState } from 'react';
import type { ReviewRequest } from '@/lib/editorial-review';

interface ReviewOption {
  label: string;
  kind: ReviewRequest['kind'];
  reviewer: string;
}

interface ReviewConfirmationProps {
  recording: boolean;
  options: ReviewOption[];
  disabled: boolean;
  guidance?: string;
  currentUserId: string;
  onConfirm: (request: ReviewRequest) => void;
}

export default function ReviewConfirmation({
  recording, options, disabled, guidance, currentUserId, onConfirm,
}: ReviewConfirmationProps) {
  const id = useId();
  const [selection, setSelection] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const optionValue = (option: ReviewOption) => recording ? option.reviewer : option.kind;
  const selected = options.find(option => optionValue(option) === selection)
    ?? (options.length === 1 ? options[0] : undefined);

  return (
    <details className="w-full space-y-2 rounded-md border border-border p-3">
      <summary className="cursor-pointer text-sm font-semibold">
        {recording ? 'Record completed review' : 'Confirm your review'}
      </summary>
      {(recording || options.length > 1) && (
        <div className="space-y-1 text-sm">
          <label htmlFor={id} className="block font-medium">{recording ? 'Qualified reviewer' : 'Review type'}</label>
          <SelectField id={id} value={selected ? optionValue(selected) : ''}
            onValueChange={value => {
              setSelection(value);
              setConfirmed(false);
            }}
            options={[
              ['', recording ? 'Select assigned reviewer' : 'Select review type'],
              ...options.map((option): readonly [string, string] => [optionValue(option), option.label]),
            ]} />
        </div>
      )}
      {selected && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={event => setConfirmed(event.target.checked)}
            disabled={disabled}
          />
          {selected.reviewer === currentUserId
            ? 'I confirm that I have reviewed this exact saved revision.'
            : `I received verbal or written confirmation from ${selected.label} that they reviewed this exact saved revision.`}
        </label>
      )}
      {guidance && <p className="text-xs text-foreground-muted">{guidance}</p>}
      <button
        type="button"
        disabled={disabled || !confirmed || !selected}
        onClick={() => selected && confirmed && onConfirm({
          kind: selected.kind, reviewer: selected.reviewer, confirmed: true,
        })}
        className="w-full rounded-md bg-foreground px-3 py-2 text-sm font-semibold text-background disabled:opacity-50"
      >
        {recording ? 'Record review' : 'Confirm review'}
      </button>
    </details>
  );
}

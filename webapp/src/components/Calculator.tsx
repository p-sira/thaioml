'use client';

import { useState } from 'react';
import { calculate, type CalculatorDefinition } from '@/lib/calculator';

export default function Calculator({ config }: { config: CalculatorDefinition }) {
  const [answer, setAnswer] = useState('');
  const control = 'mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 font-normal';
  return <form className="not-prose my-6 space-y-4 rounded-xl border border-border bg-surface p-5 ph-no-capture"
    autoComplete="off" onChange={() => setAnswer('')} onReset={() => setAnswer('')}
    onSubmit={event => {
      event.preventDefault();
      const controls = event.currentTarget.elements;
      try {
        const values = config.inputs.map((field, index) => {
          const { value } = controls[index] as HTMLInputElement | HTMLSelectElement;
          return [field.id, 'type' in field ? value : Number(value)];
        });
        const result = calculate(config, Object.fromEntries(values));
        setAnswer([`${config.result}:`, result, config.unit].filter(Boolean).join(' '));
      } catch (error) {
        setAnswer((error as Error).message);
      }
    }}>
    <div className="grid gap-4 sm:grid-cols-2">
      {config.inputs.map(field => <label key={field.id} className="text-sm font-medium">
        {field.label}
        {'type' in field ? <input type="date" required className={control} /> : 'options' in field
          ? <select required defaultValue="" className={control}>
            <option value="" disabled>Choose an option</option>
            {field.options.map(option => <option key={option.label} value={option.value}>{option.label}</option>)}
          </select>
          : <> ({field.unit})<input required type="number" step={field.integer ? 1 : 'any'} min={field.min} max={field.max}
            placeholder={`${field.min} to ${field.max}`} className={control} /></>}
      </label>)}
    </div>
    <div className="flex gap-4 print:hidden">
      <button className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">Calculate</button>
      <button type="reset" className="text-sm underline underline-offset-4">Reset</button>
    </div>
    <output className="block break-words text-lg font-semibold empty:hidden">{answer}</output>
    <details className="text-sm">
      <summary className="cursor-pointer">Formula and worked examples</summary>
      <code className="mt-3 block break-words">{config.formula}</code>
      {config.inputs.map(field => <div key={field.id}>{field.id} = {field.label} {'options' in field
        ? field.options.map(option => `${option.label} (${option.value})`).join(', ') : 'type' in field ? ' (date)' : field.unit}</div>)}
      {config.examples.map(({ values, expected }, index) => <p key={index} className="mt-2">
        {Object.entries(values).map(([id, value]) => `${id} = ${value}`).join(', ')} → {expected} {config.unit}
      </p>)}
    </details>
  </form>;
}

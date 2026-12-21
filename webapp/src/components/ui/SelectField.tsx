'use client';

import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { useRef, useState, type ComponentProps } from 'react';
import { classNames } from '@/lib/classNames';

type Option = readonly [value: string, label: string];
type OptionGroup = { label: string; options: readonly Option[] };
type TriggerProps = Pick<ComponentProps<typeof Select.Trigger>,
  'id' | 'ref' | 'aria-label' | 'aria-describedby' | 'className'> & {
  'data-dialog-focus'?: boolean;
  'data-status'?: string;
};

interface SelectFieldProps extends TriggerProps {
  options: readonly (Option | OptionGroup)[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  compact?: boolean;
  restoreFocusAfterSelection?: () => void;
}

function isGroup(option: Option | OptionGroup): option is OptionGroup {
  return 'options' in option;
}

function SelectOption({ option: [value, label] }: { option: Option }) {
  return (
    <Select.Item value={value} textValue={label}
      className="relative cursor-pointer rounded px-2 py-1.5 pr-8 wrap-anywhere outline-none data-highlighted:bg-surface data-highlighted:text-foreground-strong">
      <Select.ItemText>{label}</Select.ItemText>
      <Select.ItemIndicator className="absolute inset-y-0 right-2 flex items-center text-accent">
        <Check className="size-4" aria-hidden="true" />
      </Select.ItemIndicator>
    </Select.Item>
  );
}

export function SelectField({
  options, value, defaultValue = '', onValueChange, name, disabled, required,
  placeholder, compact, className, restoreFocusAfterSelection, ...triggerProps
}: SelectFieldProps) {
  const [selection, setSelection] = useState(defaultValue);
  const selectionMade = useRef(false);
  const choices = options.flatMap(option => isGroup(option) ? option.options : [option]);
  const current = value ?? (choices.some(([key]) => key === selection) ? selection : defaultValue);
  const selected = choices.find(([key]) => key === current)?.[1];

  return (
    <Select.Root value={current} name={name} disabled={disabled} required={required}
      onOpenChange={open => { if (open) selectionMade.current = false; }}
      onValueChange={next => {
        selectionMade.current = true;
        if (value === undefined) setSelection(next);
        onValueChange?.(next);
      }}>
      <Select.Trigger {...triggerProps} className={classNames(
        'inline-flex min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-background text-left font-normal text-foreground shadow-sm outline-none hover:border-accent focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent data-[state=open]:border-accent disabled:cursor-not-allowed disabled:bg-surface disabled:text-foreground-muted',
        compact ? 'max-w-64 px-2 py-1' : 'w-full px-3 py-2 sm:text-sm',
        className,
      )}>
        <span className={classNames('truncate', !current && 'text-foreground-muted')}>{selected ?? placeholder}</span>
        <Select.Icon asChild><ChevronDown className="size-4 shrink-0 opacity-70" aria-hidden="true" /></Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content position="popper" align="start" sideOffset={4} collisionPadding={8}
          onCloseAutoFocus={event => {
            if (selectionMade.current && restoreFocusAfterSelection) {
              event.preventDefault();
              restoreFocusAfterSelection();
            }
          }}
          className="z-[70] max-h-(--radix-select-content-available-height) min-w-[min(max(12rem,var(--radix-select-trigger-width)),var(--radix-select-content-available-width))] max-w-[min(32rem,var(--radix-select-content-available-width))] overflow-hidden rounded-md border border-border bg-background text-sm font-normal text-foreground shadow-lg">
          <Select.Viewport className="p-1">
            {options.map(option => isGroup(option) ? (
              <Select.Group key={option.label}>
                <Select.Label className="px-2 pb-1 pt-2 text-xs font-medium text-foreground-muted">{option.label}</Select.Label>
                {option.options.map(item => <SelectOption key={item[0]} option={item} />)}
              </Select.Group>
            ) : <SelectOption key={option[0]} option={option} />)}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

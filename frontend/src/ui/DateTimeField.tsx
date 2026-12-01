import { useLayoutEffect, useRef } from 'react';

import { Field } from './Field.js';

// Keep a partial edit distinct from an intentionally blank optional field.
const incompleteDateTime = 'NaN';

function localDateTime(date: Date) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const [month, day, hour, minute, second] = [
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
  ].map((part) => String(part).padStart(2, '0'));
  return `${year}-${month}-${day}T${hour}:${minute}${second === '00' ? '' : `:${second}`}`;
}

interface DateTimeFieldProps {
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
  readonly optional?: boolean;
  readonly error?: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: () => void;
}

/** Displays a Unix timestamp in device time and emits Unix seconds for valid selections. */
export function DateTimeField({
  label,
  value,
  hint = 'Local time.',
  optional,
  error,
  onChange,
  onBlur,
}: DateTimeFieldProps) {
  const storedDate = new Date(/^\d+$/.test(value.trim()) ? Number(value) * 1_000 : NaN);
  const localValue = Number.isFinite(storedDate.getTime())
    ? localDateTime(storedDate)
    : value.includes('T')
      ? value
      : '';
  const inputRef = useRef<HTMLInputElement>(null);
  const emitted = useRef<string | undefined>(undefined);

  useLayoutEffect(() => {
    const input = inputRef.current;
    // The browser owns its partially edited segments, which are absent from input.value.
    if (
      input &&
      emitted.current !== value &&
      (input.value !== localValue || input.validity.badInput)
    ) {
      input.value = localValue;
    }
    emitted.current = undefined;
  }, [localValue, value]);

  return (
    <Field label={label} hint={hint} error={error}>
      {(ids) => (
        <input
          ref={inputRef}
          className="app-input"
          type="datetime-local"
          step="any"
          aria-required={!optional || undefined}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={[ids.hint, ids.error].filter(Boolean).join(' ') || undefined}
          onInput={(event) => {
            const input = event.currentTarget;
            function emit(next: string) {
              emitted.current = next;
              onChange(next);
            }
            if (input.validity.badInput) {
              emit(incompleteDateTime);
              return;
            }
            if (!input.value) {
              emit('');
              return;
            }
            // Keep the stored instant when the browser emits the same wall time during a DST overlap.
            if (input.value === localValue) return;
            const isoValue = input.value.replace(
              /^\d{5,}(?=-)/,
              (year) => `+${year.padStart(6, '0')}`,
            );
            const date = new Date(isoValue);
            // Preserve invalid input for correction, including times skipped by a DST transition.
            emit(
              Number.isFinite(date.getTime()) && localDateTime(date) === input.value
                ? String(date.getTime() / 1_000)
                : input.value,
            );
          }}
          onBlur={onBlur}
        />
      )}
    </Field>
  );
}

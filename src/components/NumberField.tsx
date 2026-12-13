import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface Props {
  label: string;
  unit?: string;
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  /** Strict lower bound (value must be > this). */
  gt?: number;
  step?: number;
  className?: string;
  inputClassName?: string;
  labelClassName?: string;
  hint?: string;
}

/**
 * Numeric input with inline validation. The text the user types is kept locally, and the
 * value is committed only when it parses and is in range; otherwise an error is shown
 * next to the field.
 */
export function NumberField({
  label,
  unit,
  value,
  onCommit,
  min,
  max,
  gt,
  step = 0.1,
  className,
  inputClassName,
  labelClassName,
  hint,
}: Props) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const [error, setError] = useState<string | null>(null);
  // Adopt external value changes (e.g. a different material selected) during render.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (Number(text.replace(',', '.')) !== value) {
      setText(String(value));
      setError(null);
    }
  }

  const validate = (s: string): string | null => {
    if (s.trim() === '') return 'Required.';
    const n = Number(s.replace(',', '.'));
    if (!Number.isFinite(n)) return 'Enter a number.';
    if (gt !== undefined && !(n > gt)) return `Must be > ${gt}.`;
    if (min !== undefined && n < min) return `Must be ≥ ${min}.`;
    if (max !== undefined && n > max) return `Must be ≤ ${max}.`;
    return null;
  };

  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <Label htmlFor={id} className={cn('text-xs text-muted-foreground', labelClassName)}>
        {label}
        {unit ? <span className="ml-1 font-normal">({unit})</span> : null}
      </Label>
      <Input
        id={id}
        inputMode="decimal"
        value={text}
        step={step}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        className={cn('h-8 font-mono text-sm tabular-nums', inputClassName)}
        onChange={(e) => {
          const s = e.target.value;
          setText(s);
          const err = validate(s);
          setError(err);
          if (!err) onCommit(Number(s.replace(',', '.')));
        }}
        onBlur={() => {
          if (error) return;
          setText(String(value));
        }}
      />
      {error ? (
        <span id={`${id}-err`} role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

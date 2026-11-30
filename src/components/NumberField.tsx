import { useState } from 'react';

interface Props {
  value: number;
  digits: number;
  step: number;
  min?: number;
  max?: number;
  label: string;
  onChange: (value: number) => void;
}

const format = (value: number, digits: number) => String(Number(value.toFixed(digits)));

/** Keeps what is typed while focused, so partial entries such as "0." aren't replaced mid-edit */
export function NumberField({ value, digits, step, min, max, label, onChange }: Props) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="number"
      aria-label={label}
      title={label}
      step={step}
      min={min}
      max={max}
      value={text ?? format(value, digits)}
      onFocus={() => setText(format(value, digits))}
      onBlur={() => setText(null)}
      onChange={(event) => {
        setText(event.target.value);
        const parsed = Number.parseFloat(event.target.value);
        if (Number.isFinite(parsed)) onChange(parsed);
      }}
    />
  );
}

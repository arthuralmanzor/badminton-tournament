import { useId } from 'preact/hooks';

interface ChoiceProps<T extends string | number> {
  legend: string;
  options: { value: T; label: string }[];
  /** Null while nothing is chosen. */
  value: T | null;
  disabled?: boolean;
  onPick: (value: T) => void;
}

export function Choice<T extends string | number>({ legend, options, value, disabled, onPick }: ChoiceProps<T>) {
  const name = useId();
  return (
    <fieldset class="choice" disabled={disabled}>
      <legend>{legend}</legend>
      <div>
        {options.map((option) => (
          <label key={option.value}>
            <input type="radio" name={name} checked={option.value === value} onChange={() => onPick(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

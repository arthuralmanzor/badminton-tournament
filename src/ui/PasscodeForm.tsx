import { useEffect, useRef, useState } from 'preact/hooks';
import { isPasscode } from '../core/codes';
import { Modal } from './dialog';
import { selectAll } from './selectAll';

interface Props {
  title: string;
  text: string;
  label: string;
  /** What the field starts with. */
  first?: string;
  confirm: string;
  cancel?: string;
  /** Returns what's wrong, or null once the dialog can close. */
  onSubmit: (pass: string) => string | null | Promise<string | null>;
  onCancel: () => void;
}

export function PasscodeForm({ title, text, label, first = '', confirm, cancel = 'Cancel', onSubmit, onCancel }: Props) {
  const [pass, setPass] = useState(first);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // Opening the dialog focuses the field, but Safari doesn't keep a selection made during that.
  useEffect(() => field.current?.select(), []);
  return (
    <Modal label={title} upright onCancel={onCancel}>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!isPasscode(pass)) return setError('A passcode has 4 to 8 digits.');
          setBusy(true);
          setError(await onSubmit(pass));
          setBusy(false);
        }}
      >
        <h2>{title}</h2>
        <p>{text}</p>
        <label class="join-field">
          <span>{label}</span>
          <input
            ref={field}
            class="passcode"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={pass}
            {...selectAll}
            aria-invalid={error !== null}
            onInput={(event) => {
              setPass(event.currentTarget.value.trim());
              setError(null);
            }}
          />
        </label>
        {error && <p class="field-error" role="alert">{error}</p>}
        <div class="modal-actions short">
          <button type="button" class="button" onClick={onCancel}>{cancel}</button>
          <button type="submit" class="button primary" disabled={busy || pass === ''}>{confirm}</button>
        </div>
      </form>
    </Modal>
  );
}

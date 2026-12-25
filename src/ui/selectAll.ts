import type { TargetedEvent } from 'preact';

type On<E extends Event> = TargetedEvent<HTMLInputElement, E>;

let entered: HTMLInputElement | null = null;

/** For a field whose value is selected on the way in, so typing replaces it. A second click places the cursor. */
export const selectAll = {
  onFocus: ({ currentTarget }: On<FocusEvent>) => currentTarget.select(),
  onPointerDown: ({ currentTarget }: On<PointerEvent>) => {
    entered = document.activeElement === currentTarget ? null : currentTarget;
  },
  // Safari would put the cursor into the selected text when the button comes up.
  onMouseUp: (event: On<MouseEvent>) => {
    if (entered === event.currentTarget) event.preventDefault();
  },
  onClick: ({ currentTarget }: On<MouseEvent>) => {
    if (entered === currentTarget && currentTarget.selectionStart === currentTarget.selectionEnd) currentTarget.select();
    entered = null;
  },
};

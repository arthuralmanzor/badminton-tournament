import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from './Icon';

interface ModalProps {
  label: string;
  /** A sheet comes up from the bottom and closes with a tap outside it. */
  sheet?: boolean;
  /** Stays the way the phone is held, for dialogs that open the keyboard on a turned court. */
  upright?: boolean;
  onCancel: () => void;
  children: ComponentChildren;
}

export function Modal({ label, sheet, upright, onCancel, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      class={`modal${sheet ? ' sheet' : ''}${upright ? ' upright' : ''}`}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onClick={(event) => sheet && event.target === event.currentTarget && onCancel()}
    >
      <div class="modal-body">{children}</div>
    </dialog>
  );
}

interface Opened {
  key: number;
  content: ComponentChildren;
}

let show: (opened: Opened | null) => void;
let count = 0;

/** Shows a dialog from outside the screens, and waits for its answer. */
export function openDialog<T>(render: (done: (answer: T) => void) => ComponentChildren): Promise<T> {
  return new Promise((resolve) => {
    const done = (answer: T) => {
      show(null);
      resolve(answer);
    };
    show({ key: count++, content: render(done) });
  });
}

export function DialogHost() {
  const [opened, setOpened] = useState<Opened | null>(null);
  show = setOpened;
  // The key gives every dialog an element of its own, even when one follows straight after another.
  return opened && <div key={opened.key}>{opened.content}</div>;
}

interface Question {
  title: string;
  body: string;
  /** Left out when there is nothing to confirm, only something to read. */
  confirm?: string;
  danger?: boolean;
}

export const ask = (question: Question) =>
  openDialog<boolean>((done) => (
    <Modal label={question.title} onCancel={() => done(false)}>
      <h2>{question.title}</h2>
      <p>{question.body}</p>
      <div class="modal-actions">
        <button type="button" class="button" onClick={() => done(false)}>
          {question.confirm ? 'Cancel' : 'OK'}
        </button>
        {question.confirm && (
          <button type="button" class={question.danger ? 'button danger' : 'button primary'} onClick={() => done(true)}>
            {question.confirm}
          </button>
        )}
      </div>
    </Modal>
  ));

export const tell = (title: string, body: string) => ask({ title, body });

export interface Action {
  label: string;
  icon: IconName;
  danger?: boolean;
  disabled?: boolean;
  run: () => void;
}

export const openMenu = (label: string, actions: Action[], titled = false) =>
  openDialog<void>((done) => (
    <Modal label={label} sheet onCancel={done}>
      {titled && <h2>{label}</h2>}
      <ul class="menu">
        {actions.map((action) => (
          <li key={action.label}>
            <button
              type="button"
              class={action.danger ? 'danger' : undefined}
              disabled={action.disabled}
              onClick={() => {
                done();
                // Straight from the tap, because sharing and picking a file only work from one.
                action.run();
              }}
            >
              <Icon name={action.icon} />
              {action.label}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" class="button wide" onClick={() => done()}>Close</button>
    </Modal>
  ));

export const MenuButton = ({ label, actions }: { label: string; actions: Action[] }) => (
  <button type="button" class="icon-button" aria-label={label} aria-haspopup="dialog" onClick={() => openMenu(label, actions)}>
    <Icon name="more" />
  </button>
);

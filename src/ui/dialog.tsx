import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

export function Modal({ label, onCancel, children }: { label: string; onCancel: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      class="modal"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      {children}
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

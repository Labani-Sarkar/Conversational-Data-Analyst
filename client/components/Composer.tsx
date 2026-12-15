'use client';

import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { SendIcon, StopIcon } from './icons';
import s from './shell.module.css';

const MAX_LENGTH = 1000;

export interface ComposerHandle {
  focus(): void;
}

interface Props {
  pending: boolean;
  onSubmit(question: string): void;
  onStop(): void;
}

export const Composer = forwardRef<ComposerHandle, Props>(function Composer({ pending, onSubmit, onStop }, ref) {
  const [value, setValue] = useState('');
  const textarea = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => textarea.current?.focus() }), []);

  // Grow with content up to the CSS max-height.
  useLayoutEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const question = value.trim();
    if (!question || pending) return;
    onSubmit(question);
    setValue('');
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  }

  const remaining = MAX_LENGTH - value.length;
  return (
    <div className={s.composerDock}>
      <form className={s.composerForm} onSubmit={submit}>
        <div className={s.composer}>
          <label htmlFor="question" className="sr-only">Ask a question about the banking data</label>
          <textarea
            id="question"
            ref={textarea}
            rows={1}
            value={value}
            maxLength={MAX_LENGTH}
            placeholder="Ask about applications, approval rates or transactions…"
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            autoFocus
          />
          {pending ? (
            <button type="button" className={`${s.sendButton} ${s.stopButton}`} onClick={onStop} aria-label="Stop generating">
              <StopIcon size={16} />
            </button>
          ) : (
            <button type="submit" className={s.sendButton} disabled={!value.trim()} aria-label="Send question">
              <SendIcon size={18} />
            </button>
          )}
        </div>
        <div className={s.composerMeta}>
          <span className={s.composerHint}>Answers are computed live from a read-only database. Enter to send · Shift + Enter for a new line.</span>
          {remaining < 200 && <span className={s.counterWarn} aria-live="polite">{remaining} characters left</span>}
        </div>
      </form>
    </div>
  );
});

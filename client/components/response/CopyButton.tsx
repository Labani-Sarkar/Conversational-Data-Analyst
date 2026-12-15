'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckIcon } from '../icons';
import c from '../cards.module.css';

interface Props {
  getText(): string;
  label: string;
  icon: ReactNode;
  className?: string;
  ariaLabel?: string;
}

/** Copies text to the clipboard with transient success/failure feedback. */
export function CopyButton({ getText, label, icon, className, ariaLabel }: Props) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(getText());
      setState('done');
    } catch {
      setState('failed');
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 1800);
  }

  const text = state === 'done' ? 'Copied' : state === 'failed' ? 'Copy failed' : label;
  return (
    <button
      type="button"
      className={`${className ?? c.action} ${state === 'done' ? c.actionDone : ''}`}
      onClick={copy}
      aria-label={ariaLabel ?? label}
    >
      {state === 'done' ? <CheckIcon size={15} /> : icon}
      <span className={c.actionLabel} aria-live="polite">{text}</span>
    </button>
  );
}

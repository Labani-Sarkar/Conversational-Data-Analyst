'use client';

import { useState, type FormEvent } from 'react';
import type { ChatResponse } from '@cda/shared';
import { askQuestion } from '@/lib/api';
import { ResultChart } from './ResultChart';

type Message =
  | { role: 'user'; text: string }
  | { role: 'assistant'; response: ChatResponse }
  | { role: 'error'; text: string };

export function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const question = input.trim();
    if (!question || pending) return;
    setInput('');
    setPending(true);
    setMessages((m) => [...m, { role: 'user', text: question }]);
    try {
      const response = await askQuestion({ question });
      setMessages((m) => [...m, { role: 'assistant', response }]);
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Something went wrong';
      setMessages((m) => [...m, { role: 'error', text }]);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="chat">
      <ol className="messages" aria-live="polite">
        {messages.map((msg, i) => (
          <li key={i} className={`msg msg-${msg.role}`}>
            {msg.role === 'assistant' ? (
              <>
                <p>{msg.response.answer}</p>
                {msg.response.chart && msg.response.table && (
                  <ResultChart spec={msg.response.chart} table={msg.response.table} />
                )}
                {msg.response.sql && (
                  <details>
                    <summary>SQL</summary>
                    <pre>{msg.response.sql}</pre>
                  </details>
                )}
              </>
            ) : (
              <p>{msg.text}</p>
            )}
          </li>
        ))}
        {pending && <li className="msg msg-assistant">Thinking…</li>}
      </ol>
      <form onSubmit={onSubmit} className="composer">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="e.g. What was total spending by category last quarter?"
          maxLength={1000}
          aria-label="Ask a question"
        />
        <button type="submit" disabled={pending || !input.trim()}>
          Ask
        </button>
      </form>
    </section>
  );
}

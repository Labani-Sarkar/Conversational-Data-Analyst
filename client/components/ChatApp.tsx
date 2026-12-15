'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError, queryAnalytics } from '@/lib/api';
import { loadConversations, newId, saveConversations, titleFrom, type Conversation, type Turn as TurnModel } from '@/lib/conversations';
import { Composer, type ComposerHandle } from './Composer';
import { EmptyState } from './EmptyState';
import { MenuIcon, PlusIcon } from './icons';
import { Turn } from './response/Turn';
import { Sidebar } from './Sidebar';
import c from './cards.module.css';
import s from './shell.module.css';

const now = () => new Date().toISOString();

export function ChatApp() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingTurnId, setPendingTurnId] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const composer = useRef<ComposerHandle>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // History is client-only; load after mount so server and client render the same first frame.
  useEffect(() => {
    setConversations(loadConversations());
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (hydrated) saveConversations(conversations);
  }, [conversations, hydrated]);
  useEffect(() => () => controller.current?.abort(), []);

  const active = conversations.find((c) => c.id === activeId) ?? null;

  const updateTurn = useCallback((conversationId: string, turnId: string, next: TurnModel) => {
    setConversations((all) =>
      all.map((conv) =>
        conv.id === conversationId ? { ...conv, updatedAt: now(), turns: conv.turns.map((t) => (t.id === turnId ? next : t)) } : conv,
      ),
    );
  }, []);

  const scrollToTurn = (turnId: string) =>
    requestAnimationFrame(() => document.getElementById(`turn-${turnId}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));

  const run = useCallback(
    async (conversationId: string, turnId: string, question: string) => {
      controller.current?.abort();
      const ctrl = new AbortController();
      controller.current = ctrl;
      setPendingTurnId(turnId);
      const base = { id: turnId, question, askedAt: now() };
      try {
        const response = await queryAnalytics(question, { signal: ctrl.signal });
        updateTurn(conversationId, turnId, { ...base, state: 'done', response });
      } catch (err) {
        const aborted = err instanceof DOMException && err.name === 'AbortError';
        const error = aborted
          ? { code: 'ABORTED', message: 'You stopped this request.' }
          : err instanceof ApiClientError
            ? { code: err.code, message: err.message }
            : { code: 'UNKNOWN', message: 'An unexpected error occurred. Please try again.' };
        updateTurn(conversationId, turnId, { ...base, state: 'error', error });
      } finally {
        if (controller.current === ctrl) {
          controller.current = null;
          setPendingTurnId(null);
          scrollToTurn(turnId);
        }
      }
    },
    [updateTurn],
  );

  const ask = useCallback(
    (question: string) => {
      if (pendingTurnId) return;
      const turn: TurnModel = { id: newId(), question, askedAt: now(), state: 'pending' };
      let conversationId = activeId;
      if (conversationId && conversations.some((c) => c.id === conversationId)) {
        setConversations((all) => {
          const conv = all.find((c) => c.id === conversationId)!;
          return [{ ...conv, updatedAt: now(), turns: [...conv.turns, turn] }, ...all.filter((c) => c.id !== conversationId)];
        });
      } else {
        conversationId = newId();
        const conv: Conversation = { id: conversationId, title: titleFrom(question), updatedAt: now(), turns: [turn] };
        setConversations((all) => [conv, ...all]);
        setActiveId(conversationId);
      }
      scrollToTurn(turn.id);
      void run(conversationId, turn.id, question);
    },
    [activeId, conversations, pendingTurnId, run],
  );

  const retry = useCallback(
    (turnId: string) => {
      if (!active || pendingTurnId) return;
      const turn = active.turns.find((t) => t.id === turnId);
      if (!turn) return;
      updateTurn(active.id, turnId, { id: turnId, question: turn.question, askedAt: now(), state: 'pending' });
      void run(active.id, turnId, turn.question);
    },
    [active, pendingTurnId, run, updateTurn],
  );

  function newChat() {
    controller.current?.abort();
    setActiveId(null);
    scroller.current?.scrollTo({ top: 0 });
    setSidebarOpen(false);
    composer.current?.focus();
  }

  function select(id: string) {
    setActiveId(id);
    setSidebarOpen(false);
    requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight }));
  }

  function remove(id: string) {
    if (id === activeId) newChat();
    setConversations((all) => all.filter((c) => c.id !== id));
  }

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSidebarOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  const busy = pendingTurnId !== null;
  return (
    <div className={s.app}>
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        open={sidebarOpen}
        onNewChat={newChat}
        onSelect={select}
        onDelete={remove}
        onClose={() => setSidebarOpen(false)}
      />
      {sidebarOpen && <button type="button" className={s.scrim} aria-label="Close sidebar" onClick={() => setSidebarOpen(false)} />}

      <main className={s.main}>
        <header className={s.topbar}>
          <button type="button" className={`${s.iconButton} ${s.mobileOnly}`} onClick={() => setSidebarOpen(true)} aria-label="Open sidebar">
            <MenuIcon />
          </button>
          <h2 className={s.topbarTitle}>{active?.title ?? 'New chat'}</h2>
          <span className={s.statusPill}>
            <span className={s.liveDot} aria-hidden="true" /> FY 2025-26 data
          </span>
          <button type="button" className={`${s.iconButton} ${s.mobileOnly}`} onClick={newChat} aria-label="New chat">
            <PlusIcon />
          </button>
        </header>

        <div className={s.scroll} ref={scroller}>
          <div className={s.column}>
            {active && active.turns.length > 0 ? (
              <div className={c.thread} aria-live="polite" aria-busy={busy}>
                {active.turns.map((t) => (
                  <Turn key={t.id} turn={t} busy={busy} onAsk={ask} onRetry={retry} />
                ))}
              </div>
            ) : (
              <EmptyState onAsk={ask} />
            )}
          </div>
        </div>

        <Composer ref={composer} pending={busy} onSubmit={ask} onStop={() => controller.current?.abort()} />
      </main>
    </div>
  );
}

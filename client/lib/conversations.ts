import { AnalyticsResponseSchema, type AnalyticsResponse } from '@cda/shared';

export type Turn =
  | { id: string; question: string; askedAt: string; state: 'pending' }
  | { id: string; question: string; askedAt: string; state: 'done'; response: AnalyticsResponse }
  | { id: string; question: string; askedAt: string; state: 'error'; error: { code: string; message: string } };

export interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
  turns: Turn[];
}

const STORAGE_KEY = 'cda.conversations.v1';
const MAX_CONVERSATIONS = 30;

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const titleFrom = (question: string) => (question.length > 60 ? `${question.slice(0, 57).trimEnd()}…` : question);

/** Loads saved conversations, dropping anything that no longer matches the API contract. */
export function loadConversations(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Conversation[] {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Conversation[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((c) => ({
        ...c,
        turns: (c.turns ?? []).flatMap((t): Turn[] => {
          if (t.state === 'done') return AnalyticsResponseSchema.safeParse(t.response).success ? [t] : [];
          // A request still in flight when the page closed can't be resumed.
          if (t.state === 'pending') return [{ ...t, state: 'error', error: { code: 'INTERRUPTED', message: 'This request was interrupted. Retry to run it again.' } }];
          return [t];
        }),
      }))
      .filter((c) => typeof c.id === 'string' && c.turns.length > 0);
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[], storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(conversations.slice(0, MAX_CONVERSATIONS)));
  } catch {
    // Storage full or unavailable (private mode): history is a convenience, never fatal.
  }
}

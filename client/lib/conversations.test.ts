import { describe, expect, it } from 'vitest';
import { loadConversations, saveConversations, titleFrom } from './conversations';

const memory = () => {
  const store = new Map<string, string>();
  return { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
};

describe('conversation persistence', () => {
  it('round-trips, turns interrupted requests into retryable errors, and drops invalid responses', () => {
    const storage = memory();
    saveConversations([{
      id: 'c1', title: 't', updatedAt: '2026-01-01',
      turns: [
        { id: '1', question: 'a', askedAt: 'x', state: 'pending' },
        { id: '2', question: 'b', askedAt: 'x', state: 'done', response: { status: 'bogus' } as never },
      ],
    }], storage);
    const [c] = loadConversations(storage);
    expect(c?.turns).toEqual([{ id: '1', question: 'a', askedAt: 'x', state: 'error', error: { code: 'INTERRUPTED', message: expect.any(String) } }]);
  });

  it('survives corrupt storage', () => {
    expect(loadConversations({ getItem: () => '{not json' })).toEqual([]);
  });

  it('shortens long titles', () => {
    expect(titleFrom('x'.repeat(80))).toHaveLength(58);
  });
});

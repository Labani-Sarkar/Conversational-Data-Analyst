/** Normalization, tokenization and light stemming for the rule-based parser. */

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/₹|\brs\.?(?=\s|\d)|\binr\b/g, ' rupee ')
    .replace(/%/g, ' percent ')
    .replace(/&/g, ' and ')
    .replace(/'s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const tokenize = (text: string): string[] => normalize(text).split(' ').filter(Boolean);

/** Plural → singular, enough to match "branches"/"branch", "categories"/"category". */
export function stem(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(ches|shes|xes|sses|zes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export const isPlural = (word: string) => stem(word) !== word;

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, fifty: 50,
};

/** Small positive counts ("5", "five"); null otherwise. */
export function parseCount(token: string | undefined): number | null {
  if (!token) return null;
  if (/^\d{1,3}$/.test(token)) {
    const n = Number(token);
    return n >= 1 && n <= 100 ? n : null;
  }
  return NUMBER_WORDS[token] ?? null;
}

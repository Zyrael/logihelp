import type { SupplierFields } from './types';

export const normalize = (s: string) => s.toLowerCase().replaceAll('ё', 'е').trim();

const words = (s: string) => normalize(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Расстояние Дамерау–Левенштейна не больше max (перестановка соседних букв — одна ошибка). */
export function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2]! + 1);
      }
      row.push(v);
    }
    if (Math.min(...row) > max) return false;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length]! <= max;
}

const typosAllowed = (len: number) => (len >= 7 ? 2 : len >= 4 ? 1 : 0);

/** Слово запроса похоже на слово целиком или на его начало. */
function similar(query: string, word: string): boolean {
  const max = typosAllowed(query.length);
  if (!max || /\d/.test(query)) return false;
  for (let len = query.length - max; len <= query.length + max; len++) {
    if (within(query, word.slice(0, len), max)) return true;
  }
  return false;
}

/** Оценка совпадения; 0 — не подходит. Все слова запроса должны найтись. */
export function matchScore(s: SupplierFields, query: string): number {
  const q = words(query);
  if (!q.length) return 1;
  const name = normalize(s.name);
  const all = normalize(
    [s.name, s.url, s.address, s.contacts, s.additionalData].filter(Boolean).join(' '),
  );
  const allWords = words(all);
  const digits = (s.contacts ?? '').replace(/\D/g, '');
  const queryDigits = query.replace(/\D/g, '');
  if (queryDigits.length >= 5 && /^[\d\s()+-]+$/.test(query)) {
    // 8 900… и +7 900… — один и тот же номер
    const prefixed = queryDigits.length === 11 || /^\s*(\+7|8)/.test(query);
    if (digits.includes(queryDigits) || (prefixed && digits.includes(queryDigits.slice(1)))) return 3;
  }
  let score = 0;
  for (const token of q) {
    if (name.includes(token)) score += 3;
    else if (all.includes(token)) score += 2;
    else if (allWords.some((w) => similar(token, w))) score += 1;
    else return 0;
  }
  return score / q.length;
}

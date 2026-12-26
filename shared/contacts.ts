// Телефоны и ссылки распознаются в свободном тексте; сами поля не меняются.
const PHONE = /(?<![\d\p{L}])(?:\+?\d[\d\s()‐‑–-]{8,}\d)(?!\d)/gu;

export interface Phone {
  text: string;
  href: string;
}

/** К номеру могут прилипнуть часы работы или второй номер: режем по длине номера. */
function splitRun(run: string): string[] {
  const s = run.trim();
  let length: number;
  if (/^\+?(375|380|998)/.test(s)) length = 12;
  else if (s.startsWith('+') && !s.startsWith('+7')) return [s];
  // «812) …» — код города без восьмёрки, остаток от «(812) …».
  else length = /^(\+7|7|8)/.test(s) && !/^8\d\d\)/.test(s) ? 11 : 10;
  let digits = 0;
  for (let i = 0; i < s.length; i++) {
    if (!/\d/.test(s[i]!) || ++digits < length) continue;
    // Внутри сплошной группы цифр не режем: это не телефон, а, например, номер счёта.
    if (/^\d?$/.test(s[i + 1] ?? '')) break;
    const rest = s.slice(i + 1).match(PHONE) ?? [];
    return [s.slice(0, i + 1), ...rest.flatMap(splitRun)];
  }
  return [s];
}

export function findPhones(text: string | null): Phone[] {
  const found = (text ?? '').match(PHONE) ?? [];
  return found.flatMap(splitRun).flatMap((raw) => {
    let digits = raw.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) return [];
    if (digits.length === 11 && digits.startsWith('8')) digits = `7${digits.slice(1)}`;
    if (digits.length === 10) digits = `7${digits}`;
    return [{ text: raw.trim(), href: `tel:+${digits}` }];
  });
}

export const mapsUrl = (address: string) =>
  `https://yandex.ru/maps/?text=${encodeURIComponent(address)}`;

export function hostOf(url: string | null): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export const isHttpUrl = (s: string) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(s);

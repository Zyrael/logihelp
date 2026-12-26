// Телефоны и ссылки распознаются в свободном тексте; сами поля не меняются.
const PHONE = /(?<![\d\p{L}])(?:\+?\d[\d\s()‐‑–-]{8,}\d)(?!\d)/gu;

export interface Phone {
  text: string;
  href: string;
}

export function findPhones(text: string | null): Phone[] {
  const found = (text ?? '').match(PHONE) ?? [];
  return found.flatMap((raw) => {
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

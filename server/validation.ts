import { z } from 'zod';
import { isHttpUrl } from '../shared/contacts';

export const id = z.coerce.number().int().positive();
export const idParams = z.object({ id });

/** Схлопывает пробелы; пустая строка становится null. */
const optional = (max: number) =>
  z
    .string()
    .max(max, 'Слишком длинное значение')
    .nullish()
    .transform((v) => v?.replace(/\s+/g, ' ').trim() || null);

/** То же, но переносы строк сохраняются. */
const multiline = (max: number) =>
  z
    .string()
    .max(max, 'Слишком длинное значение')
    .nullish()
    .transform(
      (v) =>
        v
          ?.replace(/\r\n?/g, '\n')
          .replace(/[^\S\n]+/g, ' ')
          .replace(/ ?\n ?/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim() || null,
    );

export const supplierBody = z.object({
  name: z
    .string()
    .transform((v) => v.replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(1, 'Введите название').max(200, 'Слишком длинное название')),
  url: optional(500).refine((v) => !v || isHttpUrl(v), 'Введите корректный адрес сайта'),
  address: optional(500),
  contacts: multiline(1000),
  additionalData: multiline(2000),
});

export const date = z.iso.date('Неверная дата');
export const password = z.string().min(8, 'Пароль не короче 8 символов').max(200);
export const username = z
  .string()
  .trim()
  .min(2, 'Логин не короче 2 символов')
  .max(50);
export const role = z.enum(['admin', 'logist']);

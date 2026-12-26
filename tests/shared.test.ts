import { describe, expect, it } from 'vitest';
import { findPhones, hostOf, isHttpUrl, mapsUrl } from '../shared/contacts';
import { parseSupplier } from '../shared/paste';
import { matchScore, within } from '../shared/text';

const hrefs = (s: string) => findPhones(s).map((p) => p.href);

describe('findPhones', () => {
  it.each([
    ['+7 (495) 123-45-67', ['tel:+74951234567']],
    ['8(900)111-22-33 Пётр', ['tel:+79001112233']],
    ['(495) 123-45-67', ['tel:+74951234567']],
    ['моб.: 9001112233', ['tel:+79001112233']],
    ['8 900 111 22 33, +7-912-345-67-89', ['tel:+79001112233', 'tel:+79123456789']],
    ['+375 29 123-45-67', ['tel:+375291234567']],
    // Часы работы и второй номер не должны приклеиваться к первому.
    ['+7 900 111-22-33 (9-18)', ['tel:+79001112233']],
    ['8 900 111-22-33 9:00-18:00', ['tel:+79001112233']],
    ['(495) 123-45-67 9-18', ['tel:+74951234567']],
    ['8 900 111-22-33 8 912 345-67-89', ['tel:+79001112233', 'tel:+79123456789']],
    ['8 900 111-22-33\n8 912 345-67-89', ['tel:+79001112233', 'tel:+79123456789']],
  ])('%s', (text, expected) => expect(hrefs(text)).toEqual(expected));

  it('ignores short numbers, dates, account numbers and null', () => {
    expect(hrefs('дом 12, офис 305, 101000')).toEqual([]);
    expect(hrefs('с 01.02.2026 до 05.03.2026')).toEqual([]);
    expect(hrefs('р/с 40702810400000000001')).toEqual([]);
    expect(findPhones(null)).toEqual([]);
  });
});

describe('parseSupplier', () => {
  it('splits an unlabelled block', () => {
    expect(
      parseSupplier(
        'ООО «Крепёж»\n125009, г. Москва, ул. Тверская, д. 1\nМенеджер Анна +7 (495) 123-45-67\ninfo@krepezh.ru\nwww.krepezh.ru\nВъезд со двора',
      ),
    ).toEqual({
      name: 'ООО «Крепёж»',
      url: 'https://www.krepezh.ru',
      address: '125009, г. Москва, ул. Тверская, д. 1',
      contacts: 'Менеджер Анна +7 (495) 123-45-67; info@krepezh.ru',
      additionalData: 'Въезд со двора',
    });
  });

  it('honours labels', () => {
    expect(
      parseSupplier('Название: Ромашка\r\nАдрес: Тверь, Советская 5\r\nТел: 89001112233\r\nСайт: romashka.рф\r\nПримечание: пропуск'),
    ).toEqual({
      name: 'Ромашка',
      url: 'https://romashka.рф',
      address: 'Тверь, Советская 5',
      contacts: '89001112233',
      additionalData: 'пропуск',
    });
  });

  it.each(['Торговый дом Ромашка', 'ООО Склад Сервис', 'ИП Дом Иван Петрович'])(
    'takes %s as a name, not an address',
    (name) => {
      expect(parseSupplier(`${name}\nг. Тверь, ул. Мира, 3`)).toMatchObject({
        name,
        address: 'г. Тверь, ул. Мира, 3',
      });
    },
  );

  it('does not take an e-mail domain for the site', () => {
    expect(parseSupplier('Бета\nsales@beta.ru').url).toBeNull();
  });

  it('survives empty input', () => {
    expect(parseSupplier(' \n\n')).toEqual({ name: '', url: null, address: null, contacts: null, additionalData: null });
  });
});

describe('helpers', () => {
  it('url helpers', () => {
    expect(isHttpUrl('https://a.ru/x')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)//a.b')).toBe(false);
    expect(hostOf('https://www.a.ru/x')).toBe('a.ru');
    expect(hostOf('garbage')).toBe('');
    expect(mapsUrl('a&b #1')).toBe('https://yandex.ru/maps/?text=a%26b%20%231');
  });

  it('fuzzy distance', () => {
    expect(within('дом', 'дмо', 1)).toBe(true);
    expect(within('абвг', 'вгаб', 1)).toBe(false);
  });

  it('short words and numbers are not fuzzy', () => {
    const s = { name: 'Дом 24', url: null, address: null, contacts: null, additionalData: null };
    expect(matchScore(s, 'дым')).toBe(0);
    expect(matchScore(s, '25')).toBe(0);
  });
});

import { findPhones } from './contacts';
import type { SupplierFields } from './types';

const URL_RE = /(?:https?:\/\/|www\.)[^\s,;]+|(?<![@\p{L}\d.-])[a-z\d-]+(?:\.[a-z\d-]+)*\.(?:ru|com|net|org|by|kz|su|рф)(?:\/[^\s,;]*)?/iu;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const ADDRESS_RE = /(^|[\s,])(ул|улица|пр|пр-т|проспект|пер|переулок|ш|шоссе|наб|б-р|бульвар|пл|площадь|г|город|пос|д|дом|стр|склад|офис|корп|мкр)\.?(?=[\s,\d]|$)|^\d{6},/iu;
const ORG_RE = /^(ооо|оао|зао|ао|пао|ип|тд|торговый дом)(?=[\s"«]|$)/iu;
const LABEL_RE = /^(название|компания|поставщик|адрес|контакты?|тел(ефон)?|сайт|примечание|комментарий)\s*[:—-]\s*/iu;

/** Раскладывает произвольный текст по полям. Результат — черновик, его проверяет человек. */
export function parseSupplier(text: string): SupplierFields {
  let name = '';
  let url: string | null = null;
  const address: string[] = [];
  const contacts: string[] = [];
  const rest: string[] = [];

  for (const source of text.split(/\r?\n/)) {
    let line = source.trim();
    if (!line) continue;
    const label = LABEL_RE.exec(line)?.[1]?.toLowerCase();
    line = line.replace(LABEL_RE, '').trim();

    const email = EMAIL_RE.exec(line)?.[0];
    const link: string | undefined = url
      ? undefined
      : URL_RE.exec(email ? line.replace(email, '') : line)?.[0];
    if (link) {
      const clean: string = link.replace(/[.)]+$/, '');
      url = /^https?:/i.test(clean) ? clean : `https://${clean}`;
      line = line.replace(link, '').replace(/^[\s,;:—-]+|[\s,;:—-]+$/g, '');
      if (!line || label === 'сайт') continue;
    }

    if (label === 'название' || label === 'компания' || label === 'поставщик') name = line;
    else if (label === 'адрес') address.push(line);
    else if (label === 'примечание' || label === 'комментарий') rest.push(line);
    else if (label || email || findPhones(line).length) contacts.push(line);
    // «Торговый дом …» и «ООО Склад …» похожи на адрес, но это название.
    else if (!name && ORG_RE.test(line) && !/\d/.test(line)) name = line;
    else if (ADDRESS_RE.test(line)) address.push(line);
    else if (!name) name = line;
    else rest.push(line);
  }

  return {
    name,
    url,
    address: address.join(', ') || null,
    contacts: contacts.join('; ') || null,
    additionalData: rest.join(' ') || null,
  };
}

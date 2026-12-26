import { describe, expect, it } from 'vitest';
import { supplierBody } from '../server/validation';

describe('supplierBody', () => {
  it('сохраняет переносы строк в контактах и примечании', () => {
    const body = supplierBody.parse({
      name: ' Север \n склад ',
      contacts: 'Пётр  +7 900 000-00-00 \r\n Анна',
      additionalData: 'въезд со двора\n\n\n\nзвонить заранее',
    });
    expect(body.name).toBe('Север склад');
    expect(body.contacts).toBe('Пётр +7 900 000-00-00\nАнна');
    expect(body.additionalData).toBe('въезд со двора\n\nзвонить заранее');
  });
});

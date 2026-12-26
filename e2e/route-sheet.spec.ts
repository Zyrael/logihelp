import { expect, test } from '@playwright/test';

test('найти → собрать → напечатать', async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => void (document.title = 'printed');
  });
  await page.goto('/');
  await page.getByLabel('Логин').fill('admin');
  await page.getByLabel('Пароль').fill('password123');
  await page.getByRole('button', { name: 'Войти' }).click();

  for (const [name, address] of [
    ['ООО Север', 'ул. Примерная, 12'],
    ['ИП Орлов', 'пр. Образцовый, 5'],
  ]) {
    await page.getByRole('button', { name: '+ Добавить поставщика' }).click();
    const panel = page.getByRole('dialog');
    await panel.getByRole('textbox', { name: /^Название/ }).fill(name!);
    await panel.getByRole('textbox', { name: 'Адрес' }).fill(address!);
    await panel.getByRole('button', { name: 'Сохранить' }).click();
    await panel.getByRole('button', { name: 'Закрыть' }).click();
  }

  // Поиск прощает опечатку.
  const search = page.getByRole('searchbox', { name: 'Поиск поставщиков' });
  await search.fill('сивер');
  await page.getByRole('button', { name: 'Добавить в рейс: ООО Север' }).click();
  await search.fill('');
  await page.getByRole('button', { name: 'Добавить в рейс: ИП Орлов' }).click();
  await page.getByLabel('Задание: ООО Север').fill('забрать 4 коробки');
  await page.getByRole('button', { name: 'Выше: ИП Орлов' }).click();

  await page.getByRole('button', { name: 'Предпросмотр и печать' }).click();
  await page.getByRole('button', { name: 'Выдать и напечатать' }).click();
  await expect(page).toHaveTitle('printed');
  await page.emulateMedia({ media: 'print' });
  const sheet = page.locator('.sheet');
  await expect(sheet).toContainText('забрать 4 коробки');
  const text = await sheet.innerText();
  expect(text.indexOf('ИП Орлов')).toBeLessThan(text.indexOf('ООО Север'));
});

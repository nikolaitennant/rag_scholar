import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { zipSync, strToU8 } from 'fflate';

const base = process.env.RAG_WORKSPACE_URL || '';
test.skip(
  !base || !/^http:\/\/(localhost|127\.0\.0\.1):/.test(base),
  'Uses the local Firebase workspace emulators.',
);
test.use({ channel: process.env.RAG_BROWSER_CHANNEL });

async function choose(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).filter({ visible: true }).click();
}
async function createClass(page: Page, name: string) {
  await choose(page, 'Classes');
  await choose(page, 'New class');
  await page.getByPlaceholder('Class name (e.g., History 101)').fill(name);
  await choose(page, 'Science');
  await choose(page, 'Next');
  await choose(page, 'Create');
  await expect(page.getByText(name, { exact: true }).filter({ visible: true }).first()).toBeVisible();
}
test('classes keep source-backed conversations separate and restore across a new browser session', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const email = 'class-' + randomUUID() + '@example.test';
  const password = randomUUID();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await page.getByRole('button', { name: /need an account/i }).click();
  await page.getByLabel('Full name').fill('Ada Reader');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await choose(page, 'Create account');
  await expect(
    page.getByRole('heading', { name: /learning progress/i }).filter({ visible: true }),
  ).toBeVisible();
  await createClass(page, 'Optics');
  await choose(page, 'Chat');
  const xml =
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>The Linden observatory uses a reference exposure of 37 milliseconds.</w:t></w:r></w:p></w:body></w:document>';
  const office = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  await page
    .getByLabel('Add a document', { exact: true })
    .last()
    .setInputFiles({
      name: 'Optics lab.docx',
      mimeType: office,
      buffer: Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) })),
    });
  await expect(page.getByText('Ready to ask about Optics lab.docx').filter({ visible: true })).toBeVisible();
  const question = 'What reference exposure does the Linden observatory use?';
  const input = page.getByLabel('Your question').filter({ visible: true });
  await input.fill(question);
  await input.press('Enter');
  const answer = page.locator('.citation-content:visible').first();
  await expect(answer).toContainText('37', { timeout: 60_000 });
  await answer.getByRole('button', { name: 'Optics lab.docx' }).first().click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Open original file' })).toBeVisible();
  await page.getByRole('button', { name: 'Close source' }).click();
  await choose(page, 'Home');

  const other = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  try {
    const desktop = await other.newPage();
    await desktop.goto(base);
    await desktop.getByLabel('Email address').fill(email);
    await desktop.getByLabel('Password', { exact: true }).fill(password);
    await choose(desktop, 'Sign in');
    await expect(
      desktop.getByText('Optics', { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(
      desktop.getByText(question, { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();
    await desktop.getByText(question, { exact: true }).filter({ visible: true }).first().click();
    await expect(desktop.locator('.citation-content:visible').first()).toContainText('37');

    const followUp = 'How many milliseconds is the reference exposure?';
    const desktopQuestion = desktop.getByLabel('Your question').filter({ visible: true });
    await desktopQuestion.fill(followUp);
    await desktopQuestion.press('Enter');
    await expect(desktop.locator('.citation-content:visible').nth(1)).toContainText('37', { timeout: 60_000 });

    // Reopen the same conversation in the original tab without reloading it.
    await page.getByText(question, { exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByText(followUp, { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(page.locator('.citation-content:visible').nth(1)).toContainText('37');
  } finally {
    await other.close();
  }
  await createClass(page, 'Botany');
  await choose(page, 'Home');
  await expect(page.getByText('No chats yet', { exact: true }).filter({ visible: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

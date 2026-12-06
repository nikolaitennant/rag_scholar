import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test.use({ channel: process.env.RAG_BROWSER_CHANNEL, viewport: { width: 1440, height: 960 } });

async function register(page: Page) {
  await page.goto(process.env.RAG_WORKSPACE_URL || 'http://localhost:3000');
  test.skip(await page.locator('meta[name=study-auth-emulator]').getAttribute('content') !== 'true', 'Run the account suite against the isolated Firebase emulators.');
  await page.getByRole('button', { name: /need an account/i }).click();
  await page.getByPlaceholder('Enter your full name').fill('Demo Reader');
  await page.getByPlaceholder('Enter your email').fill('web-' + randomUUID() + '@example.test');
  await page.getByPlaceholder('Enter your password').fill(randomUUID());
  await page.getByRole('button', { name: /^create account$/i }).click();
}

test('a new reader can follow an answer back to their original document', async ({ page }) => {
  test.setTimeout(160_000);
  await register(page);

  const text = 'The Linden observatory uses a reference exposure of 37 milliseconds. Each camera is checked before sunset.';
  const filename = 'Observatory memo.txt';
  await page.getByLabel('Add a document', { exact: true }).first().setInputFiles({
    name: filename, mimeType: 'text/plain', buffer: Buffer.from(text),
  });
  await expect(page.getByText('Ready to ask about ' + filename).first()).toBeVisible({ timeout: 30_000 });
  const question = 'What reference exposure does the Linden observatory use?';
  const input = page.getByLabel('Your question').first();
  await input.fill(question);
  await input.press('Enter');
  const answer = page.locator('.citation-content:visible').first();
  await expect(answer).toContainText('37', { timeout: 100_000 });
  await answer.getByRole('button', { name: filename }).click();
  const source = page.getByRole('dialog');
  await expect(source.locator('blockquote')).toContainText('37');
  const original = source.getByRole('link', { name: 'Open original file' });
  await expect(original).toBeVisible();
  const href = await original.getAttribute('href');
  const originalText = await page.evaluate(async url => (await fetch(url!)).text(), href);
  expect(originalText).toBe(text);

  await source.getByRole('button', { name: 'Close source' }).click();
  await page.reload();
  await expect(page.getByText(question, { exact: false }).filter({ visible: true }).first()).toBeVisible();
});


test('a phone reader can try a real sample and open its evidence', async ({ page }) => {
  test.setTimeout(160_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await register(page);
  await expect(page.getByRole('heading', { name: /learning progress/i }).filter({visible:true})).toBeVisible();
  await page.getByRole('button', { name: 'Chat', exact: true }).filter({visible:true}).click();
  await page.getByRole('button', { name: 'Try a sample document' }).click();
  const question = page.getByRole('button', { name: 'How long was Ingenuity airborne on its first flight?' });
  await expect(question).toBeVisible({ timeout: 30_000 });
  await question.click();
  const answer = page.locator('.citation-content:visible').first();
  await expect(answer).toContainText('39.1', { timeout: 100_000 });
  await answer.getByRole('button', { name: 'Ingenuity flight note.md' }).first().click();
  const source = page.getByRole('dialog');
  await expect(source.locator('blockquote')).toContainText('39.1');
  await expect(source.getByRole('link', { name: 'Open original file' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

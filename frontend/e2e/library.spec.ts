import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test.use({ channel: process.env.RAG_BROWSER_CHANNEL, viewport: { width: 1440, height: 960 } });

test('a new reader can follow an answer back to their original document', async ({ page }) => {
  test.setTimeout(160_000);
  await page.goto('http://localhost:3001');
  await page.getByRole('button', { name: /need an account/i }).click();
  await page.getByPlaceholder('Enter your full name').fill('Demo Reader');
  await page.getByPlaceholder('Enter your email').fill('web-' + randomUUID() + '@example.test');
  await page.getByPlaceholder('Enter your password').fill(randomUUID());
  await page.getByRole('button', { name: 'Create Account' }).click();

  const text = 'The Linden observatory uses a reference exposure of 37 milliseconds. Each camera is checked before sunset.';
  const filename = 'Observatory memo.txt';
  await page.getByLabel('Add a document', { exact: true }).first().setInputFiles({
    name: filename, mimeType: 'text/plain', buffer: Buffer.from(text),
  });
  await expect(page.getByText('Ready to ask about ' + filename).first()).toBeVisible({ timeout: 30_000 });
  const question = 'What reference exposure does the Linden observatory use?';
  const input = page.getByPlaceholder('Ask anything...').first();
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

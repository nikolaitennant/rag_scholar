import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const address = process.env.RAG_READER_URL || 'http://localhost:3000/reader';
test.use({ channel: process.env.RAG_BROWSER_CHANNEL });
test('a reader checks the exact source, then reads an unfamiliar file on their device', async ({ page }) => {
  test.setTimeout(150000);
  await page.goto(address);
  await page.getByRole('button', { name: /how long did ingenuity/i }).click();
  await expect(page.locator('.passage-result')).toHaveText('39.1 seconds', { timeout: 110000 });
  await page.getByRole('button', { name: /Ingenuity.*passage/i }).click();
  await expect(page.locator('blockquote mark')).toHaveText('39.1 seconds');
  await expect(page.getByRole('link', { name: /NASA’s report/i })).toHaveAttribute('href', /nasa\.gov/);
  await page.getByLabel('Open a document', { exact: true }).setInputFiles({
    name: 'Observatory memo.txt', mimeType: 'text/plain',
    buffer: Buffer.from('The Linden observatory uses a reference exposure of 37 milliseconds. Inspectors check the focus every morning.'),
  });
  await expect(page.getByRole('heading', { name: 'Observatory memo.txt' })).toBeVisible();
  await page.getByLabel('Ask this document').fill('What is the reference exposure?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.locator('.passage-result')).toContainText('37 milliseconds', { timeout: 90000 });
  await page.getByRole('button', { name: /Observatory memo.*passage/ }).click();
  await expect(page.getByRole('link', { name: 'Open original file' })).toBeVisible();
  await page.getByLabel('Ask this document').fill('Who won Wimbledon in 1973?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No supported answer' })).toBeVisible();
});
test('a saved file survives a fresh session and can be removed by its owner', async ({ page }) => {
  test.setTimeout(80000);
  const email = 'notebook-' + randomUUID() + '@example.test';
  const password = randomUUID();
  await page.goto(address);
  test.skip(await page.locator('meta[name=study-auth-emulator]').getAttribute('content') !== 'true', 'The account test uses the isolated Auth emulator.');
  await page.getByLabel('Open a document', { exact: true }).setInputFiles({
    name: 'Shared reading.txt', mimeType: 'text/plain', buffer: Buffer.from('Each folder contains eight documents.'),
  });
  await page.getByRole('button', { name: 'Save to library' }).click();
  await page.getByRole('button', { name: /need an account/i }).click();
  await page.getByPlaceholder('Enter your full name').fill('Reader');
  await page.getByPlaceholder('Enter your email').fill(email);
  await page.getByPlaceholder('Enter your password').fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByText('Saved to your private library.')).toBeVisible({ timeout: 25000 });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('Shared reading.txt', { exact: false })).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByPlaceholder('Enter your email').fill(email);
  await page.getByPlaceholder('Enter your password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /Shared reading.txt.*Saved to library/ }).click();
  await page.getByRole('button', { name: 'Remove from library' }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText('Shared reading.txt', { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete account', exact: true }).click();
  await page.getByLabel(/Enter your password to permanently/).fill(password);
  await page.getByRole('button', { name: 'Permanently delete account' }).click();
  await expect(page.getByText('Your account and saved reader documents have been deleted.')).toBeVisible();
});

test('the PDF citation opens the original at the matching page', async ({ page }) => {
  test.setTimeout(130000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(address);
  await page.getByLabel('Open a document', { exact: true }).setInputFiles(path.resolve(__dirname, '../../dev/fixtures/instrument-notes.pdf'));
  await expect(page.getByRole('heading', { name: 'instrument-notes.pdf' })).toBeVisible({ timeout: 20000 });
  await page.getByLabel('Ask this document').fill('What calibration frequency does the Meridian instrument use?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.locator('.passage-result')).toContainText('713 hertz', { timeout: 100000 });
  await page.getByRole('button', { name: /instrument-notes.pdf.*p. 2/ }).click();
  await expect(page.locator('blockquote mark')).toContainText('713 hertz');
  await expect(page.getByRole('link', { name: 'Open original file' })).toHaveAttribute('href', /^blob:.*#page=2$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const address = process.env.RAG_READER_URL || new URL('/reader', process.env.RAG_WORKSPACE_URL || 'http://localhost:3000').href;
test.use({ channel: process.env.RAG_BROWSER_CHANNEL });
test('a visitor can preview a local document and sign in before asking OpenAI', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', req => { if (req.url().includes('study-answers.')) requests.push(req.url()); });
  await page.goto(address);
  await page.getByLabel('Open a document', { exact: true }).setInputFiles({
    name: 'Observatory memo.txt', mimeType: 'text/plain', buffer: Buffer.from('The reference exposure was 37 milliseconds.'),
  });
  await expect(page.getByRole('heading', { name: 'Observatory memo.txt' })).toBeVisible();
  await expect(page.locator('.reader-page-text')).toContainText('37 milliseconds');
  await page.getByLabel('Ask this document').fill('What is the reference exposure?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await page.getByRole('button', { name: /Back to reader/ }).click();
  await expect(page.getByRole('heading', { name: 'Observatory memo.txt' })).toBeVisible();
  expect(requests).toEqual([]);
});
test('the PDF reader preserves words that span multiple glyph runs', async ({ page, browser }) => {
  const printer = await browser.newPage();
  let pdf: Buffer;
  try {
    await printer.setContent('<p style="font: 14pt sans-serif">During the final week, the plat<b>form</b> wait was nine minutes.</p>');
    pdf = await printer.pdf();
  } finally {
    await printer.close();
  }
  await page.goto(address);
  await page.getByLabel('Open a document', { exact: true }).setInputFiles({
    name: 'Field report.pdf', mimeType: 'application/pdf', buffer: pdf,
  });
  await page.getByRole('button', { name: 'Read as text' }).click();
  await expect(page.locator('.reader-page-text')).toHaveText('During the final week, the platform wait was nine minutes.');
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

test('a visitor can open a specific page of an original PDF on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(address);
  await page.getByLabel('Open a document', { exact: true }).setInputFiles(path.resolve(__dirname, '../../dev/fixtures/instrument-notes.pdf'));
  await expect(page.getByRole('heading', { name: 'instrument-notes.pdf' })).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('link', { name: 'Open original file' })).toHaveAttribute('href', /^blob:.*#page=2$/);
  await page.getByRole('button', { name: 'Read as text' }).click();
  await expect(page.locator('.reader-page-text')).toContainText('713');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

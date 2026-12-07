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
test('the PDF reader preserves words that span multiple glyph runs', async ({ page }) => {
  await page.goto(address);
  // In this PDF the second half of "platform" is a separate, bold glyph run.
  await page.getByLabel('Open a document', { exact: true }).setInputFiles(path.resolve(__dirname, '../../dev/fixtures/split-glyph-runs.pdf'));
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

test('a selected chapter uses the original physical page in the reader and original file', async ({ page }) => {
  await page.goto(address);
  await page.getByLabel('Open a document', { exact: true }).setInputFiles(path.resolve(__dirname, '../../dev/fixtures/long-course-pack.pdf'));
  const picker = page.getByRole('dialog', { name: 'Choose study pages' });
  await picker.getByLabel('From page').fill('22');
  await picker.getByLabel('To page').fill('25');
  await expect(picker.getByRole('status')).toContainText('4 searchable pages');
  await picker.getByRole('button', { name: 'Add selected pages' }).click();
  const controls = page.getByRole('group', { name: 'Page controls' });
  await expect(controls).toContainText('Page 22 of 25');
  await expect(controls.getByLabel('Previous page')).toBeDisabled();
  await controls.getByLabel('Next page').click();
  await expect(controls.getByLabel('Open original file')).toHaveAttribute('href', /#page=23$/);
});

test('image-only pages stay readable and a reader sees the search coverage before importing', async ({ page }) => {
  await page.goto(address);
  await page.getByLabel('Open a document', { exact: true }).setInputFiles(path.resolve(__dirname, '../../dev/fixtures/mixed-text-figure.pdf'));
  const picker = page.getByRole('dialog', { name: 'Choose study pages' });
  await expect(picker.getByRole('status')).toContainText('1 searchable page. Image-only or blank pages: 2');
  await picker.getByLabel('From page').fill('2');
  await expect(picker.getByRole('status')).toContainText('no searchable text');
  await picker.getByRole('button', { name: 'Add selected pages' }).click();
  await expect(page.getByRole('img', { name: 'Original PDF, page 2' })).toBeVisible();
  await page.getByLabel('Ask this document').fill('What do the axes measure?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('These pages have no searchable text. Open the original PDF to read them.')).toBeVisible();
});

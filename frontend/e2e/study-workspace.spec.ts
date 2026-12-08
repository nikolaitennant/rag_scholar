import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { zipSync, strToU8 } from 'fflate';

const base = process.env.RAG_WORKSPACE_URL || 'http://localhost:3000';
test.skip(
  !/^http:\/\/(localhost|127\.0\.0\.1):/.test(base),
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
  await expect(page.getByText(name, { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 25_000 });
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
  test.skip(await page.locator('meta[name=study-auth-emulator]').getAttribute('content') !== 'true', 'Use isolated Firebase for this persistence test.');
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
  // Model behaviour is covered by the service tests. This exercise checks the real
  // Firebase workspace, consent and citation UI without billing a provider.
  let sourceId = '';
  const intercept = async (p: Page) => p.route('**/study', async route => {
    const sent = route.request().postDataJSON();
    expect(sent.classId).toBeTruthy();
    expect(sent.semanticConsentVersion).toBe(2);
    expect(sent.question).toMatch(/reference exposure/);
    const result = { content: 'The exposure is 37 milliseconds. [CITE:1]',
      citations: [{ id: '1', source: 'Optics lab.docx', document_id: sourceId, document_type: 'docx', preview: 'The Linden observatory uses a reference exposure of 37 milliseconds.' }] };
    const { savedFixtureTurn } = await import('../../dev/test-turn-history.mjs');
    await savedFixtureTurn(token.localId, route.request().headers().authorization.slice(7), sent, result);
    await route.fulfill({ json: result });
  });
  // The public document id comes from Firebase, exactly as it does for a live answer.
  const token = await fetch('http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=test', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }),
  }).then(r => r.json());
  const saved = await fetch('http://127.0.0.1:18080/v1/projects/demo-rag-scholar/databases/(default)/documents/readerNotebooks/' + token.localId + '/sources/1', {
    headers: { Authorization: 'Bearer ' + token.idToken },
  }).then(r => r.json());
  sourceId = saved.fields.sourceKey.stringValue;
  await intercept(page);
  await input.fill(question);
  await input.press('Enter');
  await choose(page, 'Use OpenAI');
  const answer = page.locator('.citation-content:visible').first();
  await expect(answer).toContainText('37', { timeout: 60_000 });
  await answer.getByRole('button', { name: 'Optics lab.docx' }).first().click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Open original file' })).toBeVisible();
  await page.getByRole('button', { name: 'Close source' }).click();
  await choose(page, 'Home');

  const other = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  try {
    const desktop = await other.newPage();
    await intercept(desktop);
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
    await choose(desktop, 'Use OpenAI');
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

test('theme unlocks and the available balance follow one student between phone and desktop', async ({ page, browser }) => {
  test.setTimeout(110_000);
  // Optional credentials belong only to the disposable cross-client test on the Firebase emulators.
  const email = process.env.RAG_THEME_QA_EMAIL || 'theme-' + randomUUID() + '@example.test';
  const password = process.env.RAG_THEME_QA_PASSWORD || randomUUID();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  test.skip(await page.locator('meta[name=study-auth-emulator]').getAttribute('content') !== 'true', 'Use isolated Firebase.');
  await page.getByRole('button', { name: /need an account/i }).click();
  await page.getByLabel('Full name').fill('Theme reader');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await choose(page, 'Create account');
  await createClass(page, 'Studio');
  await choose(page, 'Chat');
  await page.getByLabel('Add a document', { exact: true }).last().setInputFiles({
    name: 'Studio.txt', mimeType: 'text/plain',
    buffer: Buffer.from('Use a soft graphite pencil for the initial sketch. Add watercolour when the outlines are complete.'),
  });
  await expect(page.getByText('Ready to ask about Studio.txt').filter({ visible: true })).toBeVisible();
  await choose(page, 'Home');
  async function openStore(p: Page) {
    await p.getByRole('button', { name: /learning progress/i }).filter({ visible: true }).click();
    await choose(p, 'Store');
    await expect(p.getByRole('heading', { name: 'Workspace themes' }).filter({ visible: true })).toBeVisible();
  }
  await openStore(page);
  await choose(page, 'Preview Night Circuit');
  const preview = page.getByRole('figure', { name: 'Night Circuit preview' });
  await expect(preview).toBeVisible();
  await expect(preview.getByRole('link')).toHaveAttribute('href', /commons.wikimedia.org/);
  await expect(page.locator('html')).not.toHaveAttribute('data-study-palette', 'cyberpunk');
  await expect(page.getByText('35 pts available', { exact: true }).filter({ visible: true })).toBeVisible();
  const other = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  try {
    const desktop = await other.newPage();
    await desktop.goto(base);
    await desktop.getByLabel('Email address').fill(email);
    await desktop.getByLabel('Password', { exact: true }).fill(password);
    await choose(desktop, 'Sign in');
    await openStore(desktop);
    async function spendTogether(phoneTheme: string, desktopTheme: string) {
      // Hold both first commit requests until both clients have read the same balance.
      let arrived = 0;
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      const clients = [page, desktop];
      const pattern = '**/documents:commit*';
      for (const client of clients) {
        await client.route(pattern, async route => {
          arrived += 1;
          if (arrived >= 2) release();
          await gate;
          await route.continue();
        });
      }
      try {
        const press = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
          .filter({ visible: true }).click({ timeout: 10_000 });
        await Promise.all([press(page, phoneTheme), press(desktop, desktopTheme)]);
        await expect.poll(() => arrived, { timeout: 12_000 }).toBeGreaterThanOrEqual(2);
        // A losing transaction can retry after the winning balance is already visible.
        // Both clients must finish the first purchase before the next theme selection.
        await Promise.all(clients.map(p => expect(
          p.locator('.theme-purchase:visible').filter({ hasText: 'Saving…' }),
        ).toHaveCount(0, { timeout: 20_000 })));
      } finally {
        release();
        for (const client of clients) await client.unroute(pattern);
      }
    }
    await spendTogether('Observatory · Unlock · 10 pts', 'Observatory · Unlock · 10 pts');
    for (const p of [page, desktop]) {
      await expect(p.locator('html')).toHaveAttribute('data-study-palette', 'space');
      await expect(p.getByText('25 pts available', { exact: true }).filter({ visible: true })).toBeVisible();
    }
    await choose(desktop, 'Reading Room · Apply');
    await expect(page.locator('html')).not.toHaveAttribute('data-study-palette', 'space');
    await choose(page, 'Observatory · Apply');
    await expect(desktop.locator('html')).toHaveAttribute('data-study-palette', 'space');
    if (!process.env.RAG_THEME_QA_EMAIL) {
      // Either purchase fits individually, but this balance cannot pay for both.
      await spendTogether('Cherry Grove · Unlock · 15 pts', 'Night Circuit · Unlock · 20 pts');
      await expect.poll(async () => {
        const balances = await Promise.all([page, desktop].map(p => p.locator('.study-rewards:visible').getByText(/pts available/).innerText()));
        return balances[0] === balances[1] && ['5 pts available', '10 pts available'].includes(balances[0]);
      }).toBe(true);
    }
    const selected = await desktop.locator('html').getAttribute('data-study-palette');
    await desktop.reload();
    await expect(desktop.locator('html')).toHaveAttribute('data-study-palette', selected!);
    for (const client of [page, desktop]) {
      await choose(client, 'Chat');
      const scene = client.locator('.study-chat-scenery:visible');
      await expect(scene).toHaveAttribute('aria-hidden', 'true');
      await expect(scene).toHaveCSS('pointer-events', 'none');
      expect(await scene.evaluate(el => getComputedStyle(el, '::before').backgroundImage)).toContain('/study/themes/' + selected);
      await client.emulateMedia({ reducedMotion: 'reduce' });
      await expect(scene.locator('i').first()).toHaveCSS('animation-name', 'none');
    }
  } finally { await other.close(); }
});

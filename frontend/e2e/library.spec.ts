import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

test.use({ channel: process.env.RAG_BROWSER_CHANNEL, viewport: { width: 1440, height: 960 } });

async function register(page: Page, quotation: string, citedPage?: number) {
  await page.goto(process.env.RAG_WORKSPACE_URL || 'http://localhost:3000');
  test.skip(await page.locator('meta[name=study-auth-emulator]').getAttribute('content') !== 'true', 'Run the account suite against the isolated Firebase emulators.');
  await page.getByRole('button', { name: /need an account/i }).click();
  await page.getByPlaceholder('Enter your full name').fill('Demo Reader');
  const email = 'web-' + randomUUID() + '@example.test';
  const password = randomUUID();
  await page.getByPlaceholder('Enter your email').fill(email);
  await page.getByPlaceholder('Enter your password').fill(password);
  const [signUp] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/accounts:signUp')),
    page.getByRole('button', { name: /^create account$/i }).click(),
  ]);
  expect(signUp.ok()).toBe(true);
  const { localId, idToken } = await signUp.json();
  // Emulator users can exercise consent, file ownership and the citation UI without a paid model call.
  await page.route('**/study', async route => {
    const request = route.request();
    const draft = request.postDataJSON();
    expect(request.postDataJSON().semanticConsentVersion).toBe(2);
    const url = 'http://127.0.0.1:18080/v1/projects/demo-rag-scholar/databases/(default)/documents/readerNotebooks/' + localId + '/sources/1';
    const saved = await page.request.get(url, { headers: { Authorization: request.headers().authorization } });
    expect(saved.ok()).toBe(true);
    const { fields } = await saved.json();
    const storedText = fields.text.stringValue;
    expect(citedPage ? storedText.split('\f')[citedPage - 1] : storedText).toContain(quotation);
    const source = fields.name.stringValue;
    const reply = { content: quotation + ' [CITE:1]', citations: [{
      id: '1', source, document_id: fields.sourceKey.stringValue, document_type: source.split('.').pop(), preview: quotation, page: citedPage,
    }] };
    if (draft.turnId) {
      const { savedFixtureTurn } = await import('../../dev/test-turn-history.mjs');
      await savedFixtureTurn(localId, request.headers().authorization.slice(7), draft, reply);
    }
    await route.fulfill({ json: reply });
  });
  await page.getByRole('button', { name: 'Chat', exact: true }).filter({ visible: true }).click();
  return { localId, idToken, email, password };
}

test.describe('touchscreen workspace', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 667 } });

  test('a student can rotate with a draft, then open a reading from Documents', async ({ page }) => {
    await register(page, 'unused');
    const nav = page.getByRole('navigation', { name: 'Workspace' });
    const question = page.getByRole('textbox', { name: 'Your question' });
    await question.fill('Keep my draft when I turn the phone.');
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(nav).toBeInViewport({ ratio: 1 });
    await expect(question).toBeInViewport({ ratio: 1 });
    await expect(question).toHaveValue('Keep my draft when I turn the phone.');
    await expect(page.getByRole('button', { name: 'Send question' })).toBeInViewport({ ratio: 1 });

    await nav.getByRole('button', { name: 'Docs' }).tap();
    const picker = page.getByTitle('Upload a document', { exact: true });
    const chooser = page.waitForEvent('filechooser');
    await picker.tap();
    await (await chooser).setFiles(path.resolve(__dirname, '../../dev/fixtures/extended-field-notes.pdf'));
    const file = page.getByRole('link', { name: 'extended-field-notes.pdf' });
    await expect(file).toBeVisible();
    await page.setViewportSize({ width: 375, height: 667 });
    const [reader] = await Promise.all([page.waitForEvent('popup'), file.tap()]);
    await expect(reader.getByRole('region', { name: 'Document page' })).toContainText('Page 1 of 2');
    await reader.close();
    await nav.getByRole('button', { name: 'Chat' }).tap();
    await expect(question).toHaveValue('Keep my draft when I turn the phone.');
  });
});

test('the signed-in reader can check their own allowance without asking a question', async ({ page }) => {
  let checks = 0;
  await page.route('**/allowance', async route => {
    expect(route.request().method()).toBe('GET');
    expect(Boolean(route.request().headers().authorization)).toBe(true);
    checks++;
    await route.fulfill({ json: { plan: 'owner', sharedLimit: 'day', answersPerDay: 25, requestsPerDay: 50,
      answersRemaining: 25 - checks, requestsRemaining: 50 - checks } });
  });
  await register(page, 'unused');
  const help = page.locator('details.reader-mode:visible').first();
  await help.locator('summary').click();
  await expect(help).toContainText('Owner allowance');
  await expect(help).toContainText('shared AI allowance has reached its daily limit');
  await expect(help).toContainText('24 of 25 answers and 49 of 50 requests');
  await help.locator('summary').click();
  await help.locator('summary').click();
  await expect(help).toContainText('23 of 25 answers and 48 of 50 requests');
});

test('a new reader can follow an answer back to their original document', async ({ page }) => {
  test.setTimeout(160_000);
  await register(page, 'The Linden observatory uses a reference exposure of 37 milliseconds.');

  const text = 'The Linden observatory uses a reference exposure of 37 milliseconds. Each camera is checked before sunset.';
  const filename = 'Observatory memo.txt';
  await page.getByLabel('Add a document', { exact: true }).last().setInputFiles({
    name: filename, mimeType: 'text/plain', buffer: Buffer.from(text),
  });
  await expect(page.getByText('Ready to ask about ' + filename).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  const question = 'What reference exposure does the Linden observatory use?';
  const input = page.getByLabel('Your question').filter({ visible: true });
  await input.fill(question);
  await input.press('Enter');
  await page.getByRole('button', { name: 'Use OpenAI', exact: true }).click();
  const answer = page.locator('.citation-content:visible').first();
  await expect(answer).toContainText('37', { timeout: 100_000 });
  await answer.getByRole('button', { name: filename }).click();
  const source = page.getByRole('complementary', {name: 'Source passage from ' + filename});
  await expect(source.locator('blockquote')).toContainText('37');
  const original = source.getByRole('link', { name: 'Open original file' });
  await expect(original).toBeVisible();
  await expect(source.locator('blockquote mark')).toHaveText('The Linden observatory uses a reference exposure of 37 milliseconds.');
  await expect(source.locator('blockquote')).toContainText('Each camera is checked before sunset.');
  const href = await original.getAttribute('href');
  const originalText = await page.evaluate(async url => (await fetch(url!)).text(), href);
  expect(originalText).toBe(text);
  await test.info().attach('Desktop chat and open source', { body: await page.screenshot(), contentType: 'image/png' });
  await input.fill('Why did they use that exposure?');
  await input.press('Enter');
  await expect(source).toBeVisible();
  await expect(input).toBeEnabled();

  await source.getByRole('button', { name: 'Close source' }).click();
  await page.reload();
  await expect(page.getByText(question, { exact: false }).filter({ visible: true }).first()).toBeVisible();
});

test('a phone reader can recover from an oversized pack without losing a saved reading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await register(page, 'Unused in this upload test.');
  const library = page.getByRole('region', { name: 'Document library' }).filter({ visible: true });
  const upload = library.getByLabel('Add a document', { exact: true });
  const add = (name: string) => upload.setInputFiles(path.resolve(__dirname, '../../dev/fixtures', name));
  await add('instrument-notes.pdf');
  await expect(library.getByRole('status')).toHaveText('Ready to ask about instrument-notes.pdf');
  await add('long-course-pack.pdf');
  const picker = page.getByRole('dialog', {name:'Choose study pages'});
  await expect(picker).toContainText('25 pages');
  await picker.getByLabel('From page').fill('23');
  await picker.getByLabel('To page').fill('25');
  await expect(picker.getByRole('status')).toContainText('3 searchable pages');
  await picker.getByRole('button', {name:'Add selected pages'}).click();
  await expect(library.getByRole('status')).toHaveText('2 documents available');

});

test('a phone reader can open the highlighted PDF passage from chat and return to the answer', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const quote = 'calibration frequency of 713 hertz';
  const filename = 'extended-field-notes.pdf';
  await register(page, quote, 2);
  // The quote is halfway down page two, several screens into the phone's text view.
  await page.getByLabel('Add a document', { exact: true }).last()
    .setInputFiles(path.resolve(__dirname, '../../dev/fixtures', filename));
  await expect(page.getByText('Ready to ask about ' + filename).filter({ visible: true })).toBeVisible();
  const question = page.getByLabel('Your question').filter({ visible: true });
  await question.fill('What calibration frequency does the instrument use?');
  await question.press('Enter');
  await page.getByRole('button', { name: 'Use OpenAI', exact: true }).click();
  const answer = page.locator('.citation-content:visible').first();
  await answer.getByRole('button', { name: filename + ' · p. 2' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('link', { name: 'Open original file' })).toHaveAttribute('href', /#page=2$/);
  const showPage = dialog.getByRole('button', { name: 'View PDF page 2' });
  await expect(showPage).toHaveAttribute('aria-expanded', 'false');
  const excerpt = dialog.locator('blockquote');
  await expect(excerpt).toContainText('The Meridian instrument uses a');
  await showPage.click();
  await expect(excerpt).toHaveText(quote);
  const originalPage = dialog.getByRole('img', { name: 'Original PDF, page 2' });
  await expect(originalPage).toBeVisible();
  await expect.poll(() => originalPage.evaluate(element => (element as HTMLCanvasElement).width)).toBeGreaterThan(300);
  await expect(dialog.getByRole('img', { name: 'Start of the cited passage' })).toBeInViewport();
  await expect.poll(() => dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'Hide PDF page' }).click();
  await expect(originalPage).toHaveCount(0);
  await expect(excerpt).toContainText('The Meridian instrument uses a');
  const [reader] = await Promise.all([
    page.waitForEvent('popup'), dialog.getByRole('link', { name: 'Read in context' }).click(),
  ]);
  await expect(reader).toHaveURL(/\/reader\?source=[^&]+&page=2#passage=\d+-\d+$/);
  const passage = reader.getByRole('region', { name: 'Document page' });
  await expect(passage).toContainText('Page 2 of 2');
  const controls = passage.getByRole('group', { name: 'Page controls' });
  await expect(controls.getByText(filename, { exact: true })).toBeVisible();
  await expect(passage.locator('mark')).toHaveText(quote);
  await expect(passage.locator('mark')).toBeInViewport();
  await expect(controls.getByRole('button', { name: 'View PDF' })).toBeInViewport();
  await expect(passage).toContainText('The Meridian instrument uses a');
  const pageOnly = reader.url().split('#')[0];
  await reader.goto('about:blank');
  await reader.goto(pageOnly);
  await expect(passage.getByText('Page 2 of 2')).toBeInViewport();
  await expect(passage.getByRole('img', { name: 'Original PDF, page 2' })).toBeVisible();
  await expect(passage.locator('mark')).toHaveCount(0);
  await reader.close();
  await dialog.getByRole('button', { name: 'Close source' }).click();
  await expect(answer).toContainText(quote);
});


test('a phone reader can try a real sample and open its evidence', async ({ page }) => {
  test.setTimeout(160_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await register(page, 'Its first flight lasted 39.1 seconds from take-off to landing.');
  await page.getByRole('button', { name: 'Try a sample document' }).filter({ visible: true }).click();
  const question = page.getByRole('button', { name: 'How long was Ingenuity airborne on its first flight?' }).filter({ visible: true });
  await expect(question).toBeVisible({ timeout: 30_000 });
  await question.click();
  await page.getByRole('button', { name: 'Use OpenAI', exact: true }).click();
  const answer = page.locator('.citation-content:visible').first();
  await expect(answer).toContainText('39.1', { timeout: 100_000 });
  await answer.getByRole('button', { name: 'Ingenuity flight note.md' }).first().click();
  const source = page.getByRole('dialog');
  await expect(source.locator('blockquote')).toContainText('39.1');
  await expect(source.getByRole('link', { name: 'Open original file' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a short desktop window keeps the chat and settings controls reachable', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 400 });
  await register(page, 'unused');
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  await nav.getByRole('button', { name: 'Chat', exact: true }).click();
  const question = page.getByRole('textbox', { name: 'Your question' });
  await expect(question).toBeInViewport({ ratio: 1 });
  await question.fill('What is the exposure time?');
  await expect(page.getByRole('button', { name: 'Send question' })).toBeInViewport({ ratio: 1 });

  await page.getByRole('button', { name: 'Account settings' }).click();
  const settings = page.getByRole('dialog');
  for (const section of ['Account', 'Appearance', 'Study answers', 'Time zone', 'Help']) {
    await settings.getByRole('button', { name: section, exact: true }).click();
    await expect(settings.getByRole('heading', { name: section, exact: true }).first()).toBeVisible();
    await expect(settings.getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
    await settings.getByRole('button', { name: 'Back to settings' }).click();
  }
  await settings.getByRole('button', { name: 'Done' }).click();
  await expect(question).toHaveValue('What is the exposure time?');
});

test('workspace search opens the selected reading when no class is selected', async ({ page }) => {
  await register(page, 'unused');
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  await nav.getByRole('button', { name: 'Documents', exact: true }).click();
  await page.getByLabel('Upload a document', { exact: true }).setInputFiles({
    name: 'Field methods.txt', mimeType: 'text/plain', buffer: Buffer.from('A transect covers twenty metres.'),
  });
  const source = page.getByRole('link', { name: 'Field methods.txt', exact: true });
  await expect(source).toBeVisible();
  const href = await source.getAttribute('href');
  await page.getByRole('button', { name: 'Search workspace' }).click();
  const search = page.getByRole('dialog', { name: 'Search workspace' });
  await search.getByRole('textbox').fill('Field methods');
  const result = search.getByRole('link', { name: /Field methods/ });
  await expect(result).toHaveAttribute('href', href!);
  const popup = page.waitForEvent('popup');
  await result.click();
  const reader = await popup;
  await expect(reader.getByText('A transect covers twenty metres.', { exact: false }).first()).toBeVisible();
  await reader.close();
});

test('a returning student can page back through a semester and open an early citation', async ({page, browser}) => {
  test.setTimeout(75000);
  const {localId, idToken, email, password} = await register(page, 'The collection has 73 folios.');
  const file = 'Folio catalogue.txt', quote = 'The collection has 73 folios.';
  await page.getByLabel('Add a document', {exact:true}).last().setInputFiles({name:file,mimeType:'text/plain',buffer:Buffer.from(quote)});
  await expect(page.getByText('Ready to ask about ' + file).filter({visible:true})).toBeVisible();
  const base = 'projects/demo-rag-scholar/databases/(default)/documents', rest = 'http://127.0.0.1:18080/v1/';
  const headers = {Authorization:'Bearer '+idToken};
  const reading = await (await page.request.get(rest+base+'/readerNotebooks/'+localId+'/sources/1',{headers})).json();
  const thread = base+'/studyWorkspaces/'+localId+'/threads/'+randomUUID();
  const stamp = '2026-09-01T09:00:00Z';
  const str = (stringValue:string)=>({stringValue});
  const citation = {id:'1',document_id:reading.fields.sourceKey.stringValue,source:file,preview:quote,page:1};
  const count = 46;
  const records = Array.from({length:count},(_,i)=>({update:{name:thread+'/turns/'+randomUUID(),fields:{
    ordinal:{integerValue:''+(i+1)},started:str(stamp),finished:str(stamp),course:str(''),status:str('ready'),
    question:str('Seminar '+(i+1)),answer:str(JSON.stringify({content:(i ? 'Archival notes. '.repeat(810) : quote)+' [CITE:1]',citations:[citation]}))
  }}}));
  const write = await page.request.post(rest+base+':commit',{headers,data:{writes:[
    {update:{name:thread,fields:{name:str('A term of archive work'),course:str(''),created:str(stamp),updated:str(stamp),
      started:str(stamp),pending:str(''),count:{integerValue:String(count)}}}},...records]}});
  expect(write.ok()).toBe(true);
  await page.reload();
  await page.getByRole('button',{name:'A term of archive work'}).click();
  const previous = page.getByRole('button',{name:'Show earlier messages'});
  await previous.click(); await expect(page.getByText('Seminar 7',{exact:true})).toBeAttached();
  await previous.click(); await expect(page.getByText('Seminar 1',{exact:true})).toBeAttached();
  const first = page.getByRole('log').locator('.studio-turn[data-speaker="assistant"]').first();
  await first.getByRole('button',{name:file+' · p. 1'}).click();
  await expect(page.getByRole('complementary',{name:'Source passage from '+file}).locator('mark')).toHaveText(quote);
  const question = 'What does this catalogue count?';
  const composer = page.getByRole('textbox', { name: 'Your question' });
  await composer.fill(question);
  await composer.press('Enter');
  await page.getByRole('button', { name: 'Use OpenAI', exact: true }).click();
  await expect(page.getByRole('log').locator('.studio-turn[data-speaker="assistant"]').last()).toContainText(quote);

  const other = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  try {
    const fresh = await other.newPage();
    await fresh.goto(process.env.RAG_WORKSPACE_URL || 'http://localhost:3000');
    await fresh.getByLabel('Email address').fill(email);
    await fresh.getByLabel('Password', { exact: true }).fill(password);
    await fresh.getByRole('button', { name: 'Sign in', exact: true }).click();
    await fresh.getByRole('button', { name: 'A term of archive work' }).click();
    await expect(fresh.getByRole('log').getByText(question, { exact: true })).toBeVisible();
    await expect(fresh.getByRole('log').locator('.studio-turn[data-speaker="assistant"]').last()).toContainText(quote);
  } finally { await other.close(); }
});

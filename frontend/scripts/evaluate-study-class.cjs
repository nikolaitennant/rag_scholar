// Opt-in evaluation of the deployed workspace using one temporary account and five real questions.
const { randomUUID } = require('node:crypto');
const { chromium, expect: playwrightExpect } = require('@playwright/test');
const seminar = require('../../dev/fixtures/transit-seminar.json');

const workspace = 'https://ragscholar.nikolaitennant.com';
const expect = playwrightExpect.configure({ timeout: 20000 });
const tidy = text => text.replace(/\s+/gu, ' ').trim();
const click = (page, name) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).click();

async function accountRequest(key, operation, body) {
  const response = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:' + operation + '?key=' + encodeURIComponent(key), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('Firebase ' + operation + ' returned HTTP ' + response.status);
  return response.json();
}

async function removeTestAccount(key, account) {
  const root = 'https://firestore.googleapis.com/v1/projects/ragscholarai/databases/(default)/documents/';
  const sources = Object.keys(seminar.readings).map((_, i) => 'readerNotebooks/' + account.localId + '/sources/' + (i + 1));
  // This new account contains only the small, single-part fixture PDFs.
  for (const path of [...sources, 'studyWorkspaces/' + account.localId]) {
    const response = await fetch(root + path, {
      method: 'DELETE', headers: { Authorization: 'Bearer ' + account.idToken }, signal: AbortSignal.timeout(20000),
    });
    if (!response.ok && response.status !== 404) throw new Error('Could not remove test data: HTTP ' + response.status);
  }
  await accountRequest(key, 'delete', { idToken: account.idToken });
}

async function forEachReading(browser, visit) {
  const printer = await browser.newPage();
  try {
    for (const [title, pages] of Object.entries(seminar.readings)) {
      await printer.setContent('<style>@page { size: A4; margin: 25mm } section + section { break-before: page } body { font: 14pt sans-serif }</style><main></main>');
      await printer.locator('main').evaluate((main, { title, pages }) => {
        for (const text of pages) {
          const section = document.createElement('section');
          const heading = document.createElement('h1');
          const paragraph = document.createElement('p');
          heading.textContent = title;
          paragraph.textContent = text;
          section.append(heading, paragraph);
          main.appendChild(section);
        }
      }, { title, pages });
      const buffer = await printer.pdf({ preferCSSPageSize: true });
      await visit({ name: title + '.pdf', mimeType: 'application/pdf', buffer }, title, pages);
    }
  } finally {
    await printer.close();
  }
}

async function addReadings(browser, page) {
  let count = 0;
  await forEachReading(browser, async file => {
    await page.getByLabel('Add a document', { exact: true }).last().setInputFiles(file);
    count++;
    const status = count === 1 ? 'Ready to ask about ' + file.name : count + ' documents available';
    await expect(page.getByText(status, { exact: true }).filter({ visible: true })).toBeVisible({ timeout: 45000 });
  });
}

async function checkPDFs(browser) {
  const page = await browser.newPage();
  await forEachReading(browser, async (file, title, pages) => {
    await page.goto(process.env.RAG_READER_URL || workspace + '/reader');
    await page.getByLabel('Open a document', { exact: true }).setInputFiles(file);
    await click(page, 'Read as text');
    for (const [i, text] of pages.entries()) {
      if (i) await click(page, 'Next page');
      await expect(page.locator('.reader-page-text')).toHaveText(title + ' ' + text);
    }
    console.log(title + ' · ' + pages.length + ' pages matched');
  });
}

async function inspectCitations(page, reply, citations) {
  const checked = [];
  const opened = new Set();
  for (const { source, page: number, preview } of citations) {
    const title = source.replace(/\.pdf$/i, '');
    const text = seminar.readings[title]?.[number - 1];
    const label = source + ' · p. ' + number;
    let linkWorks = opened.has(label);
    if (!linkWorks && text) {
      await reply.getByRole('button', { name: label, exact: true }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('link', { name: 'Open original file' })).toHaveAttribute('href', new RegExp('^blob:.*#page=' + number + '$'));
      await click(page, 'Close source');
      opened.add(label);
      linkWorks = true;
    }
    checked.push({ title, page: number, quote: preview, linkWorks, onPage: Boolean(preview && text && tidy(title + ' ' + text).includes(tidy(preview))) });
  }
  return checked;
}

async function run() {
  if (process.argv[2] === '--check-pdfs') {
    const browser = await chromium.launch({ channel: process.env.RAG_BROWSER_CHANNEL || 'chrome' });
    try { await checkPDFs(browser); } finally { await browser.close(); }
    return;
  }
  if (process.argv[2] !== '--live') throw new Error('Use --check-pdfs for local PDF extraction or --live for five questions within the shared pilot allowance.');
  const settings = await fetch('https://ragscholarai.web.app/__/firebase/init.json').then(response => response.json());
  const email = 'seminar-' + randomUUID() + '@example.test';
  const password = randomUUID();
  const browser = await chromium.launch({ channel: process.env.RAG_BROWSER_CHANNEL || 'chrome' });
  let account;
  try {
    account = await accountRequest(settings.apiKey, 'signUp', { email, password, returnSecureToken: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(workspace);
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await click(page, 'Sign in');
    await expect(page.getByRole('heading', { name: /learning progress/i }).filter({ visible: true })).toBeVisible();
    await click(page, 'Classes');
    await click(page, 'New class');
    await page.getByPlaceholder('Class name (e.g., History 101)').fill(seminar.course);
    await click(page, 'Science');
    await click(page, 'Next');
    await click(page, 'Create');
    await expect(page.getByText(seminar.course, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await click(page, 'Chat');
    await addReadings(browser, page);

    let firstQuestion = true;
    let classId;
    const citationFailures = [];
    for (const student of seminar.students) {
      if (!firstQuestion) await click(page, 'New chat');
      for (const [turn, exercise] of student.questions.entries()) {
        const input = page.getByLabel('Your question').filter({ visible: true });
        await input.fill(exercise.question);
        const responsePromise = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/study', { timeout: 150000 });
        await input.press('Enter');
        if (firstQuestion) await click(page, 'Use OpenAI');
        firstQuestion = false;
        const response = await responsePromise;
        if (!response.ok()) throw new Error('Study answer returned HTTP ' + response.status);
        const request = response.request().postDataJSON();
        if (!request.classId || (classId && classId !== request.classId)) throw new Error('Question was submitted outside the simulated class.');
        classId = request.classId;
        if (turn && !request.sessionId) throw new Error('Follow-up question lost its conversation.');
        const answer = await response.json();
        if (answer.kind === 'search_results') throw new Error('The AI allowance is exhausted. Remaining questions are unscored.');
        const replies = page.locator('.citation-content:visible');
        await expect(replies).toHaveCount(turn + 1, { timeout: 30000 });
        const citations = await inspectCitations(page, replies.last(), answer.citations);
        const requiredPagesPresent = exercise.evidence.length
          ? exercise.evidence.every(([title, number]) => citations.some(c => c.title === title && c.page === number && c.onPage))
          : null;
        console.log(JSON.stringify({ student: student.name, question: exercise.question, expected: exercise.expect,
          answer: answer.content, retrieval: answer.retrieval, citations, requiredPagesPresent }));
        if (requiredPagesPresent === false || citations.some(c => !c.onPage || !c.linkWorks) || (!exercise.evidence.length && citations.length)) {
          citationFailures.push(exercise.question);
        }
      }
    }
    if (citationFailures.length) throw new Error('Citation checks failed for: ' + citationFailures.join(' / '));
  } finally {
    try {
      if (account) await removeTestAccount(settings.apiKey, account);
    } finally {
      await browser.close();
    }
  }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });

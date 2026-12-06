/* Run from frontend with the unpacked official QASPER v0.3 test JSON. */
const { chromium } = require('playwright');
const fs = require('node:fs');
const { createHash } = require('node:crypto');

function normalise(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\b(a|an|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function f1(guess, reference) {
  const tokens = normalise(guess).split(' ').filter(Boolean);
  const gold = normalise(reference).split(' ').filter(Boolean);
  const remaining = [...gold];
  let matches = 0;
  for (const word of tokens) {
    const index = remaining.indexOf(word);
    if (index >= 0) {
      matches++;
      remaining.splice(index, 1);
    }
  }
  return matches ? (2 * matches) / (tokens.length + gold.length) : 0;
}

function select(papers, seed = 'reader-v1', excluded = new Set()) {
  const groups = { span: [], absent: [] };
  for (const [paperID, paper] of Object.entries(papers)) {
    if (excluded.has(paperID)) continue;
    // QASPER labels paragraphs, not PDF pages. Keep the full available prose.
    const paragraphs = [paper.abstract, ...paper.full_text.flatMap((section) => section.paragraphs)].filter(
      Boolean,
    );
    if (paragraphs.join('\n').length > 60000) continue;
    for (const qa of paper.qas) {
      const annotations = qa.answers.map((item) => item.answer);
      if (!annotations.length) continue;
      const absent = annotations.every((a) => a.unanswerable);
      if (!absent && !annotations.every((a) => !a.unanswerable && a.extractive_spans.length === 1)) continue;
      const references = annotations.flatMap((a) => a.extractive_spans.map((s) => s.trim())).filter(Boolean);
      const evidence = paragraphs.flatMap((p, i) =>
        annotations.some((a) => a.evidence.includes(p)) ? [i + 1] : [],
      );
      if (!absent && (!evidence.length || !references.some((s) => paragraphs.some((p) => p.includes(s)))))
        continue;
      const key = createHash('sha256')
        .update(seed + '|' + qa.question_id)
        .digest('hex');
      groups[absent ? 'absent' : 'span'].push({
        id: qa.question_id,
        key,
        paperID,
        paragraphs,
        question: qa.question,
        references,
        evidence,
      });
    }
  }
  const choose = (group, n) => group.sort((a, b) => a.key.localeCompare(b.key)).slice(0, n);
  return [...choose(groups.span, 32), ...choose(groups.absent, 16)];
}

async function main() {
  if (!process.argv[2]) throw new Error('Pass the path to qasper-test-v0.3.json.');
  const papers = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const diagnostic = select(papers);
  const cases = process.env.RAG_EVAL_SPLIT === 'holdout'
    ? select(papers, 'reader-v2-holdout', new Set(diagnostic.map(item => item.paperID)))
    : diagnostic;
  const browser = await chromium.launch({ channel: process.env.RAG_BROWSER_CHANNEL || 'chrome' });
  const rows = [];
  try {
    const page = await browser.newPage();
    // Instrument only the harness to inspect the exact retrieval order. The app's
    // ranker, inference and no-answer decision all run unchanged in its worker.
    await page.route('**/passage-worker.js', async (route) => {
      const response = await route.fetch();
      const body =
        (process.env.RAG_EVAL_WORKER ? fs.readFileSync(process.env.RAG_EVAL_WORKER, 'utf8') : await response.text()) +
        `
        const appRetrieve = retrieve;
        retrieve = (...args) => {
          const report = rows => { self.postMessage({kind:'ranking', ranks:rows.map(r => r.page)}); return rows; };
          const rows = appRetrieve(...args);
          return rows?.then ? rows.then(report) : report(rows);
        };`;
      await route.fulfill({ response, body });
    });
    // Isolate the evaluation document from hot reload. The worker and all model assets
    // still come from the requested deployment.
    await page.route('**/__reader_evaluation__', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><title>Reader evaluation</title>',
    }));
    await page.goto(new URL('/__reader_evaluation__', process.env.RAG_READER_URL || 'http://localhost:3000/reader').href);
    await page.evaluate(() => {
      window.qaWorker = new Worker('/passage-worker.js', { type: 'module' });
    });
    for (const item of cases) {
      const output = await page.evaluate(
        (payload) =>
          new Promise((resolve, reject) => {
            let ranks;
            const worker = window.qaWorker;
            const timeout = setTimeout(() => reject(new Error('Reader case timed out')), 90000);
            worker.onmessage = ({ data }) => {
              if (data.kind === 'ranking') ranks = data.ranks;
              if (data.kind === 'result') {
                clearTimeout(timeout);
                resolve({ result: data.result, ranks });
              }
              if (data.kind === 'error') {
                clearTimeout(timeout);
                reject(new Error(data.message));
              }
            };
            worker.onerror = () => {
              clearTimeout(timeout);
              reject(new Error('Worker failed'));
            };
            worker.postMessage(payload);
          }),
        { question: item.question, sources: [{ id: item.paperID, pages: item.paragraphs }] },
      );
      const answer = output.result?.answer || '';
      rows.push({
        id: item.id,
        paper: item.paperID,
        type: item.references.length ? 'span' : 'absent',
        question: item.question,
        answer,
        gold: item.references,
        exact: !!answer && item.references.some((s) => normalise(s) === normalise(answer)),
        f1: answer && item.references.length ? Math.max(...item.references.map((s) => f1(answer, s))) : 0,
        evidenceRetrieved: output.ranks.slice(0, 4).some((p) => item.evidence.includes(p)),
        evidenceSelected: item.evidence.includes(output.result?.page),
      });
    }
  } finally {
    await browser.close();
  }
  const span = rows.filter((r) => r.type === 'span'),
    absent = rows.filter((r) => r.type === 'absent');
  const totals = {
    questions: rows.length,
    papers: new Set(rows.map((r) => r.paper)).size,
    span: span.length,
    absent: absent.length,
    exact: span.filter((r) => r.exact).length,
    meanTokenF1: +(span.reduce((v, r) => v + r.f1, 0) / span.length).toFixed(3),
    evidenceAt4: span.filter((r) => r.evidenceRetrieved).length,
    selectedEvidence: span.filter((r) => r.evidenceSelected).length,
    exactWithEvidence: span.filter((r) => r.exact && r.evidenceSelected).length,
    answered: rows.filter((r) => r.answer).length,
    abstainedWhenAbsent: absent.filter((r) => !r.answer).length,
  };
  console.log(JSON.stringify(totals, null, 2));
  if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify({ totals, rows }, null, 2));
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});

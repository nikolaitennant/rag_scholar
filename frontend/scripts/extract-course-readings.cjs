// Reproduce the course evaluation with the same PDF importer used by readers.
const { createHash } = require('node:crypto');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');
const pilot = require('../../dev/fixtures/mit-course-pilot.json');

async function main() {
  const directory = process.argv[2];
  if (!directory) throw new Error('Supply an output directory for the PDFs and extracted text.');
  await mkdir(directory, { recursive: true });
  const reader = process.env.RAG_READER_URL || 'http://localhost:3000/reader';
  const browser = await chromium.launch({ channel: process.env.RAG_BROWSER_CHANNEL || 'chrome' });
  const files = {};
  try {
    for (const [id, source] of Object.entries(pilot.sources)) {
      const response = await fetch(source.pdf);
      if (!response.ok) throw new Error(source.name + ' download failed: ' + response.status);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (createHash('sha256').update(bytes).digest('hex') !== source.sha256)
        throw new Error('The original changed: ' + source.name);
      await writeFile(path.join(directory, id + '.pdf'), bytes);
      const page = await browser.newPage();
      try {
        await page.goto(reader);
        await page.getByLabel('Open a document', { exact: true }).setInputFiles({
          name: source.name + '.pdf', mimeType: 'application/pdf', buffer: bytes,
        });
        if (id === 'pack') {
          await expect(page.getByText(/24 pages or fewer/).first()).toBeVisible();
          console.log(source.name + ' · ' + source.pages + ' pages · upload limit displayed');
          continue;
        }
        await page.getByRole('button', { name: 'Read as text', exact: true }).click();
        const pages = [];
        for (let n = 1; n <= source.pages; n++) {
          if (n > 1) await page.getByRole('button', { name: 'Next page' }).click();
          await expect(page.getByText('Page ' + n + ' of ' + source.pages, { exact: true })).toBeVisible();
          pages.push(await page.locator('.reader-page-text').innerText());
        }
        files[id] = { id, name: source.name + '.pdf', mime: 'application/pdf', pages };
        console.log(source.name + ' · ' + pages.length + ' pages');
      } finally { await page.close(); }
    }
    await writeFile(path.join(directory, 'course-pages.json'), JSON.stringify(files));
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });

const { copyFile, mkdir } = require('node:fs/promises');
const path = require('node:path');

async function bundle() {
  const root = path.resolve(__dirname, '..');
  const output = path.join(root, 'public', 'reader-engine');
  await mkdir(output, { recursive: true });
  for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
    await copyFile(path.join(root, 'node_modules', 'pdfjs-dist', 'build', name), path.join(output, name));
  }
}
module.exports = { bundle };
if (require.main === module) bundle().catch(error => { console.error(error.message); process.exitCode = 1; });

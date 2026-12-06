const { createHash } = require('node:crypto');
const { copyFile, mkdir, readFile, rename, writeFile } = require('node:fs/promises');
const path = require('node:path');

const models = [
  { directory: 'model', upstream: 'onnx-community/mobilebert-uncased-squad-v2-ONNX', revision: 'a8d7291835b8b6481505577f2aa98db0d3a4f601',
    weightHash: 'a59cc2b740b9ad10299e3280bc9e7ef325a3fa98b9e39f1d9a8ebfb9d2384083' },
  { directory: 'sentence-encoder', upstream: 'Xenova/all-MiniLM-L6-v2', revision: '751bff37182d3f1213fa05d7196b954e230abad9',
    weightHash: 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1' },
  { directory: 'research-reader', upstream: 'onnx-community/tinyroberta-squad2-ONNX', revision: '7c9f69b7e6228375169a4553bcfa6639152e3a69',
    weightHash: '4db70e7a019e32bf652fb9d30a5c24d18b6949fae2f1dd00d9fe6d43052b77cd' },
];
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'public', 'reader-engine');

async function bundle() {
  await mkdir(out, { recursive: true });
  const libraries = {
    '@huggingface/transformers/dist': ['transformers.min.js', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'],
    'pdfjs-dist/build': ['pdf.min.mjs', 'pdf.worker.min.mjs'],
  };
  for (const [folder, files] of Object.entries(libraries)) {
    for (const file of files) await copyFile(path.join(root, 'node_modules', folder, file), path.join(out, file));
  }
  await Promise.all(models.map(bundleModel));
}

async function bundleModel({ directory, upstream, revision, weightHash }) {
  const modelDir = path.join(out, directory);
  await mkdir(path.join(modelDir, 'onnx'), { recursive: true });
  await Promise.all(['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'onnx/model_int8.onnx'].map(async name => {
    const target = path.join(modelDir, name);
    const valid = data => name.endsWith('.onnx')
      ? createHash('sha256').update(data).digest('hex') === weightHash
      : Object.keys(JSON.parse(data)).length > 0;
    try { if (valid(await readFile(target))) return; } catch {}
    const url = 'https://huggingface.co/' + upstream + '/resolve/' + revision + '/' + name;
    const response = await fetch(url);
    if (!response.ok) throw new Error('Model download failed for ' + name + ' (' + response.status + ')');
    const data = Buffer.from(await response.arrayBuffer());
    if (!valid(data)) throw new Error('Invalid model asset ' + name);
    const temporary = target + '.' + process.pid + '.tmp';
    await writeFile(temporary, data);
    await rename(temporary, target);
  }));
}
bundle().catch(error => { console.error(error.message); process.exitCode = 1; });

import { StudyError } from './library.js';

export const embeddingModel = 'text-embedding-3-small';
export const dimensions = 256;
// Change this whenever the provider, chunk boundaries or vector encoding changes.
export const indexVersion = 'te3s-256-page145-115-char1500-i8-v1';
const utf8 = new TextEncoder();
const unavailable = () => new StudyError(503, 'Semantic search is temporarily unavailable. Please try again shortly.');

export async function embed(input, env, budget, request = fetch) {
  if (!input.length || input.length > 128 || input.some(text => typeof text !== 'string' || !text.trim()))
    throw new StudyError(422, 'The selected reading has no searchable passage.');
  const bytes = input.reduce((sum, text) => sum + utf8.encode(text).length + 8, 0);
  if (bytes > 100000) throw new StudyError(422, 'This search batch is too large.');
  // $0.02 per million tokens. UTF-8 byte lengths give a conservative pre-call reservation.
  const reservation = await budget.embedding(Math.ceil(bytes / 50));
  if (!reservation) throw new StudyError(429, 'The shared search allowance has been reached. Your saved readings are still available.', 'embedding_limit');
  let response;
  try {
    response = await request('https://api.openai.com/v1/embeddings', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.OPENAI_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: embeddingModel, dimensions, input, encoding_format: 'float' }),
      signal: AbortSignal.timeout(30000),
    });
  } catch { throw unavailable(); }
  if (!response.ok) throw new StudyError(response.status === 429 ? 429 : 503,
    response.status === 401 || response.status === 403 ? 'The provider has not enabled embeddings for the study service.' : unavailable().message);
  const result = await response.json();
  if (Number.isSafeInteger(result.usage?.total_tokens) && result.usage.total_tokens >= 0)
    await budget.settle(reservation, Math.ceil(result.usage.total_tokens / 50));
  if (result.model !== embeddingModel || result.data?.length !== input.length) throw unavailable();
  const vectors = Array(input.length);
  for (const { index, embedding } of result.data) {
    if (!Number.isInteger(index) || index < 0 || index >= input.length || vectors[index] ||
        !Array.isArray(embedding) || embedding.length !== dimensions || !embedding.every(Number.isFinite) ||
        !embedding.some(x => x !== 0)) throw unavailable();
    vectors[index] = embedding;
  }
  return vectors;
}

// Unit vectors keep full-library cosine search cheap at the pilot's twelve-file limit.
// The persisted copy uses one signed byte per dimension with a per-vector scale.
function unitVector(values) {
  const norm = Math.hypot(...values);
  return norm ? Float32Array.from(values, v => v / norm) : null;
}

function restore(rows, index) {
  if (index?.version !== indexVersion || typeof index.bytes !== 'string' ||
      index.bytes.length !== 4 * Math.ceil(rows.length * dimensions / 3)) return false;
  let raw;
  try { raw = atob(index.bytes); } catch { return false; }
  if (raw.length !== rows.length * dimensions) return false;
  for (let i = 0; i < rows.length; i++) {
    const start = i * dimensions;
    const bytes = Int8Array.from(raw.slice(start, start + dimensions), c => c.charCodeAt(0));
    rows[i].vector = unitVector(bytes);
    if (!rows[i].vector) return false;
  }
  return true;
}

export async function indexPassages(library, generate) {
  if (!library.windows.length) throw new StudyError(422, 'This reading has no searchable passages.');
  const groups = new Map();
  for (const row of library.windows) {
    if (!groups.has(row.file)) groups.set(row.file, []);
    groups.get(row.file).push(row);
  }
  const missing = [];
  let cachedPassages = 0;
  for (const [file, rows] of groups) {
    if (rows.length > 384) throw new StudyError(422, 'This reading has too many passages for the pilot. Split it into smaller files.');
    if (restore(rows, file.index)) cachedPassages += rows.length;
    else missing.push({ file, rows, packed: [] });
  }
  let batch = [], bytes = 0;
  async function flush() {
    if (!batch.length) return;
    const vectors = await generate(batch.map(({ row }) => row.text));
    const complete = [];
    batch.forEach(({ row, group }, i) => {
      const vector = vectors[i];
      const peak = Math.max(...vector.map(Math.abs));
      const packed = Int8Array.from(vector, x => Math.round(127 * x / peak));
      group.packed.push(String.fromCharCode(...new Uint8Array(packed.buffer)));
      row.vector = unitVector(packed);
      if (group.packed.length === group.rows.length && group.file.saveIndex) complete.push(group);
    });
    // A later batch can fail. Only checkpoint complete files so a retry can reuse them.
    for (const { file, packed } of complete) await file.saveIndex(indexVersion, btoa(packed.join('')));
    batch = [];
    bytes = 0;
  }
  for (const group of missing) {
    for (const row of group.rows) {
      const size = utf8.encode(row.text).length + 8;
      if (batch.length >= 128 || bytes + size > 96000) await flush();
      batch.push({ row, group });
      bytes += size;
    }
  }
  await flush();
  return { model: embeddingModel, dimensions, passages: library.windows.length, cachedPassages };
}

export function queryEmbeddings(generate) {
  const cache = new Map();
  return async queries => {
    const missing = [...new Set(queries.filter(q => q.trim() && !cache.has(q)))];
    if (missing.length) {
      const vectors = await generate(missing);
      missing.forEach((q, i) => cache.set(q, unitVector(vectors[i])));
    }
    return queries.map(q => cache.get(q));
  };
}

// Use the reader's Firebase token so Firestore applies the same ownership rules as the clients.
const project = 'ragscholarai';
const root = 'https://firestore.googleapis.com/v1/projects/' + project + '/databases/(default)/documents';

export class StudyError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function loadClass(uid, token, classId, sessionId, sourceId, request = fetch, withIndex = false) {
  const userPath = encodeURIComponent(uid);
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const stateResponse = await request(root + '/studyWorkspaces/' + userPath + '?mask.fieldPaths=state', { headers });
  if (!stateResponse.ok && stateResponse.status !== 404)
    throw new StudyError(503, 'Could not open your workspace. Please try again.');
  const raw = stateResponse.ok ? (await stateResponse.json()).fields?.state?.stringValue : null;
  const state = raw ? JSON.parse(raw) : {};
  const course = (state.classes || []).find(row => row.id === classId);
  if (classId && !course) throw new StudyError(404, 'This class is no longer in your workspace.');
  const chat = sessionId && (state.sessions || []).find(row => row.id === sessionId);
  if (sessionId && (!chat || (chat.class_id ?? null) !== classId))
    throw new StudyError(409, 'Reopen this conversation in its original class.');
  const history = (chat?.messages || []).filter(row => row.role === 'user' || row.role === 'assistant')
    .slice(-8).map(row => ({ role: row.role, text: String(row.content).slice(0, 1000) }));
  const allowed = course ? new Set(course.documents || []) : null;
  if (sourceId && allowed && !allowed.has(sourceId))
    throw new StudyError(404, 'This document is no longer in your workspace.');

  async function readSources(fields, ids) {
    const query = { from: [{ collectionId: 'sources' }], limit: 12,
      select: { fields: fields.map(fieldPath => ({ fieldPath })) } };
    if (ids) query.where = { fieldFilter: { field: { fieldPath: 'sourceKey' }, op: 'IN',
      value: { arrayValue: { values: ids.map(stringValue => ({ stringValue })) } } } };
    const response = await request(root + '/readerNotebooks/' + userPath + ':runQuery', {
      method: 'POST', headers, body: JSON.stringify({ structuredQuery: query }),
    });
    if (!response.ok) throw new StudyError(503, 'Could not load the class readings. Please try again.');
    return response.json();
  }

  let ids = sourceId ? [sourceId] : allowed && [...allowed];
  // An older class may still list deleted readings. Intersect its IDs with the twelve
  // occupied slots before requesting text so even a stale class stays within one query.
  if (ids && ids.length > 12) {
    const metadata = await readSources(['sourceKey'], null);
    ids = metadata.map(row => row.document?.fields?.sourceKey?.stringValue).filter(id => allowed.has(id));
  }
  if (ids && !ids.length) return { files: [], history, name: course.name };
  const fields = ['sourceKey', 'name', 'mime', 'text'];
  if (withIndex) fields.push('vectorIndex');
  const rows = await readSources(fields, ids);
  const files = [];
  for (const row of rows) {
    const f = row.document?.fields;
    const id = f?.sourceKey?.stringValue;
    if (!id || (allowed && !allowed.has(id)) || (sourceId && id !== sourceId)) continue;
    const file = { id, name: f.name.stringValue, mime: f.mime.stringValue, pages: f.text.stringValue.split('\f') };
    if (withIndex) {
      const stored = f.vectorIndex?.mapValue?.fields;
      file.index = stored && { version: stored.version?.stringValue, bytes: stored.bytes?.bytesValue };
      const slot = row.document.name?.split('/').pop();
      const revision = row.document.updateTime;
      if (/^(?:[1-9]|1[0-2])$/.test(slot) && revision) {
        file.saveIndex = async (version, bytes) => {
          const params = new URLSearchParams({ 'updateMask.fieldPaths': 'vectorIndex', 'currentDocument.updateTime': revision,
            'mask.fieldPaths': 'sourceKey' });
          const result = await request(root + '/readerNotebooks/' + userPath + '/sources/' + slot + '?' + params, {
            method: 'PATCH', headers, body: JSON.stringify({ fields: { vectorIndex: { mapValue: {
              fields: { version: { stringValue: version }, bytes: { bytesValue: bytes } },
            } } } }),
          });
          if (!result.ok) {
            // Another request may have completed indexing or changed the file after our read.
            const status = (await result.json().catch(() => ({}))).error?.status;
            if (status === 'FAILED_PRECONDITION' || status === 'NOT_FOUND' || status === 'ABORTED') return false;
            throw new StudyError(503, 'Could not save the search index for this reading. Please try again.');
          }
          return true;
        };
      }
    }
    files.push(file);
  }
  if (sourceId && !files.length) throw new StudyError(404, 'This document is no longer in your workspace.');
  return { files, history, name: course?.name || 'My library' };
}

const stop = new Set('a an the of in to and for as is are on at be did do does it how why what which who with was were can could you from this that they their study paper'.split(' '));
function words(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(s => !stop.has(s)).map(s => s.length > 5 ? s.replace(/(?:es|s)$/u, '') : s);
}

// Windows never cross a page. Citations are resolved against this immutable, per-request inventory.
export function makeLibrary(files) {
  const windows = [];
  const documents = [];
  for (const [i, file] of files.entries()) {
    const document = 'D' + (i + 1);
    documents.push({ id: document, name: file.name, pages: file.pages.length });
    for (const [p, page] of file.pages.entries()) {
      const tokens = [...page.matchAll(/\S+/gu)];
      for (let start = 0; start < tokens.length; start += 115) {
        const last = tokens[Math.min(start + 144, tokens.length - 1)];
        const offset = tokens[start].index;
        const text = page.slice(offset, last.index + last[0].length);
        // Enormous unbroken words must not bypass the model-input or tool-output limit.
        for (let pos = 0; pos < text.length; pos += 1500) {
          const id = document + '.' + (p + 1) + '.' + (start + 1) + (pos ? '.' + pos : '');
          const excerpt = text.slice(pos, pos + 1500);
          if (!excerpt.trim()) continue;
          const frequencies = new Map();
          for (const word of words(file.name + ' ' + excerpt)) frequencies.set(word, (frequencies.get(word) ?? 0) + 1);
          const entry = { id, document, page: p + 1, text: excerpt, file, frequencies };
          windows.push(entry);
        }
        if (start + 145 >= tokens.length) break;
      }
    }
  }
  function search(query, document = '', limit = 6, vector) {
    const candidates = windows.filter(row => !document || row.document === document);
    const terms = [...new Set(words(query))];
    const scored = candidates.map((row) => ({ row, score: 0 }));
    for (const term of terms) {
      const counts = scored.map(x => x.row.frequencies.get(term) ?? 0);
      const df = counts.filter(Boolean).length;
      const idf = Math.log(1 + (candidates.length - df + 0.5) / (df + 0.5));
      scored.forEach((item, i) => { item.score += idf * (counts[i] * 2.2) / (counts[i] + 1.2); });
    }
    const lexical = scored.filter(x => x.score > 0).sort((a, b) => b.score - a.score).map(x => x.row);
    if (!vector) return lexical.slice(0, limit);
    const semantic = [];
    for (const row of candidates) {
      if (!row.vector) continue;
      let dot = 0;
      for (let i = 0; i < vector.length; i++) dot += vector[i] * row.vector[i];
      semantic.push({ row, similarity: dot });
    }
    semantic.sort((a, b) => b.similarity - a.similarity);
    // Reciprocal-rank fusion keeps an exact identifier and a paraphrase competitive
    // without treating cosine similarity and term-frequency weights as the same scale.
    const scores = new Map();
    for (const list of [semantic.map(hit => hit.row), lexical]) {
      list.slice(0, 32).forEach((row, i) => scores.set(row, (scores.get(row) || 0) + 1 / (20 + i + 1)));
    }
    return [...scores.keys()].sort((a, b) => scores.get(b) - scores.get(a)).slice(0, limit);
  }
  function seed(question, vector) {
    if (windows.length <= 10 && windows.reduce((n, w) => n + w.text.length, 0) <= 10000)
      return vector ? search(question, '', windows.length, vector) : windows;
    // Treat an explicit title as a document reference. Repeating title terms in the
    // passage query otherwise rewards every paragraph of the file equally.
    const tokens = text => (text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).join(' ');
    let topic = ' ' + tokens(question) + ' ';
    const named = [];
    if (documents.length > 1) {
      const matchedTitles = new Set();
      const titles = documents.map(doc => ({ doc, title: tokens(doc.name.replace(/\.(pdf|docx|txt|md)$/i, '')) }))
        .sort((a, b) => b.title.length - a.title.length);
      for (const { doc, title } of titles) {
        if (matchedTitles.has(title)) { named.push(doc); continue; }
        if (!title || !topic.includes(' ' + title + ' ')) continue;
        const full = tokens(doc.name);
        const usedFilename = full !== title && topic.includes(' ' + full + ' ');
        const directed = topic.includes(' in ' + title + ' ') || topic.includes(' from ' + title + ' ');
        if (!title.includes(' ') && !directed && !usedFilename) continue;
        matchedTitles.add(title);
        named.push(doc);
        topic = topic.replaceAll(' ' + (usedFilename ? full : title) + ' ', ' ');
      }
    }
    if (named.length) {
      const pools = named.map(doc => {
        const hits = search(topic, doc.id, 6, vector);
        return hits.length ? hits : windows.filter(w => w.document === doc.id).slice(0, 2);
      });
      const preferred = [];
      for (let rank = 0; rank < 6 && preferred.length < 6; rank++) {
        for (const pool of pools) if (pool[rank]) preferred.push(pool[rank]);
      }
      return [...new Set([...preferred.slice(0, 6), ...search(topic, '', 8, vector)])].slice(0, 8);
    }
    const ranked = search(question, '', 8, vector);
    const first = documents.map(d => search(question, d.id, 1, vector)[0] || windows.find(w => w.document === d.id)).filter(Boolean);
    // Cover distinct readings as well as high-ranking passages for an initial comparison.
    return [...new Set([...ranked.slice(0, 3), ...first, ...ranked])].slice(0, 8);
  }
  function neighbours(id) {
    const index = windows.findIndex(w => w.id === id);
    if (index < 0) return [];
    const target = windows[index];
    return windows.slice(Math.max(0, index - 1), index + 2).filter(w => w.document === target.document);
  }
  function page(document, number) {
    return windows.filter(row => row.document === document && row.page === number).slice(0, 4);
  }
  return { documents, windows, search, seed, neighbours, page };
}

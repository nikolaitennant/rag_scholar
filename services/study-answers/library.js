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

export async function loadClass(uid, token, classId, sessionId, sourceId, request = fetch, withIndex = false, separateTurns = false) {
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
  if (sessionId && ((!chat && !separateTurns) || (chat && (chat.class_id ?? null) !== classId)))
    throw new StudyError(409, 'Reopen this conversation in its original class.');
  const history = (chat?.messages || []).filter(row => row.role === 'user' || row.role === 'assistant')
    .slice(-8).map(row => ({ role: row.role, text: String(row.content).slice(0, 1000), at: row.timestamp }));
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
  if (ids && !ids.length) return { files: [], history, name: course.name, legacy: chat };
  const fields = ['sourceKey', 'name', 'mime', 'text', 'firstPage', 'totalPages'];
  if (withIndex) fields.push('vectorIndex');
  const rows = await readSources(fields, ids);
  const files = [];
  for (const row of rows) {
    const f = row.document?.fields;
    const id = f?.sourceKey?.stringValue;
    if (!id || (allowed && !allowed.has(id)) || (sourceId && id !== sourceId)) continue;
    const file = { id, name: f.name.stringValue, mime: f.mime.stringValue, pages: f.text.stringValue.split('\f'), firstPage: Number(f.firstPage?.integerValue) || 1, totalPages: Number(f.totalPages?.integerValue) || undefined };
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
  return { files, history, legacy: chat, name: course?.name || 'My library' };
}

const stop = new Set('a an the of in to and for as is are on at be did do does it how why what which who with was were can could you from this that they their study paper'.split(' '));
function words(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(s => !stop.has(s)).map(s => s.length > 5 ? s.replace(/(?:es|s)$/u, '') : s);
}

// Give the reader a verbatim window around the strongest local cluster of query terms.
export function passageExcerpt(text, question, limit = 260) {
  const source = text.trim();
  if (source.length <= limit) return source;
  const terms = new Set(words(question));
  const tokens = [...source.matchAll(/\S+/gu)];
  const hits = tokens.flatMap((token, index) => {
    const matches = words(token[0]).filter(term => terms.has(term));
    return matches.length ? [{ index, position: token.index, matches }] : [];
  });
  let best = null, bestScore = 0;
  for (let i = 0; i < hits.length; i++) {
    const vocabulary = new Set();
    let j = i;
    while (j < hits.length && hits[j].position - hits[i].position < limit / 2) {
      for (const term of hits[j].matches) vocabulary.add(term);
      j++;
    }
    const score = vocabulary.size;
    if (score > bestScore) { bestScore = score; best = hits[i]; }
  }
  let start = best?.index || 0;
  if (best) {
    while (start > 0 && best.position - tokens[start - 1].index < limit / 3
      && !/[.!?][”"’']?$/u.test(tokens[start - 1][0])) start--;
  }
  const offset = tokens[start]?.index || 0;
  const end = tokens.find(token => token.index > offset && token.index + token[0].length > offset + limit);
  return source.slice(offset, Math.min(offset + limit, end?.index ?? source.length)).trimEnd();
}

// Page numbers refer to the file as uploaded, just like open_page and the PDF viewer.
function requestedPages(question, count) {
  const pages = new Set();
  let found = false;
  for (const match of question.matchAll(/\b(?:pages?\b|pp?\.)\s*(\d{1,4})(?:\s*([-–—]|to|through|and|,)\s*(\d{1,4}))?/giu)) {
    found = true;
    const first = Number(match[1]), last = Number(match[3] || first);
    if (match[2] === 'and' || match[2] === ',') {
      for (const n of [first, last]) if (n >= 1 && n <= count) pages.add(n);
    } else {
      for (let n = Math.max(1, first); n <= Math.min(count, last); n++) pages.add(n);
    }
  }
  return found ? pages : null;
}

function readingScope(documents, currentQuestion) {
  // Treat an explicit title as a document reference. Repeating title terms in the
  // passage query otherwise rewards every paragraph of the file equally.
  const tokens = text => (text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).join(' ');
  let topic = ' ' + tokens(currentQuestion) + ' ';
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
      const directed = topic.includes(' in ' + title + ' ') || topic.includes(' from ' + title + ' ') || topic.includes(' of ' + title + ' ');
      if (!title.includes(' ') && !directed && !usedFilename) continue;
      matchedTitles.add(title);
      named.push(doc);
      topic = topic.replaceAll(' ' + (usedFilename ? full : title) + ' ', ' ');
    }
  }
  const target = documents.length === 1 ? documents[0] : named.length === 1 ? named[0] : null;
  return { named, target, topic };
}

// A page with no searchable words is a known limitation of the import.
export function unavailablePages(files, question) {
  if (!/\b(?:pages?\b|pp?\.)\s*\d/iu.test(question)) return null;
  const { target } = readingScope(files, question);
  if (!target || target.mime !== 'application/pdf') return null;
  const requested = requestedPages(question, 9999);
  if (!requested?.size) return null;
  const pages = [...requested];
  const first = target.firstPage || 1, last = target.pages.length;
  const included = pages.filter(page => page >= first && page <= last);
  if (included.some(page => target.pages[page - 1].trim())) return null;
  const parts = [];
  if (included.length) {
    const subject = included.length === 1 ? 'Page ' + included[0] + ' has' : 'The requested pages in this selection have';
    parts.push(subject + ' no searchable text in ' + target.name + '. Open the original PDF to read ' + (included.length === 1 ? 'that page.' : 'those pages.'));
  }
  if (included.length < pages.length) {
    const total = target.totalPages || last;
    if (pages.some(page => page > total)) parts.push(target.name + ' has ' + total + (total === 1 ? ' page.' : ' pages.'));
    if (pages.some(page => page <= total && (page < first || page > last))) {
      parts.push('The searchable selection from ' + target.name + ' covers pages ' + first + '–' + last + '. Choose another range from the original PDF to study those pages.');
    }
  }
  return parts.join(' ') || null;
}

// Windows never cross a page. Citations are resolved against this immutable, per-request inventory.
export function makeLibrary(files) {
  const windows = [];
  const documents = [];
  for (const [i, file] of files.entries()) {
    const document = 'D' + (i + 1);
    const first = file.firstPage || 1;
    const missing = file.pages.flatMap((text, index) => index + 1 >= first && !text.trim() ? [index + 1] : []);
    documents.push({ id: document, name: file.name, pages: file.totalPages || file.pages.length,
      ...(first > 1 || (file.totalPages && file.totalPages !== file.pages.length) ? { studyRange: [first, file.pages.length] } : {}),
      ...(missing.length ? { pagesWithoutText: missing } : {}) });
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
  function search(query, document = '', limit = 6, vector, pages) {
    const candidates = windows.filter(row => (!document || row.document === document) && (!pages || pages.has(row.page)));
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
  function seed(question, vector, { currentQuestion = question, keywordOnly = false } = {}) {
    const { named, target, topic } = readingScope(documents, currentQuestion);
    const pages = target && requestedPages(currentQuestion, target.pages);
    if (pages) {
      const scope = windows.filter(row => row.document === target.id && pages.has(row.page));
      const ranked = search(topic, target.id, scope.length, vector, pages);
      const available = [...new Set([...ranked, ...scope])];
      const firstOnEachPage = [...pages].map(p => available.find(row => row.page === p)).filter(Boolean);
      return [...new Set([...firstOnEachPage, ...available])].slice(0, 8);
    }
    if (keywordOnly) return search(question, named.length === 1 ? named[0].id : '', 6);
    if (windows.length <= 10 && windows.reduce((n, w) => n + w.text.length, 0) <= 10000)
      return vector ? search(question, '', windows.length, vector) : windows;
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
    if (ranked.length) return ranked;
    // A vocabulary-free request such as “summarise” can still start from each reading.
    return documents.map(doc => windows.find(row => row.document === doc.id)).filter(Boolean).slice(0, 8);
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

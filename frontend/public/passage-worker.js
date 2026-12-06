let runtime, reader, encoder;
const vectors = new Map();
const stopWords = new Set('a an and are as at be by can did do does for from had has have how i in is it its of on or that the their there these this to was were what when where which who why with would'.split(' '));

function terms(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .filter(word => !stopWords.has(word))
    .map(word => word.length > 4 && /[^s]s$/.test(word) ? word.slice(0, -1) : word);
}

function passages(sources) {
  const entries = [];
  for (const { id, pages } of sources) {
    pages.forEach((page, i) => {
      // Split before numbered section headings; keep the heading for search,
      // but only the body can supply an answer. All offsets refer to the original page.
      const headings = [...page.matchAll(/^(?:\d{1,2}(?:\.\d{1,2})*)[ \t]+([A-Z][^\n.!?;:]{1,78})[ \t]*$/gm)];
      const sections = [{ start: 0, end: headings[0]?.index ?? page.length, title: '' }];
      headings.forEach((h, n) => sections.push({ start: h.index + h[0].length, end: headings[n + 1]?.index ?? page.length, title: h[1].trim() }));
      for (const section of sections) {
        const body = page.slice(section.start, section.end);
        const words = [...body.matchAll(/\S+/g)];
        for (let first = 0; first < words.length; first += 70) {
          const start = words[first].index;
          const last = words[Math.min(first + 95, words.length - 1)];
          const text = body.slice(start, last.index + last[0].length);
          const searchText = section.title ? section.title + '. ' + text : text;
          entries.push({ sourceId: id, page: i + 1, pageOffset: section.start + start, text, searchText, tokens: terms(searchText) });
          if (first + 96 >= words.length) break;
        }
      }
    });
  }
  return entries;
}

function engine() {
  if (!runtime) runtime = import('/reader-engine/transformers.min.js').then(mod => {
    mod.env.allowRemoteModels = false;
    mod.env.allowLocalModels = true;
    mod.env.localModelPath = '/reader-engine/';
    mod.env.backends.onnx.wasm.numThreads = 1;
    mod.env.backends.onnx.wasm.proxy = false;
    mod.env.backends.onnx.wasm.wasmPaths = '/reader-engine/';
    return mod;
  }).catch(error => { runtime = undefined; throw error; });
  return runtime;
}

async function semanticScores(question, entries) {
  if (!encoder) encoder = engine().then(mod => mod.pipeline('feature-extraction', 'sentence-encoder', { device: 'wasm', dtype: 'int8' }))
    .catch(error => { encoder = undefined; throw error; });
  const extract = await encoder;
  const settings = { pooling: 'mean', normalize: true, truncation: true, max_length: 256 };
  const missing = [...new Set(entries.map(item => item.searchText))].filter(t => !vectors.has(t));
  // The cache belongs to this account's worker and is discarded on sign-out.
  const active = new Set(entries.map(item => item.searchText));
  for (const key of vectors.keys()) if (!active.has(key)) vectors.delete(key);
  for (let i = 0; i < missing.length; i += 6) {
    const batch = missing.slice(i, i + 6);
    const embedding = await extract(batch, settings);
    const width = embedding.dims[1];
    batch.forEach((text, j) => vectors.set(text, embedding.data.slice(j * width, (j + 1) * width)));
    embedding.dispose();
  }
  const query = await extract(question, settings);
  const result = entries.map(item => vectors.get(item.searchText).reduce((sum, v, i) => sum + v * query.data[i], 0));
  query.dispose();
  return result;
}

async function retrieve(question, sources) {
  const entries = passages(sources);
  if (!entries.length) return [];
  const wanted = [...new Set(terms(question))];
  const meanLength = entries.reduce((sum, item) => sum + item.tokens.length, 0) / entries.length || 1;
  const weights = wanted.map(word => {
    const seen = entries.filter(item => item.tokens.includes(word)).length;
    return Math.log(1 + (entries.length - seen + 0.5) / (seen + 0.5));
  });
  const ranked = entries.map((item, index) => {
    let lexical = 0;
    wanted.forEach((word, i) => {
      const count = item.tokens.filter(t => t === word).length;
      lexical += weights[i] * count * 2.2 / (count + 1.2 * (0.25 + 0.75 * item.tokens.length / meanLength));
    });
    return { ...item, index, lexical, semantic: 0, rank: lexical };
  });
  if (entries.length > 4) {
    self.postMessage({ kind: 'status', message: 'Finding passages by wording and meaning…' });
    // Reciprocal ranks let the two different scoring scales contribute comparably.
    const similarities = await semanticScores(question, entries);
    ranked.forEach(item => { item.semantic = similarities[item.index]; item.rank = 0; });
    for (const key of ['lexical', 'semantic']) {
      const positive = ranked.filter(item => item[key] > (key === 'semantic' ? 0.2 : 0)).sort((a, b) => b[key] - a[key]);
      positive.forEach((item, i) => { item.rank += 1 / (12 + i); });
    }
  }
  return ranked.filter(r => r.rank > 0).sort((a, b) => b.rank - a.rank).slice(0, 7);
}

function literalSpan(excerpt, guess) {
  const words = guess.match(/[\p{L}\p{N}]+|[^\w\s]/gu) || [];
  if (!words.length || words.length > 42) return null;
  const pattern = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
  const result = new RegExp('(?<![\\p{L}\\p{N}])' + pattern + '(?![\\p{L}\\p{N}])', 'iu').exec(excerpt);
  if (!result) return null;
  let answer = result[0];
  const next = excerpt[result.index + answer.length];
  if (next === ')' && (answer.match(/\(/g) || []).length > (answer.match(/\)/g) || []).length) answer += next;
  return { answer, offset: result.index };
}

function followUpQuestion(question, previous) {
  if (!previous) return question;
  const focus = /^(?:and\s+)?(?:what|how) about\s+(.+?)[?!.]*$/i.exec(question.trim())?.[1];
  if (!focus) return question;
  const prior = previous.replace(/[?!.]+$/, '');
  const words = focus.match(/[\p{L}\p{N}]+/gu) || [];
  const last = words.at(-1);
  // For "what about the other model?" keep the original question's intent
  // and replace its noun phrase. Otherwise preserve both turns as context.
  if (last && last.length > 2) {
    const phrase = new RegExp('\\b(?:the|a|an|our|their)\\s+(?:[\\w-]+\\s+){0,2}' + last + '\\b', 'i');
    if (phrase.test(prior)) return prior.replace(phrase, focus) + '?';
  }
  return prior + '? Specifically, ' + focus + '?';
}

async function readCandidate(question, item, tokenizer, model) {
  const input = tokenizer(question, { text_pair: item.text, truncation: true, max_length: 512 });
  const output = await model(input);
  const ids = Array.from(input.input_ids.data, Number);
  const first = ids.indexOf(tokenizer.sep_token_id) + 1;
  const last = ids.lastIndexOf(tokenizer.sep_token_id);
  const starts = output.start_logits.data, ends = output.end_logits.data;
  const noAnswer = starts[0] + ends[0];
  let bestA, bestB, score = 3;
  for (let a = first; first && a < last; a++) {
    for (let b = a; b < Math.min(last, a + 32); b++) {
      const margin = starts[a] + ends[b] - noAnswer;
      if (margin > score) { bestA = a; bestB = b; score = margin; }
    }
  }
  for (const tensor of Object.values(output)) tensor.dispose();
  for (const tensor of Object.values(input)) tensor.dispose();
  if (bestA === undefined) return null;
  const decoded = tokenizer.decode(ids.slice(bestA, bestB + 1), { skip_special_tokens: true });
  const span = literalSpan(item.text, decoded);
  return span && { ...span, quote: item.text, sourceId: item.sourceId, page: item.page, pageOffset: item.pageOffset, score };
}

self.onmessage = async ({ data }) => {
  try {
    const question = followUpQuestion(data.question, data.previous);
    const candidates = await retrieve(question, data.sources);
    let result = null;
    if (candidates.length) {
      self.postMessage({ kind: 'status', message: 'Checking the passages for an answer…' });
      if (!reader) reader = engine().then(mod => Promise.all([
        mod.AutoTokenizer.from_pretrained('model'),
        mod.AutoModelForQuestionAnswering.from_pretrained('model', { device: 'wasm', dtype: 'int8' }),
      ])).catch(error => { reader = undefined; throw error; });
      const [tokenizer, model] = await reader;
      for (const [i, item] of candidates.entries()) {
        if (i >= 4 && result) break;
        const span = await readCandidate(question, item, tokenizer, model);
        if (span && (!result || span.score > result.score)) result = span;
      }
    }
    const first = candidates[0];
    const related = !result && first ? { sourceId: first.sourceId, page: first.page, quote: first.text, pageOffset: first.pageOffset } : null;
    self.postMessage({ kind: 'result', result, related, query: question });
  } catch {
    self.postMessage({ kind: 'error', message: 'The reading model could not finish. Check your connection and try again.' });
  }
};

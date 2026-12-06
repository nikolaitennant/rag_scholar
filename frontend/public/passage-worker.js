let modelPromise;
const stop = new Set('a an and are as at be by can did do does for from had has have how i in is it its of on or that the there this to was were what when where which who why with would'.split(' '));

function terms(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(word => !stop.has(word));
}

function passages(sources) {
  const entries = [];
  for (const source of sources) {
    source.pages.forEach((page, index) => {
      const words = Array.from(page.matchAll(/\S+/g));
      for (let start = 0; start < words.length; start += 56) {
        const first = words[start];
        const last = words[Math.min(start + 79, words.length - 1)];
        const text = page.slice(first.index, last.index + last[0].length);
        entries.push({ sourceId: source.id, page: index + 1, text, tokens: terms(text) });
        if (start + 80 >= words.length) break;
      }
    });
  }
  return entries;
}

function retrieve(question, sources) {
  const entries = passages(sources);
  const wanted = [...new Set(terms(question))];
  const average = entries.reduce((sum, item) => sum + item.tokens.length, 0) / entries.length || 1;
  const weights = wanted.map(word => {
    const count = entries.filter(item => item.tokens.includes(word)).length;
    return Math.log(1 + (entries.length - count + 0.5) / (count + 0.5));
  });
  return entries.map(item => {
    let rank = 0;
    for (const [i, word] of wanted.entries()) {
      const count = item.tokens.filter(token => token === word).length;
      rank += weights[i] * count * 2.2 / (count + 1.2 * (0.25 + 0.75 * item.tokens.length / average));
    }
    return { ...item, rank };
  }).filter(item => item.rank > 0).sort((a, b) => b.rank - a.rank).slice(0, 4);
}

async function getModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      const { env, AutoTokenizer, AutoModelForQuestionAnswering } = await import('/reader-engine/transformers.min.js');
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = '/reader-engine/';
      env.backends.onnx.wasm.numThreads = 1;
      env.backends.onnx.wasm.proxy = false;
      env.backends.onnx.wasm.wasmPaths = '/reader-engine/';
      return Promise.all([
        AutoTokenizer.from_pretrained('model'),
        AutoModelForQuestionAnswering.from_pretrained('model', { device: 'wasm', dtype: 'int8' }),
      ]);
    })().catch(error => { modelPromise = undefined; throw error; });
  }
  return modelPromise;
}

function literalSpan(excerpt, guess) {
  const words = guess.match(/[\p{L}\p{N}]+|[^\w\s]/gu) || [];
  if (!words.length || words.length > 40) return null;
  const pattern = words.map(word => word.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&')).join('\\s*');
  const result = excerpt.match(new RegExp(pattern, 'iu'));
  return result ? { answer: result[0], offset: result.index } : null;
}

async function answer(question, sources) {
  const candidates = retrieve(question, sources);
  if (!candidates.length) return null;
  self.postMessage({ kind: 'status', message: 'Opening the reading model…' });
  const [tokenizer, model] = await getModel();
  self.postMessage({ kind: 'status', message: 'Checking passages against your question…' });
  let best = null;
  for (const { text, sourceId, page } of candidates) {
    const inputs = tokenizer(question, { text_pair: text, truncation: true, max_length: 512 });
    const { start_logits, end_logits } = await model(inputs);
    const ids = Array.from(inputs.input_ids.data, Number);
    const first = ids.indexOf(tokenizer.sep_token_id) + 1;
    const last = ids.lastIndexOf(tokenizer.sep_token_id);
    if (!first || first >= last) continue;
    // The SQuAD 2 classifier scores the first token as its no-answer alternative.
    const starts = start_logits.data, ends = end_logits.data;
    const noAnswer = starts[0] + ends[0];
    let candidate;
    for (let a = first; a < last; a++) {
      for (let b = a; b < Math.min(last, a + 32); b++) {
        const score = starts[a] + ends[b] - noAnswer;
        if (score > 0.5 && score > (candidate?.score ?? -Infinity)) candidate = { a, b, score };
      }
    }
    if (!candidate || (best && candidate.score <= best.score)) continue;
    const decoded = tokenizer.decode(ids.slice(candidate.a, candidate.b + 1), { skip_special_tokens: true });
    const span = literalSpan(text, decoded);
    if (span) best = { ...span, quote: text, sourceId, page, score: candidate.score };
  }
  return best;
}

self.onmessage = async ({ data }) => {
  try {
    const result = await answer(data.question, data.sources);
    self.postMessage({ kind: 'result', result });
  } catch {
    self.postMessage({ kind: 'error', message: 'The reading model could not open. Check your connection and try again.' });
  }
};

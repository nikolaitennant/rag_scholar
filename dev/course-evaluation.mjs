import { initialQuery, openAI, studyAnswer } from '../services/study-answers/agent.js';
import { embed, indexPassages, queryEmbeddings } from '../services/study-answers/embeddings.js';
import { makeLibrary } from '../services/study-answers/library.js';

// Use the application's conservative reservations. A failed call keeps its reservation.
export class EvaluationAllowance {
  constructor(maxMicros) {
    this.remaining = maxMicros;
    this.reservations = new Map();
    this.calls = { inference: 0, embedding: 0 };
  }
  reserve(type, micros) {
    if (!Number.isSafeInteger(micros) || micros <= 0 || micros > this.remaining) return false;
    const id = crypto.randomUUID();
    this.calls[type]++;
    this.remaining -= micros;
    this.reservations.set(id, micros);
    return id;
  }
  inference(micros) { return this.reserve('inference', micros); }
  embedding(micros) { return this.reserve('embedding', micros); }
  settle(id, micros) {
    if (!this.reservations.has(id) || !Number.isSafeInteger(micros) || micros < 0) return;
    this.remaining += this.reservations.get(id) - micros;
    this.reservations.delete(id);
  }
}

export async function runCourseQuestion(question, course, documents, env, budget, { history = [], focus } = {}) {
  const files = course.documents.map(id => documents[id]);
  const workspace = { name: course.name, files, history };
  const library = makeLibrary(files);
  const generate = input => embed(input, env, budget);
  const indexing = await indexPassages(library, generate);
  const queries = queryEmbeddings(generate);
  const lookup = initialQuery(question, history);
  const [vector] = await queries([lookup]);
  const initial = library.seed(lookup, vector, { currentQuestion: question });
  const answer = await studyAnswer(question, workspace, body => openAI(body, env, budget), { library, initial, queries, focus });
  return {
    answer, indexing,
    initialPages: initial.map(p => p.file.id + ':' + p.page),
  };
}

export function attachIndexCache(documents) {
  for (const file of Object.values(documents))
    file.saveIndex = (version, bytes) => { file.index = { version, bytes }; };
}

import type { User } from 'firebase/auth';
import type { Passage } from '../components/ReaderPage';
import type { ReaderSource } from './passageLibrary';
import type { Citation } from '../types';
import { asksForComparison, citePassage } from './studyEvidence';

const url = 'https://rag-scholar-study-answers.nikolaitennant.workers.dev/answer';
const preference = (uid: string) => 'rag-scholar:study-answers:' + uid;
export function cloudAnswersEnabled(uid?: string) {
  try {
    return Boolean(uid && localStorage.getItem(preference(uid)) === 'on');
  } catch {
    return false;
  }
}
export function setCloudAnswers(uid: string, enabled: boolean) {
  if (enabled) localStorage.setItem(preference(uid), 'on');
  else localStorage.removeItem(preference(uid));
}

type Claim = { source: number; answer: string; quote: string };
const normalise = (text: string) => text.replace(/\s+/g, ' ').trim();

export async function cloudStudyAnswer(
  user: User,
  question: string,
  context: Passage[],
  sources: ReaderSource[],
) {
  const picks = context
    .flatMap((passage) => {
      const file = sources.find((item) => item.id === passage.sourceId);
      return file ? [{ file, passage, text: passage.quote.slice(0, 1100) }] : [];
    })
    .slice(0, 8);
  const citations: Citation[] = [];
  if (sources.length && !picks.length)
    return {
      content: 'I couldn’t find a passage that supports an answer in this reading list.',
      citations,
    };
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (await user.getIdToken()),
    },
    body: JSON.stringify({
      question: question.slice(0, 900),
      passages: picks.map(({ file, text }) => ({ name: file.name, text })),
    }),
    signal: AbortSignal.timeout(50000),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'The shared answer model is unavailable.');
  if (!sources.length) {
    if (typeof body.answer !== 'string' || !body.answer.trim())
      throw new Error('The study model returned no answer.');
    return { content: 'General study chat · cloud\n\n' + body.answer, citations };
  }
  const lines: string[] = [];
  for (const claim of (Array.isArray(body.claims) ? body.claims : []) as Claim[]) {
    const pick = picks[claim.source - 1];
    if (
      !pick ||
      typeof claim.quote !== 'string' ||
      !normalise(pick.text).includes(normalise(claim.quote))
    )
      continue;
    const id = citations.length + 1;
    citations.push(citePassage(pick.file, { ...pick.passage, quote: claim.quote }, id));
    lines.push(claim.answer + ' [CITE:' + id + ']');
  }
  if (!lines.length)
    return { content: 'I couldn’t verify an answer in the documents for this chat.', citations };
  if (sources.length > 1 && asksForComparison(question)) {
    const missing = sources.filter((file) => !citations.some((c) => c.document_id === file.id));
    if (missing.length)
      lines.push(
        'I couldn’t verify this detail in ' + missing.map((file) => file.name).join(', ') + '.',
      );
  }
  return { content: lines.join('\n\n'), citations };
}

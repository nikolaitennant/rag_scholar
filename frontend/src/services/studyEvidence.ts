import type { Extract, Passage } from '../components/ReaderPage';
import type { Citation } from '../types';
import type { ReaderSource } from './passageLibrary';

export interface ReadingReply {
  query: string;
  result: Extract | null;
  supported?: Extract[];
  related?: Passage | null;
  context?: Passage[];
}

export function asksForComparison(question: string) {
  return /\b(compare|comparison|contrast|both|each (?:source|paper|document|study)|differ(?:ent|ence|ences)?|disagree|agree|versus|vs)\b/i.test(
    question,
  );
}

export function citePassage(file: ReaderSource, passage: Passage, id: number): Citation {
  return {
    id: String(id),
    source: file.name,
    document_id: file.id,
    preview: passage.quote,
    ...(file.mime === 'application/pdf' ? { page: passage.page } : {}),
    document_type: file.name.split('.').pop(),
  };
}

export function evidenceAnswer(reply: ReadingReply, sources: ReaderSource[]) {
  const compare = sources.length > 1 && asksForComparison(reply.query);
  const spans = compare ? reply.supported || [] : reply.result ? [reply.result] : [];
  const citations: Citation[] = [];
  const lines: string[] = [];
  for (const span of spans) {
    const file = sources.find((source) => source.id === span.sourceId);
    if (!file) continue;
    const id = citations.length + 1;
    citations.push(citePassage(file, span, id));
    lines.push((compare ? file.name + ' — ' : '') + span.answer + ' [CITE:' + id + ']');
  }
  if (!lines.length)
    return { content: 'I couldn’t verify an answer in the documents for this chat.', citations };
  if (compare) {
    const missing = sources.filter(
      (file) => !citations.some((citation) => citation.document_id === file.id),
    );
    if (missing.length)
      lines.push(
        'I couldn’t verify this detail in ' + missing.map((file) => file.name).join(', ') + '.',
      );
  }
  return { content: lines.join('\n\n'), citations };
}

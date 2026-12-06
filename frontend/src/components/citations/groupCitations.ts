import type { Citation } from '../../types';

interface Group {
  citations: Citation[];
  citationNumbers: number[];
  startIndex: number;
  endIndex: number;
}

export function groupCitations(content: string, citations: Citation[]) {
  const byId = new Map(citations.map(citation => [String(citation.id), citation]));
  const markers = /\[(?:#|CITE:)(\d+)(?:,[ \t]*([^#[\]\r\n]+))?\]|\bCITATION_(\d+)\b/g;
  const groups: Group[] = [];
  let text = '';
  let end = 0;
  let match: RegExpExecArray | null;

  while ((match = markers.exec(content)) !== null) {
    text += content.slice(end, match.index);
    end = markers.lastIndex;
    const number = Number(match[1] ?? match[3]);
    const citation = byId.get(String(number));
    if (!citation) continue;

    const locator = match[2];
    if (locator) text += `(${locator.trim()}) `;
    const startIndex = text.length;
    text += locator ? `[#${number}]` : match[0];
    const previous = groups[groups.length - 1];
    if (previous && /^[\s,]{0,3}$/.test(text.slice(previous.endIndex, startIndex))) {
      previous.citations.push(citation);
      previous.citationNumbers.push(number);
      previous.endIndex = text.length;
    } else {
      groups.push({
        citations: [citation],
        citationNumbers: [number],
        startIndex,
        endIndex: text.length,
      });
    }
  }
  return { processedText: text + content.slice(end), citationGroups: groups };
}

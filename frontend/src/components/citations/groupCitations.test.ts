import { expect, test } from 'vitest';
import { groupCitations } from './groupCitations';

const second = { id: '2', source: 'Field notes', preview: 'Seven samples.' };
const fifth = { id: '5', source: 'Appendix', preview: 'Site coordinates.' };

test('uncited prose is preserved even with retrieved passages', () => {
  const content = 'Seven samples were collected.\n\nHere is a second paragraph.';
  expect(groupCitations(content, [second])).toEqual({ processedText: content, citationGroups: [] });
});

test('missing metadata produces no source, including in older session messages', () => {
  expect(groupCitations('First[#1]. Zero[CITE:0].', [second])).toEqual({
    processedText: 'First. Zero.', citationGroups: [],
  });
  expect(groupCitations('Old answer CITATION_2.', []).citationGroups).toHaveLength(0);
});

test('sparse IDs and adjacent markers retain the right document and excerpt', () => {
  const result = groupCitations('Unknown[#1]. Two [#2], [CITE:5]. Again CITATION_5.', [fifth, second]);
  const [pair, repeat] = result.citationGroups;
  expect(pair.citationNumbers).toEqual([2, 5]);
  expect(pair.citations).toEqual([second, fifth]);
  expect(pair.citations.map(citation => citation.source)).toEqual(['Field notes', 'Appendix']);
  expect(result.processedText.slice(pair.startIndex, pair.endIndex)).toBe('[#2], [CITE:5]');
  expect(repeat.citations).toEqual([fifth]);
  expect(result.processedText.slice(repeat.startIndex, repeat.endIndex)).toBe('CITATION_5');
});

test('a section marker from a saved answer retains its printed locator', () => {
  const found = groupCitations('See [#2, Methods].', [second]);
  const [group] = found.citationGroups;
  expect(found.processedText).toBe('See (Methods) [#2].');
  expect(group.citations).toEqual([second]);
  expect(found.processedText.slice(group.startIndex, group.endIndex)).toBe('[#2]');
});

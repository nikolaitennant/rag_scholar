const numbers = (text) => text.match(/\d+(?:[.,]\d+)*/g) || [];
const normalise = (text) => text.replace(/\s+/g, ' ').trim();

export function checkClaims(result, passages) {
  if (typeof result === 'string') {
    try {
      result = JSON.parse(result);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(result?.claims)) return [];
  const claims = [];
  for (const claim of result.claims.slice(0, 6)) {
    if (
      !Number.isInteger(claim?.source) ||
      typeof claim.quote !== 'string' ||
      typeof claim.answer !== 'string'
    )
      continue;
    const passage = passages[claim.source - 1];
    if (!passage) continue;
    const quote = normalise(claim.quote);
    const answer = normalise(claim.answer);
    if (!answer || answer.length > 500 || quote.length < 8 || !normalise(passage.text).includes(quote))
      continue;
    if (/\[(?:CITE:|#)\d+\]/i.test(answer)) continue;
    if (numbers(answer).some((value) => !numbers(quote).includes(value))) continue;
    claims.push({ source: claim.source, answer, quote });
  }
  return claims;
}

export const claimSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    claims: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          source: { type: 'integer' },
          answer: { type: 'string' },
          quote: { type: 'string' },
        },
        required: ['source', 'answer', 'quote'],
      },
    },
  },
  required: ['claims'],
};

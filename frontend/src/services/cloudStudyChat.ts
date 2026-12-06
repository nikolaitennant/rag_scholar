import type { User } from 'firebase/auth';
import type { Citation } from '../types';
import { allowStudyAI, hasStudyPermission } from '../components/StudyConsent';

const endpoint = 'https://rag-scholar-study-answers.nikolaitennant.workers.dev';

export async function indexSavedReading(user: User, sourceId: string) {
  if (!hasStudyPermission(user.uid)) return;
  // Saving succeeds independently. An interrupted index is rebuilt on the next question.
  try {
    await fetch(endpoint + '/index', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await user.getIdToken() },
      body: JSON.stringify({ sourceId, semanticConsentVersion: 2 }), signal: AbortSignal.timeout(35000),
    });
  } catch { /* The original is already saved in Firestore. */ }
}

export async function cloudStudyAnswer(
  user: User, question: string, classId: string | null, sessionId: string | null, sourceId: string | null = null,
  previous?: { question: string; answer: string },
): Promise<{ content: string; citations: Citation[] }> {
  await allowStudyAI(user.uid);
  const response = await fetch(endpoint + '/study', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await user.getIdToken() },
    body: JSON.stringify({ question, classId, sessionId, sourceId, semanticConsentVersion: 2, previous: previous ? { question: previous.question.slice(0, 600), answer: previous.answer.slice(0, 850) } : undefined }), signal: AbortSignal.timeout(150000),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'The study service is unavailable. Please try again.');
  if (!body || typeof body.content !== 'string' || !Array.isArray(body.citations))
    throw new Error('The answer service returned an incomplete reply. Please try again.');
  return { content: body.content, citations: body.citations };
}

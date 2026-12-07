import type { User } from 'firebase/auth';
import type { Citation } from '../types';
import { allowStudyAI, hasStudyPermission } from '../components/StudyConsent';

const endpoint = 'https://rag-scholar-study-answers.nikolaitennant.workers.dev';

export interface StudyAllowance {
  plan: 'owner' | 'standard';
  sharedLimit?: 'day' | 'month' | null;
  answersPerDay: number;
  requestsPerDay: number;
  answersRemaining: number;
  requestsRemaining: number;
}

export async function readStudyAllowance(user: User, signal: AbortSignal): Promise<StudyAllowance> {
  const response = await fetch(endpoint + '/allowance', {
    headers: { Authorization: 'Bearer ' + await user.getIdToken(true) },
    signal, cache: 'no-store',
  });
  if (!response.ok) throw new Error('Could not load the account allowance.');
  return response.json();
}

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
  previous?: { question: string; answer: string }, turn?: { turnId: string; continuing: boolean; focus?: {source: string; page: number; quote?: string} },
): Promise<{ content: string; citations: Citation[] }> {
  await allowStudyAI(user.uid);
  const response = await fetch(endpoint + '/study', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await user.getIdToken() },
    body: JSON.stringify({ question, classId, sessionId, sourceId, semanticConsentVersion: 2, ...turn, previous: previous ? { question: previous.question.slice(0, 600), answer: previous.answer.slice(0, 850) } : undefined }), signal: AbortSignal.timeout(150000),
  });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || 'The study service is unavailable. Please try again.'), { status: response.status });
  if (!body || typeof body.content !== 'string' || !Array.isArray(body.citations))
    throw new Error('The answer service returned an incomplete reply. Please try again.');
  return { content: body.content, citations: body.citations };
}

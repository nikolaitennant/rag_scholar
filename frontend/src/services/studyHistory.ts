import { collection, doc, getDoc, getDocs, getFirestore, limit, orderBy, query, startAfter, updateDoc, writeBatch, type QueryDocumentSnapshot } from 'firebase/firestore';
import type { Message } from '../types';

const pageSize = 20;
const threads = (owner: string) => collection(getFirestore(), 'studyWorkspaces', owner, 'threads');
const thread = (owner: string, id: string) => doc(threads(owner), id);
const turns = (owner: string, id: string) => collection(thread(owner, id), 'turns');
export interface ThreadSummary {
  id: string; name: string; class_id: string | null; created_at: string; updated_at: string; message_count: number; preview?: string;
}
export async function storedThreads(owner: string): Promise<ThreadSummary[]> {
  const result: ThreadSummary[] = [];
  let cursor: QueryDocumentSnapshot | undefined;
  do {
    const batch = await getDocs(query(threads(owner), orderBy('created'), ...(cursor ? [startAfter(cursor)] : []), limit(80)));
    for (const row of batch.docs) {
      const d = row.data();
      if (d.deleting || !d.count) continue;
      result.push({ id: row.id, name: d.name, class_id: d.course || null, created_at: d.created,
        updated_at: d.updated, message_count: 2 * d.count, preview: d.preview });
    }
    cursor = batch.size === 80 ? batch.docs.at(-1) : undefined;
  } while (cursor);
  return result;
}
export function mergeThreads(older: ThreadSummary[], newer: ThreadSummary[]) {
  const merged = new Map(older.map(s => [s.id, s]));
  for (const row of newer) {
    const old = merged.get(row.id);
    merged.set(row.id, { ...row, ...(old && old.updated_at > row.updated_at ? { preview: old.preview, updated_at: old.updated_at } : {}),
      message_count: row.message_count + (old?.message_count || 0) });
  }
  return [...merged.values()].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
}
export async function storedPage(owner: string, id: string, before?: number) {
  const result = await getDocs(query(turns(owner, id), orderBy('ordinal', 'desc'), ...(before ? [startAfter(before)] : []), limit(pageSize + 1)));
  const rows = result.docs.slice(0, pageSize).map(s => s.data()).reverse();
  const messages: Message[] = rows.flatMap(row => {
    const { content, citations } = JSON.parse(row.answer);
    return [{ role: 'user', content: row.question, timestamp: row.started }, { role: 'assistant', content, citations, timestamp: row.finished }];
  });
  return { messages, before: result.size > pageSize ? rows[0].ordinal as number : undefined };
}
export async function renameThread(owner: string, id: string, name: string) {
  const ref = thread(owner, id);
  if ((await getDoc(ref)).exists()) await updateDoc(ref, { name });
}
export async function removeThread(owner: string, id: string, erasing = false) {
  const ref = thread(owner, id);
  if (!erasing && (await getDoc(ref)).exists()) await updateDoc(ref, { deleting: 'yes' });
  for (;;) {
    const rows = await getDocs(query(turns(owner, id), limit(80)));
    const batch = writeBatch(getFirestore());
    rows.forEach(s => batch.delete(s.ref));
    if (rows.size < 80) batch.delete(ref);
    await batch.commit();
    if (rows.size < 80) return;
  }
}
export async function removeThreads(owner: string, course?: string) {
  let cursor: QueryDocumentSnapshot | undefined;
  do {
    const rows = await getDocs(query(threads(owner), orderBy('created'), ...(cursor ? [startAfter(cursor)] : []), limit(80)));
    for (const row of rows.docs) if (!course || row.data().course === course) await removeThread(owner, row.id, !course);
    cursor = rows.size === 80 ? rows.docs.at(-1) : undefined;
  } while (cursor);
}

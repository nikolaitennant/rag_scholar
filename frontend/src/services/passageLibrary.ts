import { removeThreads } from './studyHistory';
import {
  Bytes,
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { creditUpload } from './themeRewards';
import { readWord } from './passageWord';
import { readPDF, type ChapterRange } from './passagePDF';
import firebaseApp, { auth } from '../config/firebase';
import { indexSavedReading } from './cloudStudyChat';
import { deleteUser, EmailAuthProvider, reauthenticateWithCredential, User } from 'firebase/auth';

export interface ReaderSource {
  id: string;
  name: string;
  mime: string;
  pages: string[];
  firstPage?: number;
  totalPages?: number;
  original?: Blob;
  slot?: string;
  fileSize?: number;
  partCount?: number;
  savedAt?: string;
}
const db = getFirestore(firebaseApp);
if (import.meta.env.REACT_APP_USE_EMULATORS === 'true') connectFirestoreEmulator(db, '127.0.0.1', 18080);
const slots = Array.from({ length: 12 }, (_, i) => String(i + 1));
const ref = (uid: string, slot: string) => doc(db, 'readerNotebooks', uid, 'sources', slot);
const savedFileLimit = 768 * 1024;

export async function importSource(file: File, range?: ChapterRange): Promise<ReaderSource> {
  if (file.size > 4 * 1024 * 1024) throw new Error('Choose a file smaller than 4 MB.');
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (!['pdf', 'docx', 'md', 'txt'].includes(extension || ''))
    throw new Error('Choose a PDF, Word (.docx), Markdown or plain text file.');
  const mime =
    extension === 'pdf'
      ? 'application/pdf'
      : extension === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : extension === 'md'
          ? 'text/markdown'
          : 'text/plain';
  const pdf = extension === 'pdf' ? await readPDF(file, range) : undefined;
  const pages = pdf?.pages ?? (extension === 'docx'
    ? [await readWord(file)] : [(await file.text()).replace(/\f/g, '\n')]);
  if (!pdf && !pages.some(page => page.trim())) throw new Error('This document has no readable text.');
  if (new TextEncoder().encode(pages.join('\f')).length > 60000)
    throw new Error('Choose a document with 60,000 characters or fewer.');
  return {
    id: crypto.randomUUID(),
    name: file.name.slice(0, 180),
    mime,
    pages,
    ...(pdf && { firstPage: pdf.first, totalPages: pdf.total }),
    original: new Blob([file], { type: mime }),
  };
}

export async function renameSource(uid: string, source: ReaderSource, name: string) {
  if (!source.slot || !name.trim()) throw new Error('Choose a valid filename.');
  const location = ref(uid, source.slot);
  await runTransaction(db, async (tx) => {
    const saved = await tx.get(location);
    if (saved.data()?.sourceKey !== source.id) throw new Error('Document not found.');
    tx.update(location, { name: name.trim().slice(0, 180) });
  });
}

export async function readOriginal(uid: string, source: ReaderSource): Promise<Blob> {
  if (source.original) return source.original;
  if (!source.slot || !source.partCount) throw new Error('This original is unavailable.');
  const location = ref(uid, source.slot);
  const parts = await Promise.all(
    Array.from({ length: source.partCount }, async (_, i) => {
      const data = (await getDoc(doc(location, 'parts', String(i)))).data();
      if (!data || data.sourceKey !== source.id)
        throw new Error('The saved file changed. Reopen your library.');
      return new Uint8Array(data.bytes.toUint8Array());
    }),
  );
  const original = new Blob(parts, { type: source.mime });
  if (original.size !== source.fileSize)
    throw new Error('The original file is incomplete. Reopen your library.');
  return original;
}

export async function loadLibrary(uid: string, withOriginals = true): Promise<ReaderSource[]> {
  const snapshot = await getDocs(
    query(collection(db, 'readerNotebooks', uid, 'sources'), limit(slots.length)),
  );
  return Promise.all(
    snapshot.docs.map(async (record) => {
      const row = record.data();
      const source: ReaderSource = {
        id: row.sourceKey,
        name: row.name,
        mime: row.mime,
        pages: row.text.split('\f'),
        firstPage: row.firstPage, totalPages: row.totalPages,
        original: row.original ? new Blob([row.original.toUint8Array()], { type: row.mime }) : undefined,
        slot: record.id,
        fileSize: row.size || row.original?.toUint8Array().byteLength,
        partCount: row.partCount,
        savedAt: row.savedAt?.toDate()?.toISOString(),
      };
      if (withOriginals && !source.original) source.original = await readOriginal(uid, source);
      return source;
    }),
  );
}

export async function saveSource(uid: string, source: ReaderSource): Promise<string> {
  if (!source.original || source.original.size > 4 * 1024 * 1024)
    throw new Error('Choose an original of 4 MB or less.');
  const original = new Uint8Array(await source.original.arrayBuffer());
  const count = Math.ceil(original.length / savedFileLimit);
  const slot = await runTransaction(db, async (tx) => {
    const records = await Promise.all(slots.map((slot) => tx.get(ref(uid, slot))));
    const existing = records.find((row) => row.data()?.sourceKey === source.id);
    await creditUpload(tx, uid, existing?.data()?.savedAt?.toDate?.().toISOString() || new Date().toISOString());
    if (existing) return existing.id;
    const free = records.find((row) => !row.exists());
    if (!free) throw new Error('Your 12 library places are full. Remove a saved document to make room.');
    const payload =
      count === 1
        ? { original: Bytes.fromUint8Array(original) }
        : { partCount: count, size: original.length };
    tx.set(free.ref, {
      sourceKey: source.id,
      name: source.name,
      mime: source.mime,
      text: source.pages.join('\f'),
      savedAt: serverTimestamp(),
      ...(source.firstPage && source.totalPages ? { firstPage: source.firstPage, totalPages: source.totalPages } : {}),
      ...payload,
    });
    if (count > 1) {
      for (let i = 0; i < count; i++)
        tx.set(doc(free.ref, 'parts', String(i)), {
          sourceKey: source.id,
          bytes: Bytes.fromUint8Array(original.subarray(i * savedFileLimit, (i + 1) * savedFileLimit)),
        });
    }
    return free.id;
  });
  if (auth.currentUser?.uid === uid) await indexSavedReading(auth.currentUser, source.id);
  return slot;
}

export async function removeSource(uid: string, source: ReaderSource) {
  if (!source.slot) return;
  const location = ref(uid, source.slot);
  await runTransaction(db, async (tx) => {
    const saved = (await tx.get(location)).data();
    if (saved?.sourceKey !== source.id) return;
    await creditUpload(tx, uid, saved.savedAt?.toDate?.().toISOString() || new Date().toISOString());
    for (let i = 0; i < (saved?.partCount || 0); i++) tx.delete(doc(location, 'parts', String(i)));
    tx.delete(location);
  });
}

export async function eraseReaderAccount(user: User, password: string) {
  if (!user.email) throw new Error('Sign in again to confirm your account.');
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  await user.getIdToken(true);
  const request = doc(db, 'readerErasures', user.uid);
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(request);
    if (!existing.exists()) transaction.set(request, { requestedAt: serverTimestamp() });
    transaction.delete(doc(db, 'studyWorkspaces', user.uid));
    for (const slot of slots) {
      const location = ref(user.uid, slot);
      for (let i = 0; i < 6; i++) transaction.delete(doc(location, 'parts', String(i)));
      transaction.delete(location);
    }
  });
  await removeThreads(user.uid);
  await deleteUser(user);
}

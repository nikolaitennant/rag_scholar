import { Bytes, connectFirestoreEmulator, doc, getDoc, getFirestore, runTransaction, serverTimestamp } from 'firebase/firestore';
import { readWord } from './passageWord';
import { readPDF } from './passagePDF';
import firebaseApp from '../config/firebase';
import { deleteUser, EmailAuthProvider, reauthenticateWithCredential, User } from 'firebase/auth';

export interface ReaderSource {
  id: string;
  name: string;
  mime: string;
  pages: string[];
  original?: Blob;
  slot?: string;
  savedAt?: string;
}
const db = getFirestore(firebaseApp);
if (process.env.REACT_APP_USE_EMULATORS === 'true') connectFirestoreEmulator(db, '127.0.0.1', 18080);
const slots = ['1', '2', '3'];
const ref = (uid: string, slot: string) => doc(db, 'readerNotebooks', uid, 'sources', slot);
const savedFileLimit = 768 * 1024;

export async function importSource(file: File): Promise<ReaderSource> {
  if (file.size > 4 * 1024 * 1024) throw new Error('Choose a file smaller than 4 MB.');
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (!['pdf', 'docx', 'md', 'txt'].includes(extension || '')) throw new Error('Choose a PDF, Word (.docx), Markdown or plain text file.');
  const mime = extension === 'pdf' ? 'application/pdf' : extension === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : extension === 'md' ? 'text/markdown' : 'text/plain';
  const pages = extension === 'pdf' ? await readPDF(file) : extension === 'docx' ? [await readWord(file)] : [(await file.text()).replace(/\f/g, '\n')];
  if (!pages.some(page => page.trim())) throw new Error('This file has no readable text. For a scan, use a PDF with a text layer.');
  if (pages.join('\f').length > 60000) throw new Error('Choose a document with 60,000 characters or fewer.');
  return { id:crypto.randomUUID(), name:file.name.slice(0,180), mime, pages, original:new Blob([file], {type:mime}) };
}

export async function renameSource(uid: string, source: ReaderSource, name: string) {
  if (!source.slot || !name.trim()) throw new Error('Choose a valid filename.');
  const location = ref(uid, source.slot);
  await runTransaction(db, async tx => {
    const saved=await tx.get(location);
    if (saved.data()?.sourceKey !== source.id) throw new Error('Document not found.');
    tx.update(location, {name:name.trim().slice(0,180)});
  });
}

export async function loadLibrary(uid: string): Promise<ReaderSource[]> {
  const snapshots = await Promise.all(slots.map(slot => getDoc(ref(uid, slot))));
  return snapshots.flatMap(snapshot => {
    const row = snapshot.data();
    if (!row) return [];
    return [{
      id: row.sourceKey, name: row.name, mime: row.mime, pages: row.text.split('\f'),
      original: new Blob([row.original.toUint8Array()], { type: row.mime }), slot: snapshot.id, savedAt: row.savedAt?.toDate()?.toISOString(),
    }];
  });
}

export async function saveSource(uid: string, source: ReaderSource): Promise<string> {
  if (!source.original || source.original.size > savedFileLimit) {
    throw new Error('This file can be read here. For cloud storage, choose a file of 768 KiB or less.');
  }
  const original = Bytes.fromUint8Array(new Uint8Array(await source.original.arrayBuffer()));
  return runTransaction(db, async transaction => {
    const records = await Promise.all(slots.map(slot => transaction.get(ref(uid, slot))));
    const existing = records.find(row => row.data()?.sourceKey === source.id);
    if (existing) return existing.id;
    const free = records.find(row => !row.exists());
    if (!free) throw new Error('Your three library places are full. Remove a saved document to make room.');
    transaction.set(free.ref, {
      sourceKey: source.id, name: source.name, mime: source.mime, text: source.pages.join('\f'),
      original, savedAt: serverTimestamp(),
    });
    return free.id;
  });
}

export async function removeSource(uid: string, source: ReaderSource) {
  if (!source.slot) return;
  const location = ref(uid, source.slot);
  await runTransaction(db, async transaction => {
    const record = await transaction.get(location);
    if (record.data()?.sourceKey === source.id) transaction.delete(location);
  });
}

export async function eraseReaderAccount(user: User, password: string) {
  if (!user.email) throw new Error('Sign in again to confirm your account.');
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  await user.getIdToken(true);
  const request = doc(db, 'readerErasures', user.uid);
  await runTransaction(db, async transaction => {
    const existing = await transaction.get(request);
    if (!existing.exists()) transaction.set(request, { requestedAt: serverTimestamp() });
    transaction.delete(doc(db, 'studyWorkspaces', user.uid));
    for (const slot of slots) transaction.delete(ref(user.uid, slot));
  });
  await deleteUser(user);
}

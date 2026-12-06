import { Bytes, connectFirestoreEmulator, doc, getDoc, getFirestore, runTransaction, serverTimestamp } from 'firebase/firestore';
import firebaseApp from '../config/firebase';
import { deleteUser, EmailAuthProvider, reauthenticateWithCredential, User } from 'firebase/auth';

export interface ReaderSource {
  id: string;
  name: string;
  mime: string;
  pages: string[];
  original?: Blob;
  slot?: string;
}
const db = getFirestore(firebaseApp);
if (process.env.REACT_APP_USE_EMULATORS === 'true') connectFirestoreEmulator(db, '127.0.0.1', 18080);
const slots = ['1', '2', '3'];
const ref = (uid: string, slot: string) => doc(db, 'readerNotebooks', uid, 'sources', slot);
const savedFileLimit = 480 * 1024;

export async function loadLibrary(uid: string): Promise<ReaderSource[]> {
  const snapshots = await Promise.all(slots.map(slot => getDoc(ref(uid, slot))));
  return snapshots.flatMap(snapshot => {
    const row = snapshot.data();
    if (!row) return [];
    return [{
      id: row.sourceKey, name: row.name, mime: row.mime, pages: row.text.split('\f'),
      original: new Blob([row.original.toUint8Array()], { type: row.mime }), slot: snapshot.id,
    }];
  });
}

export async function saveSource(uid: string, source: ReaderSource): Promise<string> {
  if (!source.original || source.original.size > savedFileLimit) {
    throw new Error('This file can be read here. For cloud storage, choose a file of 480 KB or less.');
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
    for (const slot of slots) transaction.delete(ref(user.uid, slot));
  });
  await deleteUser(user);
}

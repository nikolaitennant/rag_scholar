import { storedThreads, mergeThreads, storedPage, renameThread, removeThread, removeThreads } from './studyHistory';
// Free Firebase Hosting serves the same class/chat UI using a private Firestore
// workspace. Signed-in web and iOS clients call the same hosted study agent.
import { getDoc, getFirestore, onSnapshot, runTransaction } from 'firebase/firestore';
import { workspaceRef, persistState, walletFor, selectTheme, rewardPoints, type ThemeWallet } from './themeRewards';
import { auth } from '../config/firebase';
import { cloudStudyAnswer } from './cloudStudyChat';
import {
  loadLibrary,
  readOriginal,
  removeSource,
  saveSource,
  renameSource,
  importSource,
  ReaderSource,
} from './passageLibrary';
import type { ChatResponse, Message } from '../types';

interface Course {
  kind?: 'class' | 'project';
  id: string;
  name: string;
  description: string;
  domain_type: string;
  documents: string[];
  created_at: string;
}
interface StudyChat {
  id: string;
  name: string;
  class_id: string | null;
  created_at: string;
  updated_at: string;
  messages: Message[];
  query?: string;
}
interface State {
  classes: Course[];
  sessions: StudyChat[];
  profile: Record<string, unknown>;
  settings: Record<string, unknown>;
  feedback?: object[];
  themeRewards?: ThemeWallet;
}
const empty = (): State => ({ classes: [], sessions: [], profile: {}, settings: {} });
const reference = workspaceRef;
const uid = () => {
  const id = auth.currentUser?.uid;
  if (!id) throw new Error('Sign in to open your study workspace.');
  return id;
};
function unpack(raw?: string): State {
  return raw ? { ...empty(), ...JSON.parse(raw) } : empty();
}
async function read(owner = uid()) {
  return unpack((await getDoc(reference(owner))).data()?.state);
}
async function change<T>(edit: (s: State) => T, owner = uid()): Promise<T> {
  return runTransaction(getFirestore(), async (tx) => {
    const ref = reference(owner);
    const state = unpack((await tx.get(ref)).data()?.state);
    state.themeRewards = walletFor(state);
    const value = edit(state);
    state.themeRewards = walletFor(state);
    persistState(tx, owner, state);
    return value;
  });
}
export function watchThemes(owner: string, receive: (wallet: ThemeWallet) => void, error: () => void) {
  return onSnapshot(reference(owner), snapshot => receive(walletFor(unpack(snapshot.data()?.state))), error);
}
export function applyStudyTheme(id: string) {
  return change(s => { s.themeRewards = selectTheme(walletFor(s), id); });
}

function summary(s: StudyChat) {
  const { messages, query, ...fields } = s;
  return {
    ...fields,
    message_count: messages.length,
    preview: messages
      .filter((m) => m.role === 'user')
      .at(-1)
      ?.content.slice(0, 100),
  };
}
function documentInfo(s: ReaderSource, state: State) {
  return {
    id: s.id,
    filename: s.name,
    file_type: s.name.split('.').pop() || 'txt',
    size: s.fileSize ?? s.original?.size,
    file_size: s.fileSize ?? s.original?.size,
    chunks: s.pages.filter(Boolean).length,
    collection: 'database',
    assigned_classes: state.classes.filter((c) => c.documents.includes(s.id)).map((c) => c.id),
    status: 'ready',
    upload_date: s.savedAt,
  };
}
async function getDocuments() {
  const owner = uid();
  const [sources, state] = await Promise.all([loadLibrary(owner, false), read(owner)]);
  return sources.map((s) => documentInfo(s, state));
}
async function profile() {
  const user = auth.currentUser;
  const owner = uid();
  const [s, sources] = await Promise.all([read(owner), loadLibrary(owner, false)]);
  const records = mergeThreads(s.sessions.map(summary), await storedThreads(owner));
  const questions = Math.floor(records.reduce((n, row) => n + row.message_count, 0) / 2);
  const firstDate = (dates: Array<string | undefined>) =>
    dates.filter((d): d is string => Boolean(d)).sort()[0] || null;
  const firstUpload = firstDate(sources.map(file => file.savedAt)) || undefined;
  const wallet = walletFor({ ...s, sessions: records }, firstUpload);
  if (Object.keys(wallet.earned).some(key => !s.themeRewards?.earned?.[key as keyof ThemeWallet['earned']])) {
    await change(state => { state.themeRewards = walletFor({ ...state, sessions: records }, firstUpload); }, owner);
  }
  const achievements = [
    {
      type: 'first_chat',
      name: 'First Steps',
      description: 'Start your first chat',
      points: 10,
      progress: Math.max(records.length, wallet.earned.first_chat ? 1 : 0),
      unlocked_at: wallet.earned.first_chat || null,
    },
    {
      type: 'upload_document',
      name: 'Knowledge Seeker',
      description: 'Add your first document',
      points: 15,
      progress: Math.max(sources.length, wallet.earned.upload_document ? 1 : 0),
      unlocked_at: wallet.earned.upload_document || null,
    },
    {
      type: 'create_class',
      name: 'Organization Master',
      description: 'Create your first class',
      points: 20,
      progress: Math.max(s.classes.length, wallet.earned.create_class ? 1 : 0),
      unlocked_at: wallet.earned.create_class || null,
    },
  ].map((achievement) => ({ ...achievement, id: achievement.type, target: 1 }));
  const total_points = rewardPoints(wallet).earned;
  return {
    id: owner,
    email: user?.email,
    name: user?.displayName,
    created_at: user?.metadata.creationTime,
    is_active: true,
    profile: s.profile,
    achievements,
    total_points,
    stats: {
      total_points,
      sessions_count: records.length,
      total_chats: records.length,
      documents_uploaded: sources.length,
      messages_sent: questions,
    },
  };
}
type Request = {
  query: string;
  session_id?: string;
  class_id?: string;
  class_name?: string;
  chat_name?: string;
  continuing?: boolean;
    focus?: {source: string; page: number; quote?: string};
  domain_type?: string;
};
export async function openStudyReading(id: string) {
  const owner = uid();
  const source = (await loadLibrary(owner, false)).find(reading => reading.id === id);
  if (!source) throw new Error('This document is no longer in your library.');
  const original = await readOriginal(owner, source);
  if (auth.currentUser?.uid !== owner) throw new Error('Sign in again to open this reading.');
  return { original, pages: source.pages };
}

export const studyWorkspace = {
  health: async () => {
    await read();
    return { status: 'ok' };
  },
  getDocuments,
  getClasses: async () => (await read()).classes,
  createClass: async (data: {
    kind?: 'class' | 'project';
    name: string;
    domain_type: string;
    description?: string;
  }) => {
    const course = {
      ...data,
      id: crypto.randomUUID(),
      name: data.name.trim().slice(0, 100),
      description: (data.description || '').slice(0, 1000),
      documents: [] as string[],
      created_at: new Date().toISOString(),
    };
    if (!course.name) throw new Error('Give this class a name.');
    return change((s) => {
      s.classes.push(course);
      return course;
    });
  },
  updateClass: async (id: string, data: { name: string; domain_type: string; description?: string }) =>
    change((s) => {
      const course = s.classes.find((c) => c.id === id);
      if (!course || !data.name.trim()) throw new Error('This class could not be updated.');
      Object.assign(course, {
        name: data.name.trim().slice(0, 100),
        domain_type: data.domain_type,
        description: (data.description || '').slice(0, 1000),
      });
      return course;
    }),
  deleteClass: async (id: string) => {
    const owner = uid();
    await change((s) => {
      s.classes = s.classes.filter((c) => c.id !== id);
      s.sessions = s.sessions.filter((chat) => chat.class_id !== id);
    }, owner);
    await removeThreads(owner, id);
  },
  assignDocumentToClass: async (
    id: string,
    _name: string,
    courseID: string,
    operation: 'add' | 'remove' = 'add',
  ) =>
    change((s) => {
      const course = s.classes.find((c) => c.id === courseID);
      if (!course) throw new Error('This class is no longer available.');
      course.documents = course.documents.filter((d) => d !== id);
      if (operation === 'add') course.documents.push(id);
    }),
  uploadDocument: async (file: File, _collection = 'database', prepared?: ReaderSource) => {
    const owner = uid(),
      source = prepared ?? await importSource(file);
    await saveSource(owner, source);
    return documentInfo(source, await read(owner));
  },
  getOriginal: async (id: string) => (await openStudyReading(id)).original,
  updateDocument: async (id: string, data: { filename: string }) => {
    const owner = uid(),
      source = (await loadLibrary(owner, false)).find((d) => d.id === id);
    if (!source) throw new Error('Document not found.');
    await renameSource(owner, source, data.filename);
    return documentInfo({ ...source, name: data.filename.trim().slice(0, 180) }, await read(owner));
  },
  deleteDocument: async (id: string) => {
    const owner = uid(),
      source = (await loadLibrary(owner, false)).find((d) => d.id === id);
    if (source) await removeSource(owner, source);
    await change((s) => {
      s.classes.forEach((c) => {
        c.documents = c.documents.filter((d) => d !== id);
      });
    }, owner);
  },
  getCollections: async () => ['database'],
  getCurrentUser: profile,
  getUserProfile: profile,
  refreshAchievements: profile,
  updateUserProfile: async (data: Record<string, unknown>) =>
    change((s) => {
      Object.assign(s.profile, data);
    }),
  grantEarlyAdopter: async () => profile(),
  getSessions: async () => {
    const owner = uid();
    const [state, latest] = await Promise.all([read(owner), storedThreads(owner)]);
    return mergeThreads(state.sessions.map(summary), latest);
  },
  getSessionMessages: async (id: string, before?: number) => {
    const owner = uid();
    const page = await storedPage(owner, id, before);
    if (page.before) return page;
    const legacy = (await read(owner)).sessions.find(chat => chat.id === id)?.messages ?? [];
    return { ...page, messages: [...legacy, ...page.messages].sort((a,b) => (a.timestamp || '').localeCompare(b.timestamp || '')) };
  },
  updateSession: async (id: string, data: { name?: string }) => {
    const owner = uid(), name = data.name?.trim().slice(0, 100);
    if (!name) return;
    await renameThread(owner, id, name);
    if ((await read(owner)).sessions.some(c => c.id === id))
      await change(s => { const chat = s.sessions.find(c => c.id === id); if (chat) chat.name = name; }, owner);
  },
  deleteSession: async (id: string) => {
    const owner = uid();
    await removeThread(owner, id);
    await change(s => { s.sessions = s.sessions.filter(chat => chat.id !== id); }, owner);
  },
  chat: async (data: Request): Promise<ChatResponse> => {
    const owner = uid(), user = auth.currentUser;
    if (!user || user.uid !== owner) throw new Error('Sign in again to ask a question.');
    const question = data.query.trim();
    if (!question || question.length > 1800) throw new Error('Enter a question of up to 1,800 characters.');
    // Keep opaque operation IDs across reloads. Never put reading text or answers in local storage.
    const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(
      JSON.stringify([data.class_id || '', data.continuing ? data.session_id : '', question])))), b => b.toString(16).padStart(2,'0')).join('');
    const key = 'rag.pending-turn.' + owner + '.' + fingerprint;
    const pending: { session: string; turn: string } = JSON.parse(sessionStorage.getItem(key) || 'null') ||
      { session: data.session_id || crypto.randomUUID(), turn: crypto.randomUUID() };
    sessionStorage.setItem(key, JSON.stringify(pending));
    try {
      const { content, citations } = await cloudStudyAnswer(user, question, data.class_id || null, pending.session, null, undefined,
        { turnId: pending.turn, continuing: Boolean(data.continuing), focus: data.focus });
      sessionStorage.removeItem(key);
      return { response: content, session_id: pending.session, chat_name: data.chat_name || question.slice(0,75),
        sources: citations.map(c => c.source), citations };
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status && status < 500 && status !== 425) sessionStorage.removeItem(key);
      throw e;
    }
  },
  getAPISettings: async () => ({
    ...(await read()).settings,
    local_model: false,
    has_api_key: false,
    shared_answers_available: true,
  }),
  updateAPISettings: async (supplied: Record<string, unknown>) =>
    change((s) => {
      if (typeof supplied.timezone === 'string') s.settings.timezone = supplied.timezone;
    }),
  sendFeedback: async (data: { type: string; message: string; email?: string }) =>
    change((s) => {
      s.feedback = [
        ...(s.feedback || []),
        { ...data, message: data.message.slice(0, 4000), at: new Date().toISOString() },
      ];
    }),
};

// Free Firebase Hosting serves the same class/chat UI using a private Firestore
// workspace and the on-device reader. The Python API remains the other transport.
import { doc, getDoc, getFirestore, runTransaction } from 'firebase/firestore';
import { auth } from '../config/firebase';
import { cloudAnswersEnabled, cloudStudyAnswer } from './cloudStudyChat';
import { answerStudyQuestion } from './deviceStudyChat';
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
import { evidenceAnswer, type ReadingReply } from './studyEvidence';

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
}
const empty = (): State => ({ classes: [], sessions: [], profile: {}, settings: {} });
const reference = (uid: string) => doc(getFirestore(), 'studyWorkspaces', uid);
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
    const value = edit(state);
    const json = JSON.stringify(state);
    if (new TextEncoder().encode(json).length > 480 * 1024)
      throw new Error('Your saved chat history is full. Remove an older chat to make room.');
    tx.set(ref, { version: 1, state: json });
    return value;
  });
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
  const questions = s.sessions.reduce(
    (n, chat) => n + chat.messages.filter((m) => m.role === 'user').length,
    0,
  );
  const firstDate = (dates: Array<string | undefined>) =>
    dates.filter((d): d is string => Boolean(d)).sort()[0] || null;
  const achievements = [
    {
      type: 'first_chat',
      name: 'First Steps',
      description: 'Start your first chat',
      points: 10,
      progress: s.sessions.length,
      unlocked_at: firstDate(s.sessions.map((chat) => chat.created_at)),
    },
    {
      type: 'upload_document',
      name: 'Knowledge Seeker',
      description: 'Add your first document',
      points: 15,
      progress: sources.length,
      unlocked_at: firstDate(sources.map((file) => file.savedAt)),
    },
    {
      type: 'create_class',
      name: 'Organization Master',
      description: 'Create your first class',
      points: 20,
      progress: s.classes.length,
      unlocked_at: firstDate(s.classes.map((course) => course.created_at)),
    },
  ].map((achievement) => ({ ...achievement, id: achievement.type, target: 1 }));
  const total_points = achievements.reduce((n, a) => n + (a.unlocked_at ? Number(a.points) : 0), 0);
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
      sessions_count: s.sessions.length,
      total_chats: s.sessions.length,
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
  domain_type?: string;
};
async function model(
  question: string,
  previous: string | undefined,
  sources: ReaderSource[],
  contextOnly = false,
) {
  const worker = new Worker('/passage-worker.js', { type: 'module' });
  try {
    return await new Promise<ReadingReply>((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data.kind === 'result') resolve(data);
        if (data.kind === 'error') reject(new Error(data.message));
      };
      worker.onerror = () => reject(new Error('The on-device model could not read the sources.'));
      worker.postMessage({
        question,
        previous,
        contextOnly,
        sources: sources.map(({ id, name, pages }) => ({ id, name, pages })),
      });
    });
  } finally {
    worker.terminate();
  }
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
  deleteClass: async (id: string) =>
    change((s) => {
      s.classes = s.classes.filter((c) => c.id !== id);
      s.sessions = s.sessions.filter((chat) => chat.class_id !== id);
    }),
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
  uploadDocument: async (file: File, _collection = 'database') => {
    const owner = uid(),
      source = await importSource(file);
    await saveSource(owner, source);
    return documentInfo(source, await read(owner));
  },
  getOriginal: async (id: string) => {
    const source = (await loadLibrary(uid(), false)).find((d) => d.id === id);
    if (!source) throw new Error('This document is no longer in your library.');
    return readOriginal(uid(), source);
  },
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
  getSessions: async () =>
    (await read()).sessions
      .map(summary)
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)),
  getSessionMessages: async (id: string) => ({
    messages: (await read()).sessions.find((s) => s.id === id)?.messages || [],
  }),
  updateSession: async (id: string, data: { name?: string }) =>
    change((s) => {
      const chat = s.sessions.find((c) => c.id === id);
      if (chat && data.name?.trim()) chat.name = data.name.trim().slice(0, 100);
    }),
  deleteSession: async (id: string) =>
    change((s) => {
      s.sessions = s.sessions.filter((c) => c.id !== id);
    }),
  chat: async (data: Request): Promise<ChatResponse> => {
    const owner = uid();
    const [state, library] = await Promise.all([read(owner), loadLibrary(owner, false)]);
    const course = state.classes.find((c) => c.id === data.class_id);
    if (data.class_id && !course) throw new Error('Choose a class that is still in your workspace.');
    const sources = course ? library.filter((d) => course.documents.includes(d.id)) : library;
    const id = data.session_id || crypto.randomUUID();
    const old = state.sessions.find((c) => c.id === id);
    if (old && old.class_id !== (course?.id ?? null)) throw new Error('Start a new chat in this class.');
    const question = data.query.trim();
    if (!question) throw new Error('Enter a question.');
    if (question.length > 640) throw new Error('Keep each question to 640 characters or fewer.');
    const currentUser = auth.currentUser;
    const useCloud = Boolean(currentUser && cloudAnswersEnabled(owner));
    const response: ReadingReply = sources.length
      ? await model(question, old?.query, sources, useCloud)
      : { result: null, query: question };
    let { content, citations } = evidenceAnswer(response, sources);
    if (useCloud && currentUser) {
      ({ content, citations } = await cloudStudyAnswer(
        currentUser,
        response.query,
        response.context || [],
        sources,
      ));
    } else if (!sources.length) {
      content = await answerStudyQuestion(question, old?.messages || []);
    }
    const now = new Date().toISOString();
    const chatName = await change((s) => {
      if (course && !s.classes.some((c) => c.id === course.id))
        throw new Error('This class was removed while the question was running.');
      let chat = s.sessions.find((c) => c.id === id);
      if (old && !chat) throw new Error('This conversation was removed.');
      if (
        chat &&
        (chat.messages.length !== (old?.messages.length || 0) || chat.class_id !== (course?.id ?? null))
      )
        throw new Error('This chat changed on another device. Reopen it to continue.');
      if (!chat) {
        chat = {
          id,
          name: question.slice(0, 75),
          class_id: course?.id ?? null,
          created_at: now,
          updated_at: now,
          messages: [],
        };
        s.sessions.push(chat);
      }
      chat.messages.push(
        { role: 'user', content: question, timestamp: now },
        { role: 'assistant', content, citations, timestamp: now },
      );
      chat.query = response.query;
      chat.updated_at = now;
      return chat.name;
    }, owner);
    return {
      response: content,
      session_id: id,
      chat_name: chatName,
      sources: citations.map((c) => c.source),
      citations,
    };
  },
  getAPISettings: async () => ({
    ...(await read()).settings,
    local_model: true,
    has_api_key: false,
    shared_answers_available: false,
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

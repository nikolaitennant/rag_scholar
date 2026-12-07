import catalogue from '../../../ios-native/RAGScholar/RAGScholar/ThemeCatalogue.json';
import { doc, getFirestore, type Transaction } from 'firebase/firestore';

export const themes = catalogue;
export const milestonePrices = { first_chat: 10, upload_document: 15, create_class: 20 } as const;
export type Milestone = keyof typeof milestonePrices;
export interface ThemeWallet {
  earned: Partial<Record<Milestone, string>>;
  owned: string[];
  active: string;
}
interface RewardState {
  profile?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  classes?: { created_at?: string }[];
  sessions?: { created_at?: string }[];
  themeRewards?: ThemeWallet;
}
export const workspaceRef = (owner: string) => doc(getFirestore(), 'studyWorkspaces', owner);

export function walletFor(state: RewardState, firstUpload?: string): ThemeWallet {
  const stored = state.themeRewards;
  const earliest = (rows?: { created_at?: string }[]) =>
    rows?.map(row => row.created_at).filter((d): d is string => Boolean(d)).sort()[0];
  const earned = { ...stored?.earned };
  const dates = { first_chat: earliest(state.sessions), upload_document: firstUpload, create_class: earliest(state.classes) };
  for (const key of Object.keys(milestonePrices) as Milestone[]) {
    const date = dates[key];
    if (date && (!earned[key] || date < earned[key]!)) earned[key] = date;
  }
  const owned = themes.filter(t => t.price > 0 && stored?.owned?.includes(t.id)).map(t => t.id);
  const active = owned.includes(stored?.active || '') ? stored!.active : 'classic';
  return { earned, owned, active };
}

export function rewardPoints(wallet: ThemeWallet) {
  const earned = (Object.keys(milestonePrices) as Milestone[]).reduce((sum, key) =>
    sum + (wallet.earned[key] ? milestonePrices[key] : 0), 0);
  const spent = themes.reduce((sum, theme) => sum + (wallet.owned.includes(theme.id) ? theme.price : 0), 0);
  return { earned, remaining: earned - spent };
}

export function selectTheme(wallet: ThemeWallet, id: string): ThemeWallet {
  const theme = themes.find(t => t.id === id);
  if (!theme) throw new Error('Choose a theme from the store.');
  if (theme.price === 0 || wallet.owned.includes(id)) return { ...wallet, active: id };
  if (rewardPoints(wallet).remaining < theme.price) throw new Error('You need more points to unlock this theme.');
  return { ...wallet, owned: [...wallet.owned, id], active: id };
}

export function persistState(tx: Transaction, owner: string, state: RewardState) {
  const json = JSON.stringify(state);
  if (new TextEncoder().encode(json).length > 480 * 1024)
    throw new Error('Your saved chat history is full. Remove an older chat to make room.');
  tx.set(workspaceRef(owner), { version: 1, state: json });
}

// The source and its first-upload achievement are committed together in the same transaction.
export async function creditUpload(tx: Transaction, owner: string, date: string) {
  const snap = await tx.get(workspaceRef(owner));
  const raw = snap.data()?.state;
  const state: RewardState = raw ? JSON.parse(raw) : { classes: [], sessions: [], profile: {}, settings: {} };
  if (!state.themeRewards?.earned?.upload_document) {
    state.themeRewards = walletFor(state, date);
    persistState(tx, owner, state);
  }
}

import { useEffect, useState } from 'react';
import { BookOpen, Check } from 'lucide-react';
import { applyStudyTheme, watchThemes } from '../services/studyWorkspace';
import { rewardPoints, themes, type ThemeWallet } from '../services/themeRewards';
import './ThemeStore.css';

export function useStudyThemes(owner: string | undefined, mode: 'light' | 'dark') {
  const [result, setResult] = useState<{ owner: string; wallet?: ThemeWallet; error?: string }>();
  useEffect(() => {
    if (!owner) return;
    return watchThemes(owner, wallet => setResult({ owner, wallet }),
      () => setResult({ owner, error: 'Your themes could not be loaded. Reopen the workspace to try again.' }));
  }, [owner]);
  const current = result?.owner === owner ? result : undefined;
  const active = themes.find(t => t.id === current?.wallet?.active);
  useEffect(() => {
    if (!active || active.id === 'classic') return;
    const root = document.documentElement;
    root.dataset.studyPalette = active.id;
    root.style.setProperty('--palette-accent', mode === 'dark' ? active.darkAccent : active.lightAccent);
    root.style.setProperty('--palette-paper', mode === 'dark' ? active.darkPaper : active.lightPaper);
    return () => {
      delete root.dataset.studyPalette;
      root.style.removeProperty('--palette-accent');
      root.style.removeProperty('--palette-paper');
    };
  }, [active, mode]);
  return current;
}

export function ThemeStore({ wallet, error, dark }: { wallet?: ThemeWallet; error?: string; dark: boolean }) {
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [previewId, setPreviewId] = useState<string>();
  if (!wallet) return <p role="status">{error || 'Loading your themes…'}</p>;
  const { remaining } = rewardPoints(wallet);
  const preview = themes.find(t => t.id === (previewId ?? wallet.active)) ?? themes[0];
  async function choose(id: string) {
    setBusy(id);
    setNotice('');
    try {
      await applyStudyTheme(id);
      setPreviewId(undefined);
      setNotice(themes.find(t => t.id === id)!.name + ' applied.');
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Your theme could not be saved. Try again.'); }
    finally { setBusy(''); }
  }
  return <section className="theme-store" aria-label="Workspace themes">
    <h3>Workspace themes</h3>
    <p>Preview a theme before spending points. Each unlock is yours on web and iPhone.</p>
    <figure className="theme-preview" aria-label={preview.name + ' preview'}
      style={{ color: dark ? preview.darkAccent : preview.lightAccent, backgroundColor: dark ? preview.darkPaper : preview.lightPaper }}>
      <figcaption>{preview.name} preview</figcaption>
      <div className="theme-preview-reading" aria-hidden="true">
        <BookOpen size={23} strokeWidth={1.6} />
        <span><strong>Reading list</strong><i /><i /></span>
      </div>
    </figure>
    <ul>{themes.map(t => {
      const active = wallet.active === t.id;
      const owned = t.price === 0 || wallet.owned.includes(t.id);
      const short = !owned && remaining < t.price;
      const action = active ? 'In use' : owned ? 'Apply' : short ? 'Need ' + (t.price - remaining) + ' more' : 'Unlock · ' + t.price + ' pts';
      return <li key={t.id}>
        <button type="button" className="theme-preview-choice" aria-label={'Preview ' + t.name}
          aria-pressed={preview.id === t.id} onClick={() => setPreviewId(t.id)}>
          <span aria-hidden="true" className="theme-swatch" style={{ backgroundColor: dark ? t.darkPaper : t.lightPaper, color: dark ? t.darkAccent : t.lightAccent }}><i/><i/></span>
        <span className="theme-name"><strong>{t.name}</strong><small>{owned ? (t.price ? 'Unlocked' : 'Included') : t.price + ' points'}</small></span>
        </button>
        <button type="button" className="theme-purchase" disabled={!!busy || active || short} aria-label={t.name + ' · ' + action}
          onClick={() => void choose(t.id)}>{active && <Check size={14} />}{busy === t.id ? 'Saving…' : !owned && !short ? 'Unlock' : action}</button>
      </li>;
    })}</ul>
    <div role="status" aria-live="polite">{notice}</div>
  </section>;
}

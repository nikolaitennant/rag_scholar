import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { ThemeToggle } from './ThemeToggle';
import './Reader.css';

interface LoginPageProps {
  onLogin: (email: string, password: string) => Promise<void>;
  onSignUp: (name: string, email: string, password: string) => Promise<void>;
  onResetPassword?: (email: string) => Promise<void>;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin, onSignUp, onResetPassword }) => {
  const { theme, themeMode, toggleTheme } = useTheme();
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  function switchMode(next: typeof mode) {
    setMode(next);
    setPassword('');
    setShowPassword(false);
    setError('');
    setNotice('');
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'reset') {
        await onResetPassword?.(email.trim());
        setNotice('Check your inbox for a password reset link.');
      } else if (mode === 'signup') {
        await onSignUp(name.trim(), email.trim(), password);
      } else {
        await onLogin(email.trim(), password);
      }
    } catch (reason) {
      const code = (reason as { code?: string })?.code;
      const messages: Record<string, string> = {
        'auth/invalid-credential': 'Check your email address and password.',
        'auth/user-not-found': 'Check your email address and password.',
        'auth/wrong-password': 'Check your email address and password.',
        'auth/email-already-in-use': 'An account already uses that email. Sign in or reset your password.',
        'auth/weak-password': 'Choose a password with at least six characters.',
        'auth/too-many-requests': 'Please wait a moment before trying again.',
        'auth/network-request-failed': 'Check your connection and try again.',
      };
      setError(messages[code || ''] || 'We couldn’t complete that request. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const action = mode === 'login' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset email';
  return <main className="reader-entry study-entry" data-theme={theme}>
    <header className="reader-masthead">
      <span className="reader-wordmark"><img src="/study/icon.png" width="36" height="36" alt="" /> RAG Scholar</span>
      <ThemeToggle theme={theme} themeMode={themeMode} onToggle={toggleTheme} />
    </header>
    <div className="reader-entry-grid">
      <section className="reader-intro">
        <h1>Your study workspace.</h1>
        <p>Upload lecture notes, handouts and readings for each class. Ask a question about the material and open the cited page to check the answer.</p>
        <figure className="study-preview">
          <img src="/study/ios-home.webp?v=19" width="402" height="874" alt="Film Editing on iPhone, with a personal greeting, a Continue chat button, learning progress and recent chats." />
          <figcaption><a href="/study/ios-study-demo.mp4?v=19">Watch the iPhone walkthrough <span aria-hidden="true">↗</span></a></figcaption>
        </figure>
      </section>
      <section className="reader-access" aria-labelledby="reader-access-title">
        <h2 id="reader-access-title">{mode === 'login' ? 'Welcome back' : mode === 'signup' ? 'Create your workspace' : 'Reset your password'}</h2>
        <p>{mode === 'login' ? 'Sign in to your classes and conversations.' : mode === 'signup'
          ? 'Your classes and saved chats follow you between devices.' : 'We’ll email you a link to set a new password.'}</p>
        <form onSubmit={submit}>
          {mode === 'signup' && <label>Full name
            <input required type="text" autoComplete="name" value={name} placeholder="Enter your full name"
              onChange={event => setName(event.target.value)} /></label>}
          <label>Email address
            <input required type="email" autoComplete="email" value={email} placeholder="Enter your email"
              onChange={event => setEmail(event.target.value)} /></label>
          {mode !== 'reset' && <div>
            <label htmlFor="reader-password">Password</label>
            <div className="reader-password">
              <input id="reader-password" type={showPassword ? 'text' : 'password'} required
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password} placeholder="Enter your password" onChange={event => setPassword(event.target.value)} />
              <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            </div>
            {mode === 'login' && onResetPassword && <button type="button" className="reader-forgot"
              onClick={() => switchMode('reset')}>Forgot your password?</button>}
          </div>}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          <button className="reader-submit" disabled={busy} type="submit">{busy ? 'Please wait…' : action}</button>
        </form>
        <button type="button" className="reader-switch" disabled={busy}
          onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}>
          {mode === 'login' ? 'Need an account? Sign up' : mode === 'signup' ? 'Already have an account? Sign in' : 'Back to sign in'}
        </button>
        <a className="study-demo-link" href="/reader">Preview the document reader <span aria-hidden="true">↗</span></a>
      </section>
    </div>
  </main>;
};

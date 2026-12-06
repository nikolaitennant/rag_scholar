import React, { useState } from 'react';
import { BookOpen, FileUp } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import './Reader.css';

const sampleName = 'Ingenuity flight note.md';
const sampleQuestion = 'How long was Ingenuity airborne on its first flight?';

interface LibraryUploadProps {
  onUpload: (file: File) => Promise<void>;
  onAsk: (question: string) => void;
  busy: boolean;
  filenames: string[];
}

export function LibraryUpload({ onUpload, onAsk, busy, filenames }: LibraryUploadProps) {
  const { theme } = useTheme();
  const [loadingSample, setLoadingSample] = useState(false);
  const [sampleError, setSampleError] = useState('');
  const disabled = busy || loadingSample;
  async function addSample() {
    setLoadingSample(true);
    setSampleError('');
    try {
      const response = await fetch('/examples/ingenuity-flight-note.md');
      if (!response.ok || response.headers.get('content-type')?.includes('text/html')) {
        throw new Error('Sample unavailable');
      }
      await onUpload(new File([await response.blob()], sampleName, { type: 'text/markdown' }));
    } catch {
      setSampleError('The sample could not be opened. Try again or add your own document.');
    } finally {
      setLoadingSample(false);
    }
  }

  let status = 'Ask a study question, or add readings for answers with citations.';
  if (filenames.length === 1) status = 'Ready to ask about ' + filenames[0];
  if (filenames.length > 1) status = filenames.length + ' documents available';
  if (disabled) status = 'Reading your document…';

  return <section className="reader-start" data-theme={theme} aria-label="Document library">
    <h2>Class materials</h2>
    <p role="status">{status}</p>
    <div className="reader-actions">
      <label className="reader-upload">
        <FileUp size={17} aria-hidden="true" />Add a document
        <input className="sr-only" aria-label="Add a document" type="file" accept=".pdf,.docx,.txt,.md"
          disabled={disabled} onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void onUpload(file);
          }} />
      </label>
      {filenames.length === 0 && <button type="button" onClick={addSample} disabled={disabled}>
        <BookOpen size={16} aria-hidden="true" />Try a sample document</button>}
    </div>
    {filenames.includes(sampleName) && <button type="button" className="reader-question"
      disabled={disabled} onClick={() => onAsk(sampleQuestion)}>{sampleQuestion}</button>}
    <details className="reader-mode"><summary>How study answers work</summary>
      <p>GPT-6.2 Sol searches the readings in this workspace. Open a citation to see the original passage. Each account includes five questions a day.</p>
    </details>
    {sampleError && <p role="alert">{sampleError}</p>}
  </section>;
}

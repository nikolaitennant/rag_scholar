import React from 'react';

export function LibraryUpload({ onUpload, busy, filenames }: {
  onUpload: (file: File) => Promise<void>; busy: boolean; filenames: string[];
}) {
  return <div className="my-3 text-sm">
    <div className="mb-2" role="status">{busy ? 'Reading your document…' : filenames.length === 1
      ? 'Ready to ask about ' + filenames[0] : filenames.length ? filenames.length + ' documents available' : 'Add a source to ask your first question.'}</div>
    <label className="inline-flex items-center cursor-pointer underline underline-offset-4 focus-within:ring-2">
      Add a document
      <input className="sr-only" aria-label="Add a document" type="file" accept=".pdf,.docx,.txt,.md" disabled={busy}
        onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void onUpload(file); }} />
    </label>
  </div>;
}

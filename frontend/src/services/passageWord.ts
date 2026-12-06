import { Unzip, UnzipInflate } from 'fflate';

export async function readWord(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const limit = 4 * 1024 * 1024;
  const chunks: Uint8Array[] = [];
  let count = 0;
  let complete = false;
  const archive = new Unzip((entry) => {
    if (entry.name !== 'word/document.xml') return;
    if (entry.originalSize && entry.originalSize > limit)
      throw new Error('The Word document is too large to read on this device.');
    entry.ondata = (error, data, final) => {
      if (error) throw error;
      count += data.length;
      if (count > limit) throw new Error('The Word document is too large to read on this device.');
      chunks.push(data);
      complete = final;
    };
    entry.start();
  });
  archive.register(UnzipInflate);
  for (let off = 0; off < bytes.length; off += 8192) {
    archive.push(bytes.subarray(off, off + 8192), off + 8192 >= bytes.length);
  }
  if (!complete) throw new Error('Choose a readable .docx file.');
  const decoder = new TextDecoder();
  const xml = chunks.map((chunk) => decoder.decode(chunk, { stream: true })).join('') + decoder.decode();
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.querySelector('parsererror'))
    throw new Error('The text of this Word document could not be read.');
  return Array.from(document.getElementsByTagNameNS('*', 'p'), (paragraph) =>
    Array.from(paragraph.getElementsByTagNameNS('*', 't'), (node) => node.textContent).join(''),
  ).join('\n\n');
}

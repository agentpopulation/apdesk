// The fixed layout of the files folder (contracts/STORAGE.md): the same folders in every space, made on first use, and
// one short README.txt at the top that says what goes where. Names the modules already use are kept as they are.
import fs from 'node:fs/promises';
import path from 'node:path';

/** [folder, what goes in it]. The first four were made by the desk from the start; the rest are made here. */
export const LAYOUT = Object.freeze([
  ['reports', 'Reports and research your agents wrote'],
  ['tables', 'Tables and spreadsheets'],
  ['drafts', 'Drafts of mails, posts and letters, waiting for you'],
  ['inbox', 'Files you gave the desk, and files that arrived'],
  ['documents', 'Your own documents: letters, contracts, scans'],
  ['mail', 'Mail attachments the desk saved'],
  ['deals', 'Papers for deals: proposals, NDAs, MoUs, signed copies'],
  ['templates', 'Templates you reuse'],
  ['meetings', 'Meeting notes and recordings'],
  ['knowledge', 'What your agents may look things up in'],
].map(Object.freeze));

/** Folders some modules make for themselves when they first need them; named in the README so nothing is a surprise. */
export const MODULE_FOLDERS = Object.freeze([
  ['playbooks', 'Playbooks'], ['sites', 'Websites the desk built'], ['voice', 'Voice recordings'], ['sandbox', 'Work space for code the desk runs'],
]);

export const README = [
  'This folder holds the files of your desk.',
  '',
  ...LAYOUT.map(([f, d]) => `${f.padEnd(11)} ${d}`),
  '',
  'Some parts of the desk add a folder of their own when they first need one:',
  ...MODULE_FOLDERS.map(([f, d]) => `${f.padEnd(11)} ${d}`),
  '',
  'You may add your own folders and files here. Deleted files wait in the bin (Files, Bin) and can be put back.',
  'Backups include everything in this folder. Change where it is in Settings, Where your files are saved.',
  '',
].join('\r\n');

/** Make every folder of the layout and the README.txt, where they are missing. Nothing that exists is changed. */
export async function ensureLayout(workspace) {
  const made = [];
  await fs.mkdir(workspace, { recursive: true });
  for (const [f] of LAYOUT) {
    const dir = path.join(workspace, f);
    try { await fs.mkdir(dir); made.push(f); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  let readme = false;
  try { await fs.writeFile(path.join(workspace, 'README.txt'), README, { flag: 'wx' }); readme = true; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  return { made, readme };
}

import { makeBackup } from '../core/backup';
import { current } from './store';

function stamp(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Opens the phone's share sheet, or downloads the file where there is none. */
async function share(name: string, contents: string) {
  const json = new File([contents], `${name}.json`, { type: 'application/json' });
  // Some phones refuse to share .json files, so the same contents can also go as text.
  const text = new File([contents], `${name}.txt`, { type: 'text/plain' });
  const file = [json, text].find((candidate) => navigator.canShare?.({ files: [candidate] }));
  if (!file) return download(json);
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    // AbortError means the share sheet was closed without picking anything.
    if ((error as Error).name !== 'AbortError') download(json);
  }
}

export async function saveFile(name: string, contents: string) {
  // An app on the iPhone home screen has no downloads, so the share sheet saves the file there.
  if ((navigator as { standalone?: boolean }).standalone === true) return share(name, contents);
  download(new File([contents], `${name}.json`, { type: 'application/json' }));
}

export function exportBackup() {
  const now = new Date();
  return saveFile(`badminton-${stamp(now)}`, makeBackup(current(), now));
}

export function shareScores() {
  const now = new Date();
  return share(`badminton-${stamp(now)}`, makeBackup(current(), now));
}

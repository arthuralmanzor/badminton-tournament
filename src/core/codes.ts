// Without I, L, O and U, so a code read out loud or written down can't be mistaken.
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** The length of a code tells what it's for. */
export const SCORE_LENGTH = 12;
export const WATCH_LENGTH = 8;

/** One letter for each random byte. */
export const makeCode = (bytes: Uint8Array) => [...bytes].map((byte) => LETTERS[byte % 32]).join('');

/** Only digits, so it is quick to type and nobody uses the password of something else. */
export const isPasscode = (text: string) => /^\d{4,8}$/.test(text);

export const isCode = (text: string, length: number) => text.length === length && [...text].every((letter) => LETTERS.includes(letter));

export const showCode = (code: string) => code.match(/.{4}/g)!.join('-');

/** Reads a code out of a link, or as someone typed it. */
export function readCode(text: string): string | null {
  const code = text
    .replace(/^.*#\/join\//s, '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return isCode(code, SCORE_LENGTH) || isCode(code, WATCH_LENGTH) ? code : null;
}

// Review memo helpers. Format (docs/CONTRACT.md): `cc1|<slug>|<rating 1-5>|<comment>`, whole memo <= 256 UTF-8 bytes,
// '|' in the comment replaced by '/'. The server builds the memo from the request body; this only drives the UI counter.
export const MEMO_MAX_BYTES = 256;
const enc = new TextEncoder();

export const byteLen = (s: string): number => enc.encode(s).length;

export function memoPrefix(slug: string, rating: number): string {
  const r = rating >= 1 && rating <= 5 ? rating : 5;
  return `cc1|${slug}|${r}|`;
}

/** Cut `s` to at most `max` UTF-8 bytes without splitting a code point. */
export function trimToBytes(s: string, max: number): string {
  if (max <= 0) return '';
  if (byteLen(s) <= max) return s;
  let out = '';
  let used = 0;
  for (const ch of s) {
    const n = byteLen(ch);
    if (used + n > max) break;
    out += ch;
    used += n;
  }
  return out;
}

export function sanitizeComment(s: string): string {
  return s.replace(/\|/g, '/');
}

export function buildMemo(slug: string, rating: number, comment: string): string {
  const prefix = memoPrefix(slug, rating);
  return prefix + trimToBytes(sanitizeComment(comment.trim()), MEMO_MAX_BYTES - byteLen(prefix));
}

/** Bytes available for the comment itself, and how many it uses. */
export function commentBudget(slug: string, rating: number, comment: string) {
  const max = MEMO_MAX_BYTES - byteLen(memoPrefix(slug, rating));
  const used = byteLen(sanitizeComment(comment.trim()));
  return { max, used, left: max - used, over: used > max };
}

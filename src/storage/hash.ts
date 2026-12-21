/** A fast 53-bit string hash (cyrb53), used to notice content changes. Not cryptographic. */
export function hashText(text: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + ':' + text.length.toString(36);
}

/**
 * A hash of all sources. Without an intro.json it's the three-file hash of
 * versions recorded before intro.json was a story file, so those still match.
 */
export function hashSources(s: {
  ink: string;
  characters: string;
  endings: string;
  intro?: string | null;
}): string {
  const parts = [hashText(s.ink), hashText(s.characters), hashText(s.endings)];
  if (s.intro != null) parts.push(hashText(s.intro));
  return parts.join('|');
}

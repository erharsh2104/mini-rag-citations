export interface Chunk {
  text: string;
  section: string;
  position: number;
  charStart: number;
  charEnd: number;
  tokens: number;
}

export interface ChunkOptions {
  chunkTokens: number;
  overlapRatio: number;
}

export const estimateTokens = (s: string): number => Math.ceil(s.length / 4);

const CHARS_PER_TOKEN = 4;

function normalize(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/[  ]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function findHeadings(text: string): { offset: number; title: string }[] {
  const out: { offset: number; title: string }[] = [];
  const re = /^#{1,6}[ ]+(.+?)[ ]*#*[ ]*$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push({ offset: m.index, title: m[1].trim() });
  return out;
}

function snapEnd(text: string, min: number, max: number): number {
  const window = text.slice(min, max);
  for (const sep of ["\n\n", "\n", ". ", "? ", "! ", " "]) {
    const idx = window.lastIndexOf(sep);
    if (idx > 0) return min + idx + sep.length;
  }
  return max;
}

export function chunkDocument(raw: string, opts: ChunkOptions): Chunk[] {
  const text = normalize(raw);
  if (!text) return [];

  const maxChars = Math.max(200, Math.floor(opts.chunkTokens * CHARS_PER_TOKEN));
  const overlapChars = Math.min(Math.floor(maxChars * opts.overlapRatio), Math.floor(maxChars / 2));
  const headings = findHeadings(text);

  const sectionAt = (offset: number): string => {
    let current = "";
    for (const h of headings) {
      if (h.offset <= offset) current = h.title;
      else break;
    }
    return current;
  };

  const chunks: Chunk[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxChars, text.length);
    if (end < text.length) end = snapEnd(text, start + Math.floor(maxChars * 0.6), end);

    const piece = text.slice(start, end);
    const trimmed = piece.trim();
    if (trimmed) {
      const lead = piece.length - piece.trimStart().length;
      chunks.push({
        text: trimmed,
        section: sectionAt(start + lead),
        position: chunks.length,
        charStart: start + lead,
        charEnd: start + lead + trimmed.length,
        tokens: estimateTokens(trimmed),
      });
    }
    if (end >= text.length) break;

    let next = Math.max(end - overlapChars, start + 1);
    const space = text.indexOf(" ", next);
    if (space !== -1 && space - next < 40 && space < end) next = space + 1;
    start = next;
  }
  return chunks;
}

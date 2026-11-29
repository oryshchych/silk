/**
 * Automatic internal links, applied to ALREADY SANITISED html when a page renders. A keyword of the page's language becomes a link to a
 * product or category of this shop, under these rules (each pinned by a test):
 *  - at most `AUTO_LINK_MAX_PER_PAGE` links in the whole page, the FIRST whole-word occurrence of a keyword, longer keywords first;
 *  - only in plain text: never inside an existing link, a heading or a quote, and never across a tag;
 *  - the keyword is matched as a whole word (letters and digits on both sides break it), case-insensitively;
 *  - the link text is the page's own text, kept as it is (already escaped); the target comes from the admin table, which the database
 *    restricts to `/product/<slug>` and `/category/<slug>`, made local to the page's language;
 *  - the result is a pure function of the html, the keywords and the language: nothing about a visitor enters it.
 */
import { AUTO_LINK_MAX_PER_PAGE, LINK_TARGET_PATTERN } from './cms';
import { localizedPath, type SiteLocale } from './seo';

export interface AutoLinkKeyword {
  keyword: string;
  targetPath: string;
}

const SKIP_INSIDE = new Set(['a', 'h2', 'h3', 'h4', 'blockquote']);
const TOKEN = /(<[^>]*>)/;
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;

interface Match {
  at: number;
  length: number;
  entry: AutoLinkKeyword;
}

export function applyAutoLinks(
  html: string,
  keywords: readonly AutoLinkKeyword[],
  locale: SiteLocale,
  max: number = AUTO_LINK_MAX_PER_PAGE,
): string {
  if (keywords.length === 0 || max <= 0) return html;
  // Longest first, so "lace bra" wins over "bra" where they overlap.
  const pending = keywords
    .filter((entry) => LINK_TARGET_PATTERN.test(entry.targetPath))
    .sort((a, b) => b.keyword.length - a.keyword.length);
  const used = new Set<string>();
  let links = 0;
  let depth = 0;
  return html
    .split(TOKEN)
    .map((part) => {
      if (part.startsWith('<')) {
        const tag = /^<\/?([a-z0-9]+)/i.exec(part)?.[1]?.toLowerCase();
        if (tag !== undefined && SKIP_INSIDE.has(tag)) {
          depth = part.startsWith('</') ? Math.max(0, depth - 1) : depth + 1;
        }
        return part;
      }
      if (depth > 0 || links >= max) return part;
      const lower = part.toLowerCase();
      // Lower-casing must not change lengths (a few characters do): positions would drift, so such a text node is skipped.
      if (lower.length !== part.length) return part;
      const accepted: Match[] = [];
      for (const entry of pending) {
        if (links + accepted.length >= max) break;
        if (used.has(entry.keyword.toLowerCase())) continue;
        const at = findWord(part, lower, entry.keyword.toLowerCase());
        if (at < 0) continue;
        const length = entry.keyword.length;
        if (accepted.some((m) => at < m.at + m.length && m.at < at + length)) continue;
        accepted.push({ at, length, entry });
      }
      let out = '';
      let cursor = 0;
      for (const match of accepted.sort((a, b) => a.at - b.at)) {
        used.add(match.entry.keyword.toLowerCase());
        links += 1;
        const href = localizedPath(locale, match.entry.targetPath);
        out += `${part.slice(cursor, match.at)}<a href="${href}">${part.slice(match.at, match.at + match.length)}</a>`;
        cursor = match.at + match.length;
      }
      return out + part.slice(cursor);
    })
    .join('');
}

/** How far an entity (`&amp;`, `&#8217;`) can reach on either side of a position: the longest named one is shorter than this. */
const ENTITY_REACH = 12;
/** Candidate positions looked at per keyword in one text node: a bound, so a hostile body cannot make the render quadratic. */
const MAX_CANDIDATES = 400;

/**
 * Index of the first whole-word, case-insensitive occurrence of `needle` in `text`, or -1. `lower` is `text` lower-cased once per node
 * (same length, checked by the caller). Never inside an entity (`&amp;`): only a bounded window around the position is inspected.
 */
function findWord(text: string, lower: string, needle: string): number {
  let from = 0;
  for (let tries = 0; tries < MAX_CANDIDATES && from <= lower.length - needle.length; tries += 1) {
    const at = lower.indexOf(needle, from);
    if (at < 0) return -1;
    const before = at === 0 ? '' : (text[at - 1] ?? '');
    const after = text[at + needle.length] ?? '';
    if (!WORD_CHAR.test(before) && !WORD_CHAR.test(after) && !insideEntity(text, at)) return at;
    from = at + 1;
  }
  return -1;
}

function insideEntity(text: string, at: number): boolean {
  const back = text.slice(Math.max(0, at - ENTITY_REACH), at);
  const amp = back.lastIndexOf('&');
  if (amp < 0 || !/^&[#a-z0-9]*$/i.test(back.slice(amp))) return false;
  return text.slice(at, at + ENTITY_REACH).includes(';');
}

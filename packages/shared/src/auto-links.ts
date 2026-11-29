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
import { AUTO_LINK_MAX_PER_PAGE } from './cms';
import { localizedPath, type SiteLocale } from './seo';

export interface AutoLinkKeyword {
  keyword: string;
  targetPath: string;
}

const SKIP_INSIDE = new Set(['a', 'h2', 'h3', 'h4', 'blockquote']);
const TOKEN = /(<[^>]*>)/;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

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
  const pending = [...keywords].sort((a, b) => b.keyword.length - a.keyword.length);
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
      const accepted: Match[] = [];
      for (const entry of pending) {
        if (links + accepted.length >= max) break;
        if (used.has(entry.keyword.toLowerCase())) continue;
        const at = findWord(part, entry.keyword);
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

/** Index of the first whole-word, case-insensitive occurrence of `keyword` in `text`, or -1. Never inside an entity (`&amp;`). */
function findWord(text: string, keyword: string): number {
  const haystack = text.toLowerCase();
  const needle = keyword.toLowerCase();
  // Lower-casing must not change lengths (a few characters do): positions would drift, so such a text node is skipped.
  if (haystack.length !== text.length) return -1;
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return -1;
    const before = at === 0 ? '' : (text[at - 1] ?? '');
    const after = text[at + needle.length] ?? '';
    const amp = text.lastIndexOf('&', at);
    const insideEntity =
      amp >= 0 && /^&[#a-z0-9]*$/i.test(text.slice(amp, at)) && text.indexOf(';', at) >= 0;
    if (!LETTER_OR_DIGIT.test(before) && !LETTER_OR_DIGIT.test(after) && !insideEntity) return at;
    from = at + 1;
  }
  return -1;
}

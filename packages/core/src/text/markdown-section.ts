/**
 * Cuts one section out of a Markdown file by its heading (specs/context-selection, AC-04). It is pure and total: it
 * scans lines, so the slice is the author's own text byte for byte, and it never throws. A heading inside a fenced code
 * block is not a heading.
 */

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The anchor GitHub gives a heading: lowercase letters and digits and `-`, spaces become `-`, punctuation is dropped. */
export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9 _-]/g, '')
    .trim()
    .replace(/ +/g, '-');
}

interface Found {
  readonly line: number;
  readonly level: number;
  readonly slug: string;
}

function headingsOf(lines: readonly string[]): readonly Found[] {
  const found: Found[] = [];
  let fence: string | undefined;
  lines.forEach((line, index) => {
    const marker = FENCE.exec(line)?.[1];
    if (marker !== undefined) {
      if (fence === undefined) {
        fence = marker;
      } else if (marker[0] === fence[0] && marker.length >= fence.length) {
        fence = undefined;
      }
      return;
    }
    if (fence !== undefined) {
      return;
    }
    const match = HEADING.exec(line);
    if (match !== null) {
      found.push({ line: index, level: (match[1] ?? '').length, slug: slugifyHeading(match[2] ?? '') });
    }
  });
  return found;
}

/**
 * The section whose heading has this slug: from that line up to, not including, the next heading of the same or a
 * higher level, or to the end of the file. When two headings share a slug the first wins. When none matches, the slugs
 * the file has, in order and without repeats, so the author can fix the anchor.
 */
export function extractMarkdownSection(
  markdown: string,
  slug: string,
): { readonly content: string } | { readonly availableSlugs: readonly string[] } {
  const lines = markdown.split(/\r\n|\n|\r/);
  const headings = headingsOf(lines);
  const at = headings.findIndex((heading) => heading.slug === slug);
  const start = headings[at];
  if (start === undefined) {
    return { availableSlugs: [...new Set(headings.map((heading) => heading.slug))] };
  }
  const end = headings.slice(at + 1).find((heading) => heading.level <= start.level)?.line ?? lines.length;
  return { content: lines.slice(start.line, end).join('\n').replace(/\n+$/, '') };
}

/**
 * Splits a git unified diff (`git diff --cached --binary HEAD`) by project-relative file path
 * (specs/path-ownership, AC-07, AC-12). Pure string parsing; never invokes git or touches disk.
 */

function normalizeDiffPath(raw: string): string {
  let path = raw.trim().replaceAll('\\', '/');
  while (path.startsWith('./')) {
    path = path.slice(2);
  }
  return path;
}

/** Unquotes a git C-quoted path (`"a/foo bar"`), or strips `a/` / `b/` prefix from an unquoted token. */
function unquoteGitToken(token: string): string {
  if (token.startsWith('"') && token.endsWith('"') && token.length >= 2) {
    const inner = token.slice(1, -1);
    const bytes: number[] = [];
    let i = 0;
    while (i < inner.length) {
      const ch = inner.charAt(i);
      if (ch === '\\' && i + 1 < inner.length) {
        const next = inner.charAt(i + 1);
        if (next >= '0' && next <= '7' && i + 3 < inner.length) {
          const oct = inner.slice(i + 1, i + 4);
          if (/^[0-7]{3}$/.test(oct)) {
            bytes.push(Number.parseInt(oct, 8));
            i += 4;
            continue;
          }
        }
        const escaped: Record<string, number> = {
          '\\': 0x5c,
          '"': 0x22,
          n: 0x0a,
          r: 0x0d,
          t: 0x09,
        };
        const mapped = escaped[next];
        if (mapped !== undefined) {
          bytes.push(mapped);
          i += 2;
          continue;
        }
      }
      const encoded = new TextEncoder().encode(ch);
      for (const b of encoded) {
        bytes.push(b);
      }
      i += 1;
    }
    return new TextDecoder().decode(new Uint8Array(bytes));
  }
  return token;
}

function stripSidePrefix(raw: string, prefix: 'a/' | 'b/'): string {
  const unquoted = unquoteGitToken(raw);
  return unquoted.startsWith(prefix) ? unquoted.slice(prefix.length) : unquoted;
}

/** Parses `diff --git <aPath> <bPath>` handling quoted paths and unquoted paths (including spaces). */
function parseDiffGitHeader(line: string): readonly string[] {
  const rest = line.slice('diff --git '.length).trim();
  if (rest === '') {
    return [];
  }
  const paths: string[] = [];
  if (rest.startsWith('"')) {
    // First token is quoted: scan to unescaped closing quote.
    let endA = 1;
    while (endA < rest.length) {
      if (rest.charAt(endA) === '\\') {
        endA += 2;
        continue;
      }
      if (rest.charAt(endA) === '"') {
        break;
      }
      endA += 1;
    }
    const tokenA = rest.slice(0, endA + 1);
    const tokenB = rest.slice(endA + 1).trim();
    if (tokenA !== '') {
      paths.push(normalizeDiffPath(stripSidePrefix(tokenA, 'a/')));
    }
    if (tokenB !== '') {
      paths.push(normalizeDiffPath(stripSidePrefix(tokenB, 'b/')));
    }
    return paths.filter((p) => p !== '');
  }
  // Unquoted `a/... b/...` (or `a/... "b/..."`).
  const quotedB = rest.indexOf(' "b/');
  if (quotedB >= 0) {
    const a = normalizeDiffPath(stripSidePrefix(rest.slice(0, quotedB), 'a/'));
    const b = normalizeDiffPath(stripSidePrefix(rest.slice(quotedB + 1), 'b/'));
    return [a, b].filter((p) => p !== '');
  }
  const split = rest.lastIndexOf(' b/');
  if (split >= 0) {
    const a = normalizeDiffPath(stripSidePrefix(rest.slice(0, split), 'a/'));
    const b = normalizeDiffPath(stripSidePrefix(rest.slice(split + 1), 'b/'));
    return [a, b].filter((p) => p !== '');
  }
  return [];
}

/** All project-relative paths touched by one `diff --git` file section (including renames and copies). */
function sectionPaths(section: string): readonly string[] {
  const found: string[] = [];
  const add = (raw: string): void => {
    const path = normalizeDiffPath(raw);
    if (path !== '' && path !== '/dev/null' && !found.includes(path)) {
      found.push(path);
    }
  };
  const lines = section.split(/\r?\n/);
  const header = lines[0] ?? '';
  for (const p of parseDiffGitHeader(header)) {
    add(p);
  }
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (line.startsWith('@@ ') || line.startsWith('GIT binary patch') || line.startsWith('Binary files ')) {
      break;
    }
    const moveHeader = line.match(/^(?:rename|copy) (?:from|to) (.+)$/);
    if (moveHeader?.[1] !== undefined) {
      add(unquoteGitToken(moveHeader[1].trim()));
    } else if (line.startsWith('--- ') && line !== '--- /dev/null') {
      add(stripSidePrefix(line.slice(4).trim(), 'a/'));
    } else if (line.startsWith('+++ ') && line !== '+++ /dev/null') {
      add(stripSidePrefix(line.slice(4).trim(), 'b/'));
    }
  }
  return found;
}

/** Splits a unified git diff into its per-file `diff --git` sections, preserving exact line endings. */
function splitSections(diff: string): readonly string[] {
  if (diff === '') {
    return [];
  }
  const sections: string[] = [];
  let start = 0;
  let pos = 0;
  while (pos < diff.length) {
    const nl = diff.indexOf('\n', pos);
    const lineEnd = nl < 0 ? diff.length : nl + 1;
    const line = diff.slice(pos, lineEnd);
    if (pos > start && line.startsWith('diff --git ')) {
      sections.push(diff.slice(start, pos));
      start = pos;
    }
    pos = lineEnd;
  }
  if (start < diff.length) {
    sections.push(diff.slice(start));
  }
  return sections;
}

/** Every unique project-relative path touched by a git unified diff, in order of appearance. */
export function diffPaths(diff: string): readonly string[] {
  const paths: string[] = [];
  for (const section of splitSections(diff)) {
    if (!section.startsWith('diff --git ')) {
      continue;
    }
    for (const path of sectionPaths(section)) {
      if (!paths.includes(path)) {
        paths.push(path);
      }
    }
  }
  return paths;
}

/**
 * Partitions a git unified diff into `matched` (file sections where any touched path satisfies `match`, including
 * either side of a rename) and `rest` (all other file sections). Each output stays a valid git patch.
 */
export function splitDiffByPaths(
  diff: string,
  match: (path: string) => boolean,
): { readonly matched: string; readonly rest: string } {
  let matched = '';
  let rest = '';
  for (const section of splitSections(diff)) {
    if (!section.startsWith('diff --git ')) {
      rest += section;
      continue;
    }
    const paths = sectionPaths(section);
    if (paths.some((path) => match(path))) {
      matched += section;
    } else {
      rest += section;
    }
  }
  return { matched, rest };
}

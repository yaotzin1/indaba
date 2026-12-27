/**
 * The pure half of a `write_file` step (specs/single-file-write): the task packet v1 shape, the form of a model's reply
 * and the failure a retry carries. Reading, hashing and writing files belong to the engine.
 */

const encoder = new TextEncoder();

/** The most bytes a packet's prompt may hold: the contract's 16384 of specification and 16384 of code. */
export const MAX_PACKET_PROMPT_BYTES = 32_768;
/** The most bytes a packet may allow a reply's content. */
export const MAX_PACKET_OUTPUT_BYTES = 262_144;
/** The most bytes of an earlier failure a retry is given (AC-12). */
export const WRITE_FAILURE_BYTES = 4000;

export const REPLY_OPENING = '<<<ISK_FILE';
export const REPLY_CLOSING = 'ISK_FILE>>>';

export interface TaskPacket {
  readonly target: {
    /** Relative to the step's directory, with `/` separators. */
    readonly path: string;
    /** The hash of the file the packet was compiled from; `null` for a file that did not exist. */
    readonly sha256: string | null;
  };
  readonly prompt: string;
  readonly maxOutputBytes: number;
  readonly packetSha256: string;
}

const SHA256 = /^[0-9a-f]{64}$/;
const FORBIDDEN_DIRECTORIES = new Set(['.git', '.isk', '.indaba']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether a target may never be written, whatever `fs.write` says (AC-14): not a plain relative path, inside a
 * directory that steers git, the Spec Kit or Indaba, or named so that Windows would open another file.
 */
export function isForbiddenWriteTarget(path: string): boolean {
  if (path === '' || path.includes('\0') || path.includes('\\') || path.startsWith('/')) {
    return true;
  }
  return path
    .split('/')
    .some(
      (part) =>
        part === '' ||
        part.includes(':') ||
        part.endsWith('.') ||
        part.endsWith(' ') ||
        FORBIDDEN_DIRECTORIES.has(part.toLowerCase()),
    );
}

/**
 * A packet file's parsed JSON, checked. The hash is not verified here: see `packetDigestInput`. The errors are fixed
 * sentences and repeat nothing from the packet.
 */
export function readTaskPacket(value: unknown): { readonly packet: TaskPacket } | { readonly error: string } {
  if (!isRecord(value) || value.version !== 1) {
    return { error: 'it is not a version 1 task packet' };
  }
  const { target, prompt, max_output_bytes: max, manifest } = value;
  if (!isRecord(target) || typeof target.path !== 'string') {
    return { error: 'it names no target path' };
  }
  const sha256 = target.sha256;
  if (sha256 !== null && !(typeof sha256 === 'string' && SHA256.test(sha256))) {
    return { error: 'its target hash is not a SHA-256 or null' };
  }
  if (typeof prompt !== 'string' || prompt === '') {
    return { error: 'it has no prompt' };
  }
  if (encoder.encode(prompt).length > MAX_PACKET_PROMPT_BYTES) {
    return { error: `its prompt is over ${MAX_PACKET_PROMPT_BYTES} bytes` };
  }
  if (typeof max !== 'number' || !Number.isSafeInteger(max) || max < 1 || max > MAX_PACKET_OUTPUT_BYTES) {
    return { error: `its max_output_bytes is not a whole number from 1 to ${MAX_PACKET_OUTPUT_BYTES}` };
  }
  const digest = isRecord(manifest) ? manifest.packet_sha256 : undefined;
  if (typeof digest !== 'string' || !SHA256.test(digest)) {
    return { error: 'it carries no packet hash' };
  }
  return {
    packet: { target: { path: target.path, sha256 }, prompt, maxOutputBytes: max, packetSha256: digest },
  };
}

/** The text `packet_sha256` is the SHA-256 of. */
export function packetDigestInput(packet: TaskPacket): string {
  const { path, sha256 } = packet.target;
  return ['1', String(packet.maxOutputBytes), path, sha256 ?? 'null', packet.prompt].join('\0');
}

/**
 * The file a reply holds (the packet contract, section 5). The reply starts with the opening line and ends with the
 * closing line, optionally followed by one newline. CRLF is read as LF, and the content keeps the newline of its last
 * line. Markers inside the content are content.
 */
export function parseFileReply(
  reply: string,
): { readonly content: string } | { readonly error: 'format_error' } {
  const text = reply.replaceAll('\r\n', '\n');
  const body = text.endsWith('\n') ? text.slice(0, -1) : text;
  const opening = `${REPLY_OPENING}\n`;
  if (!body.startsWith(opening) || !body.slice(REPLY_OPENING.length).endsWith(`\n${REPLY_CLOSING}`)) {
    return { error: 'format_error' };
  }
  return { content: body.slice(opening.length, -REPLY_CLOSING.length) };
}

/** The end of a failure in at most `maxBytes` UTF-8 bytes, cut on a character boundary (AC-12). */
export function failureTail(text: string, maxBytes: number = WRITE_FAILURE_BYTES): string {
  const characters = Array.from(text.trim());
  let bytes = 0;
  let start = characters.length;
  while (start > 0) {
    const size = encoder.encode(characters[start - 1] ?? '').length;
    if (bytes + size > maxBytes) {
      break;
    }
    bytes += size;
    start -= 1;
  }
  return characters.slice(start).join('');
}

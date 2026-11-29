import { RunnerUnavailableError } from '@indaba/core';

const NUL = '\0';

/**
 * A NUL ends a string on its way to the system: the argument would be cut short, and on Windows everything after it
 * dropped. So such a command is not started. The error carries nothing of the command: an argument can be a prompt.
 */
export function refuseNul(command: readonly string[]): void {
  if (command.some((part) => part.includes(NUL))) {
    throw new RunnerUnavailableError(
      'Cannot start the command: it holds a NUL character, which would cut it short.',
    );
  }
}

/**
 * Whether `node-pty` hands this command to the child as written. It starts a shell in place of an empty program name,
 * and on Windows it leaves some arguments unquoted: one that starts and ends with a quote is then split at every space
 * or tab, so the child may read the pieces as options, and a single space or tab disappears. Plain pipes carry those
 * arguments whole, and refuse an empty program name.
 */
export function ptyCarries(command: readonly string[]): boolean {
  return command[0] !== '' && !(process.platform === 'win32' && command.some(leftBare));
}

function leftBare(part: string): boolean {
  const quoted = part.length > 1 && part.startsWith('"') && part.endsWith('"');
  return (quoted && /[ \t]/.test(part)) || part === ' ' || part === '\t';
}

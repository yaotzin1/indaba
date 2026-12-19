import { randomBytes } from 'node:crypto';
import type { Clock, IdGenerator, Timer } from '@indaba/core';

/** The wall clock. Decision code never reads it directly; it receives a Clock. */
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/** Platform deadline timer. Decision code receives a Timer so timeout behaviour is deterministic in tests. */
export class SystemTimer implements Timer {
  after(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const onAbort = (): void => {
        clearTimeout(handle);
        resolve();
      };
      const handle = setTimeout(
        () => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        },
        Math.max(0, ms),
      );
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }
}

export class RandomIdGenerator implements IdGenerator {
  next(hexLength: number): string {
    if (!Number.isInteger(hexLength) || hexLength < 1) {
      throw new RangeError('hexLength must be a positive integer.');
    }
    return randomBytes(Math.ceil(hexLength / 2))
      .toString('hex')
      .slice(0, hexLength);
  }
}

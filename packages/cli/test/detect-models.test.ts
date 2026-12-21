import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findOwnProgram } from '../src/run-control/detect-models.js';

describe('finding the program of your own agent (specs/assistant-own-agent, AC-02)', () => {
  const name = process.platform === 'win32' ? 'node.exe' : 'node';
  const options = { env: process.env, roots: [tmpdir()] };

  it('takes a full path to a program and a name on PATH', () => {
    expect(findOwnProgram(process.execPath, options)).toBe(process.execPath);
    expect(findOwnProgram(name, options)?.toLowerCase()).toContain('node');
  });

  it('refuses what is not there, a relative path, a folder and a batch file', () => {
    for (const wrong of ['no-such-agent-here', './node', tmpdir(), join(tmpdir(), 'none.exe')]) {
      expect(findOwnProgram(wrong, options)).toBeUndefined();
    }
    expect(
      findOwnProgram(process.execPath.replace(/\.exe$/, '.cmd'), { ...options, platform: 'win32' }),
    ).toBeUndefined();
  });
});

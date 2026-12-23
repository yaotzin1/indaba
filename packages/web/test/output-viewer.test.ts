// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_OUTPUT_LINES } from '../src/run-model.js';
import { COPY_NOTICE_MS, OutputViewer } from '../src/ui/OutputViewer.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const lines = ['alpha', 'Beta', 'gamma beta', 'delta'];
const view = (extra: Partial<Parameters<typeof OutputViewer>[0]> = {}) =>
  render(h(OutputViewer, { lines, title: 'Output of this try', ...extra }));
const shown = (c: HTMLElement): string[] =>
  [...c.querySelectorAll('.output-box .ln')].map((line) => line.textContent ?? '');

describe('the output box (AC-12)', () => {
  it('draws the lines as text in a box that scrolls inside itself, and names it', () => {
    const { container } = view();
    expect(screen.getByRole('region', { name: 'Output of this try' })).toBeTruthy();
    expect(shown(container)).toEqual(lines);
    expect(container.querySelector('.output-box')?.getAttribute('tabindex')).toBe('0');
  });

  it('draws markup as text and gives diff and error lines a style on top of their own characters (AC-13)', () => {
    const hostile = `<img src=x on${'error'}=alert(1)>`;
    const { container } = view({
      lines: ['+added', '-removed', 'Expected: 1', 'Received: 2', 'TypeError: no', hostile],
    });
    expect(container.querySelector('img')).toBeNull();
    expect(shown(container)[0]).toBe('+added');
    expect(shown(container)[5]).toBe(hostile);
    expect(
      [...container.querySelectorAll('.output-box .ln')].map((l) => l.className.replace('ln ', '')),
    ).toEqual(['added', 'removed', 'expected', 'received', 'error', 'plain']);
    expect(container.querySelector('.ln.added')?.getAttribute('title')).toBe('added line');
    expect(container.querySelector('.ln.removed')?.getAttribute('title')).toBe('removed line');
  });

  it('wraps lines by default and stops when the box is turned off', () => {
    const { container } = view();
    expect(container.querySelector('.lines.wrap')).not.toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Wrap lines' }));
    expect(container.querySelector('.lines.wrap')).toBeNull();
    expect(container.querySelector('.lines')).not.toBeNull();
  });
});

describe('search', () => {
  it('marks the matches, says "n of m" and moves with Enter and Shift+Enter, round the ends', () => {
    const { container } = view();
    const input = screen.getByRole('searchbox', { name: 'Search output' });
    fireEvent.change(input, { target: { value: 'beta' } });
    expect(container.querySelectorAll('mark')).toHaveLength(2);
    expect(screen.getByText('1 of 2')).toBeTruthy();
    expect(container.querySelector('mark.current')?.textContent).toBe('Beta');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('2 of 2')).toBeTruthy();
    expect(container.querySelector('mark.current')?.textContent).toBe('beta');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('1 of 2')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(screen.getByText('2 of 2')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'a' });
    expect(screen.getByText('2 of 2')).toBeTruthy();
    // The same moves are on buttons.
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }));
    expect(screen.getByText('1 of 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous match' }));
    expect(screen.getByText('2 of 2')).toBeTruthy();
  });

  it('says 0 of 0 when nothing matches, sends nothing, and starts again from the first match on a new query', () => {
    const { container } = view();
    const input = screen.getByRole('searchbox', { name: 'Search output' });
    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(screen.getByText('0 of 0')).toBeTruthy();
    expect(container.querySelectorAll('mark')).toHaveLength(0);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('0 of 0')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next match' })).toBeNull();
    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: 'gamma' } });
    expect(screen.getByText('1 of 1')).toBeTruthy();
    fireEvent.change(input, { target: { value: '' } });
    expect(container.querySelectorAll('mark')).toHaveLength(0);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('marks text, never markup, in a line that holds some', () => {
    const { container } = view({ lines: ['<b>bold</b> and <b>more</b>'] });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search output' }), { target: { value: '<b>' } });
    expect(container.querySelectorAll('mark')).toHaveLength(2);
    expect(container.querySelector('b')).toBeNull();
    expect(shown(container)[0]).toBe('<b>bold</b> and <b>more</b>');
  });

  it('shows the Markdown of a reply until the person searches, then the lines that can be marked', () => {
    const { container } = view({ lines: ['# Title', 'some text'], markdown: true });
    expect(container.querySelector('.markdown h2')?.textContent).toBe('Title');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search output' }), { target: { value: 'text' } });
    expect(container.querySelector('.markdown')).toBeNull();
    expect(container.querySelectorAll('mark')).toHaveLength(1);
  });
});

describe('copy', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('copies the whole output, not the part on screen, and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const many = Array.from({ length: MAX_OUTPUT_LINES + 3 }, (_, i) => `line ${i}`);
    const { container } = view({ lines: many });
    expect(shown(container)).toHaveLength(MAX_OUTPUT_LINES);
    expect(screen.getByText('3 more lines are not shown. Copy copies all of them.')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(writeText).toHaveBeenCalledWith(many.join('\n'));
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(COPY_NOTICE_MS);
    });
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  });

  it('says "Could not copy" for three seconds when the clipboard refuses', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('no')) } });
    view();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(screen.getByRole('button', { name: 'Could not copy' })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(COPY_NOTICE_MS - 1);
    });
    expect(screen.getByRole('button', { name: 'Could not copy' })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  });

  it('says it could not copy where the browser has no clipboard', () => {
    vi.stubGlobal('navigator', {});
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(screen.getByRole('button', { name: 'Could not copy' })).toBeTruthy();
  });

  it('shows the singular when one line is left out', () => {
    const many = Array.from({ length: MAX_OUTPUT_LINES + 1 }, (_, i) => `l${i}`);
    view({ lines: many });
    expect(screen.getByText('1 more line is not shown. Copy copies all of them.')).toBeTruthy();
  });
});

describe('expand', () => {
  it('opens the same output in a dialog with the same toolbar, and Escape closes it', () => {
    view({ markdown: false });
    fireEvent.click(screen.getByRole('button', { name: 'Expand' }));
    const dialog = screen.getByRole('dialog', { name: 'Expanded: Output of this try' });
    expect(within(dialog).getByRole('searchbox', { name: 'Search output' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(within(dialog).getByRole('checkbox', { name: 'Wrap lines' })).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Expand' })).toBeNull();
    expect([...dialog.querySelectorAll('.output-box .ln')].map((l) => l.textContent)).toEqual(lines);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('jumping to a line', () => {
  it('marks the line it was asked to show and scrolls the box to it', () => {
    const { container, rerender } = view({ focus: { line: 2, token: 1 } });
    expect(container.querySelector('.ln.focused')?.textContent).toBe('gamma beta');
    const box = container.querySelector<HTMLElement>('.output-box');
    const line = container.querySelector<HTMLElement>('[data-line="2"]');
    expect(box).not.toBeNull();
    expect(line).not.toBeNull();
    Object.defineProperty(line, 'offsetTop', { value: 120, configurable: true });
    rerender(h(OutputViewer, { lines, title: 'Output of this try', focus: { line: 2, token: 2 } }));
    expect(box?.scrollTop).toBe(112);
  });
});

// Reads Indaba's native trace spans, validated JSON replies, agent call records, board notes and debate transcripts.
// Works identically across `claude-code`, `acp` (JetBrains Junie), `antigravity`, `openrouter` and plugin runners.

import fs from 'node:fs';
import path from 'node:path';

export function parseReply(text) {
  if (typeof text !== 'string' || text.trim() === '') return undefined;
  const fenced = /^\s*```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/.exec(text);
  const body = fenced ? fenced[1] : text;
  try {
    return JSON.parse(body);
  } catch {
    const start = body.search(/[[{]/);
    const end = Math.max(body.lastIndexOf(']'), body.lastIndexOf('}'));
    if (start < 0 || end <= start) return undefined;
    try {
      return JSON.parse(body.slice(start, end + 1));
    } catch {
      return undefined;
    }
  }
}

function readJsonLines(filePath) {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

/** Locates the trace ID from CLI stdout or falls back to the trace `.jsonl` file in `.indaba/traces/`. */
export function findTraceId(dir, logText = '') {
  const matches = [...String(logText).matchAll(/\(trace ([0-9a-f]{16,64})\)/g)];
  if (matches.length > 0) return matches.at(-1)[1];
  const tracesDir = path.join(dir, '.indaba', 'traces');
  if (!fs.existsSync(tracesDir)) return undefined;
  const files = fs
    .readdirSync(tracesDir)
    .filter((name) => /^[0-9a-f]{16,64}\.jsonl$/.test(name))
    .sort();
  return files.at(-1)?.replace(/\.jsonl$/, '');
}

/** Parses `BOARD note:` entries from `.indaba/traces/<traceId>.board.jsonl`. */
export function readBoardNotes(dir, traceId) {
  const tracesDir = path.join(dir, '.indaba', 'traces');
  if (!fs.existsSync(tracesDir)) return [];
  const names = traceId
    ? [`${traceId}.board.jsonl`]
    : fs.readdirSync(tracesDir).filter((name) => name.endsWith('.board.jsonl'));
  const records = names.flatMap((name) => readJsonLines(path.join(tracesDir, name)));
  return records
    .filter((r) => r.type === 'post' && r.kind === 'note' && typeof r.text === 'string')
    .map((r) => {
      const match = /^(\S+?):(\d+)\s*\|\s*(?:(high|medium|low)\s*\|\s*)?(.*)$/is.exec(r.text.trim());
      if (!match) {
        return { path: '', line: 0, severity: 'medium', body: r.text.trim(), found_by: r.step_id ?? '' };
      }
      return {
        path: match[1],
        line: Number(match[2]),
        severity: (match[3] ?? 'medium').toLowerCase(),
        body: match[4].trim(),
        found_by: r.step_id ?? '',
      };
    });
}

/** Extracts debate rounds and convergence metadata from board records and spans. */
function readDebateTelemetry(dir, traceId, stepSpans) {
  const debateSpan = stepSpans.filter((s) => s.attributes?.['indaba.step.id'] === 'debate').at(-1);
  if (!debateSpan) return undefined;
  const boardFile = path.join(dir, '.indaba', 'traces', `${traceId}.board.jsonl`);
  const records = readJsonLines(boardFile);
  const turns = records.filter(
    (r) => r.type === 'post' && ['proposal', 'critique', 'agreement'].includes(r.kind),
  );
  const rounds = turns.reduce((max, r) => Math.max(max, Number(r.round) || 0), 0);
  const arbiterVerdict = debateSpan.attributes?.['indaba.arbiter.verdict'];
  return {
    rounds,
    turns: turns.length,
    convergedNaturally: arbiterVerdict === undefined && debateSpan.status === 'ok',
    arbiterVerdict: arbiterVerdict ?? null,
  };
}

/**
 * Reads all telemetry and the final structured reply of an Indaba benchmark run directly from `.indaba/`.
 */
export function readRunArtifacts(dir, logText, finalStepId) {
  const traceId = findTraceId(dir, logText);
  if (!traceId) {
    return {
      traceId: null,
      workflowStatus: 'MISSING_TRACE',
      cost: 'unknown',
      reportedCost: 0,
      costedCalls: 0,
      totalCalls: 0,
      models: [],
      runners: [],
      retries: 0,
      reply: undefined,
      rawReply: '',
      boardNotes: [],
      debate: undefined,
    };
  }

  const spans = readJsonLines(path.join(dir, '.indaba', 'traces', `${traceId}.jsonl`));
  const rootSpan = spans.find((s) => s.parent_span_id === null || String(s.name ?? '').startsWith('indaba.task '));
  const stepSpans = spans.filter((s) => typeof s.attributes?.['indaba.step.id'] === 'string');
  const callSpans = spans.filter((s) => s.attributes?.['gen_ai.operation.name'] === 'invoke_agent');

  const prices = callSpans
    .map((s) => s.attributes?.['indaba.cost.usd'])
    .filter((v) => typeof v === 'number' && Number.isFinite(v));
  const reportedCost = prices.reduce((a, b) => a + b, 0);
  const totalCalls = callSpans.length;
  const costedCalls = prices.length;
  // Never invent zero for an unpriced call: total cost is known only when every agent call reported or computed one.
  const cost = totalCalls > 0 && costedCalls === totalCalls ? reportedCost : 'unknown';

  const models = [
    ...new Set(
      callSpans
        .flatMap((s) => [s.attributes?.['gen_ai.response.model'], s.attributes?.['gen_ai.request.model']])
        .filter((m) => typeof m === 'string' && m !== ''),
    ),
  ];
  const runners = [
    ...new Set(
      callSpans.map((s) => s.attributes?.['indaba.runner']).filter((r) => typeof r === 'string' && r !== ''),
    ),
  ];

  const attemptsByStep = new Map();
  for (const span of stepSpans) {
    const id = span.attributes['indaba.step.id'];
    const attempt = Number(span.attributes['indaba.step.attempt'] ?? 1);
    attemptsByStep.set(id, Math.max(attemptsByStep.get(id) ?? 1, attempt));
  }
  const retries = [...attemptsByStep.values()].reduce((sum, maxAttempt) => sum + Math.max(0, maxAttempt - 1), 0);

  // Read the validated reply written by `reply_is_json`, falling back to `.calls/<spanId>.reply.txt` on failure.
  const finalSpans = stepSpans
    .filter((s) => s.attributes?.['indaba.step.id'] === finalStepId)
    .sort((a, b) => Number(a.attributes?.['indaba.step.attempt'] ?? 1) - Number(b.attributes?.['indaba.step.attempt'] ?? 1));
  const lastFinalSpan = finalSpans.at(-1);

  let rawReply = '';
  const replyRelPath = lastFinalSpan?.attributes?.['indaba.reply.path'];
  if (typeof replyRelPath === 'string') {
    const full = path.join(dir, replyRelPath);
    if (fs.existsSync(full)) rawReply = fs.readFileSync(full, 'utf8');
  }
  if (rawReply === '' && lastFinalSpan) {
    const childCalls = callSpans.filter((c) => c.parent_span_id === lastFinalSpan.span_id);
    const callFile = childCalls.at(-1)?.attributes?.['indaba.reply.file'];
    if (typeof callFile === 'string') {
      const full = path.join(dir, '.indaba', 'traces', callFile);
      if (fs.existsSync(full)) rawReply = fs.readFileSync(full, 'utf8');
    }
  }

  return {
    traceId,
    workflowStatus: rootSpan?.attributes?.['indaba.workflow.status'] ?? 'UNKNOWN',
    durationMs: rootSpan?.duration_ms ?? null,
    cost,
    reportedCost,
    costedCalls,
    totalCalls,
    models,
    runners,
    retries,
    reply: parseReply(rawReply),
    rawReply,
    boardNotes: readBoardNotes(dir, traceId),
    debate: readDebateTelemetry(dir, traceId, stepSpans),
  };
}

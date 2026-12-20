import { describe, expect, it } from 'vitest';
import {
  ContractViolationCode,
  checkQuestion,
  DEFAULT_QUESTION_CONTRACT,
  MAX_QUESTION_PART_LENGTH,
  type QuestionOption,
  type StructuredQuestion,
} from '../src/index.js';

const a: QuestionOption = { id: 'a', text: 'Keep it', consequence: 'Nothing changes' };
const b: QuestionOption = { id: 'b', text: 'Replace it', consequence: 'Callers must be updated' };
const good: StructuredQuestion = {
  context: 'Two callers use the old name.',
  options: [a, b],
  recommend: 'a',
  otherwise: 'I keep it.',
  repeated: [],
};
const codes = (change: Partial<StructuredQuestion>): string[] =>
  checkQuestion({ ...good, ...change }).map((v) => `${v.code}:${v.part}`);

describe('checkQuestion', () => {
  it('accepts a complete question', () => {
    expect(checkQuestion(good)).toEqual([]);
    expect(DEFAULT_QUESTION_CONTRACT).toEqual({ minOptions: 2, maxOptions: 5, maxQuestionBytes: 6000 });
  });

  it('returns exactly missing_all for a question with no part', () => {
    const empty = {
      context: undefined,
      options: [],
      recommend: undefined,
      otherwise: undefined,
      repeated: [],
    };
    expect(checkQuestion(empty)).toEqual([{ code: ContractViolationCode.MissingAll, part: 'question' }]);
  });

  it('reports every violation that applies, and never missing_all, once one part is there', () => {
    expect(codes({ options: [], recommend: ' ', otherwise: undefined })).toEqual([
      'too_few_options:options',
      'missing_recommend:recommend',
      'missing_otherwise:otherwise',
    ]);
    expect(codes({ context: '   ' })).toEqual(['missing_context:context']);
  });

  it('bounds the number of options', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, text: `t${id}`, consequence: 'x' }));
    expect(codes({ options: many })).toEqual(['too_many_options:options']);
    expect(codes({ options: many.slice(0, 5) })).toEqual([]);
    expect(codes({ options: [a] })).toEqual(['too_few_options:options']);
  });

  it('checks ids, duplicates and consequences', () => {
    for (const id of ['', 'A', 'has space', 'x'.repeat(21)]) {
      expect(codes({ options: [a, { ...b, id }] })).toEqual(['bad_option_id:options']);
    }
    expect(codes({ options: [a, { ...b, id: 'x'.repeat(20) }] })).toEqual([]);
    expect(codes({ options: [a, { ...b, id: 'a' }] })).toEqual(['duplicate_option:options']);
    expect(codes({ options: [a, { ...b, text: '  KEEP IT ' }] })).toEqual(['duplicate_option:options']);
    expect(codes({ options: [a, { ...b, consequence: ' ' }] })).toEqual([
      'option_without_consequence:options',
    ]);
    expect(codes({ options: [a, { ...b, consequence: 'replace IT ' }] })).toEqual([
      'option_without_consequence:options',
    ]);
    expect(codes({ options: [a, { ...b, text: ' ' }] })).toEqual(['option_without_consequence:options']);
  });

  it('requires the recommendation to name an option', () => {
    expect(codes({ recommend: 'z' })).toEqual(['recommend_not_an_option:recommend']);
  });

  it('reports a repeated part and does not use its value', () => {
    expect(codes({ recommend: 'z', context: '', repeated: ['recommend', 'context'] })).toEqual([
      'repeated_part:recommend',
      'repeated_part:context',
    ]);
  });

  it('limits a part in code points', () => {
    const fits = '\u{1F600}'.repeat(MAX_QUESTION_PART_LENGTH);
    const loose = { ...DEFAULT_QUESTION_CONTRACT, maxQuestionBytes: 100_000 };
    expect(checkQuestion({ ...good, context: fits }, loose)).toEqual([]);
    const long = 'x'.repeat(MAX_QUESTION_PART_LENGTH + 1);
    expect(codes({ context: long })).toEqual(['part_too_long:context']);
    expect(codes({ otherwise: long })).toEqual(['part_too_long:otherwise']);
    expect(codes({ options: [a, { ...b, consequence: long }] })).toEqual(['part_too_long:options']);
  });

  it('limits the whole question in UTF-8 bytes', () => {
    // 1-, 2-, 3- and 4-byte characters: 10 bytes for each group.
    const wide = 'xé€\u{1F600}';
    expect(codes({ context: wide.repeat(400), otherwise: wide.repeat(100) })).toEqual([]);
    expect(codes({ context: wide.repeat(400), otherwise: wide.repeat(200) })).toEqual([
      'question_too_long:question',
    ]);
  });

  it('never returns text of the question', () => {
    const result = checkQuestion({ ...good, recommend: 'SENTINEL', context: 'SENTINEL'.repeat(900) });
    expect(JSON.stringify(result)).not.toContain('SENTINEL');
  });
});

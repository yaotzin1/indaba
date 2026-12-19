/**
 * The contract of a question a person can answer in one move (specs/question-contract). The check is structural: it
 * tests that the parts are there and bounded, and does not judge whether the question is a good one (AC-07). It is pure,
 * and nothing it returns holds text of the question (AC-06). The caller cleans and redacts the text first (AC-08).
 */

/** The part limit of a question, in code points, shared with agent-conversation AC-55 (AC-08). */
export const MAX_QUESTION_PART_LENGTH = 2000;

/** Closed set (AC-06, section 5 of the spec). */
export const ContractViolationCode = {
  MissingAll: 'missing_all',
  MissingContext: 'missing_context',
  TooFewOptions: 'too_few_options',
  TooManyOptions: 'too_many_options',
  DuplicateOption: 'duplicate_option',
  BadOptionId: 'bad_option_id',
  OptionWithoutConsequence: 'option_without_consequence',
  MissingRecommend: 'missing_recommend',
  RecommendNotAnOption: 'recommend_not_an_option',
  MissingOtherwise: 'missing_otherwise',
  RepeatedPart: 'repeated_part',
  PartTooLong: 'part_too_long',
  QuestionTooLong: 'question_too_long',
} as const;
export type ContractViolationCode = (typeof ContractViolationCode)[keyof typeof ContractViolationCode];

/** Which part a violation concerns; never carries text of the question. */
export interface ContractViolation {
  readonly code: ContractViolationCode;
  readonly part: 'context' | 'options' | 'recommend' | 'otherwise' | 'question';
}

/** As read, not as validated: `id` may be malformed and `consequence` empty (AC-03). */
export interface QuestionOption {
  readonly id: string;
  readonly text: string;
  readonly consequence: string;
}

/**
 * The parts of a question. A part that was absent is `undefined` (options: empty). A part that appeared more than once is
 * listed in `repeated` and its value is the first one read, which the check never uses (AC-04).
 */
export interface StructuredQuestion {
  readonly context: string | undefined;
  readonly options: readonly QuestionOption[];
  readonly recommend: string | undefined;
  readonly otherwise: string | undefined;
  readonly repeated: readonly ('context' | 'recommend' | 'otherwise')[];
}

/** The limits of the check. */
export interface QuestionContract {
  readonly minOptions: number;
  readonly maxOptions: number;
  /** UTF-8 bytes of all parts together (AC-08). */
  readonly maxQuestionBytes: number;
}

export const DEFAULT_QUESTION_CONTRACT: QuestionContract = Object.freeze({
  minOptions: 2,
  maxOptions: 5,
  maxQuestionBytes: 6000,
});

const OPTION_ID = /^[a-z0-9_-]{1,20}$/;

const isBlank = (value: string | undefined): boolean => value === undefined || value.trim() === '';

/** Trimmed and case-folded (AC-07); upper then lower case also joins pairs such as `ß` and `SS`. */
const folded = (value: string): string => value.trim().toUpperCase().toLowerCase();

const tooLong = (value: string): boolean => [...value].length > MAX_QUESTION_PART_LENGTH;

function utf8Bytes(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

function isEmptyQuestion(question: StructuredQuestion): boolean {
  return (
    question.context === undefined &&
    question.options.length === 0 &&
    question.recommend === undefined &&
    question.otherwise === undefined &&
    question.repeated.length === 0
  );
}

/**
 * AC-06, AC-07: the violations of a question, each code and part at most once; an empty list means it meets the
 * contract. A question with no part at all gives exactly `missing_all`.
 */
export function checkQuestion(
  question: StructuredQuestion,
  contract: QuestionContract = DEFAULT_QUESTION_CONTRACT,
): readonly ContractViolation[] {
  const Code = ContractViolationCode;
  if (isEmptyQuestion(question)) {
    return [{ code: Code.MissingAll, part: 'question' }];
  }

  const violations: ContractViolation[] = [];
  const add = (code: ContractViolationCode, part: ContractViolation['part']): void => {
    if (!violations.some((v) => v.code === code && v.part === part)) {
      violations.push({ code, part });
    }
  };

  const { options } = question;
  const repeated = new Set(question.repeated);
  for (const part of repeated) {
    add(Code.RepeatedPart, part);
  }

  /** A part that was repeated has no value the check may use (AC-04). */
  const single = (
    part: 'context' | 'recommend' | 'otherwise',
    missing: ContractViolationCode,
  ): string | undefined => {
    if (repeated.has(part)) {
      return undefined;
    }
    const value = question[part];
    if (value === undefined || isBlank(value)) {
      add(missing, part);
      return undefined;
    }
    if (tooLong(value)) {
      add(Code.PartTooLong, part);
    }
    return value;
  };

  single('context', Code.MissingContext);

  if (options.length < contract.minOptions) {
    add(Code.TooFewOptions, 'options');
  }
  if (options.length > contract.maxOptions) {
    add(Code.TooManyOptions, 'options');
  }
  const ids = new Set<string>();
  const texts = new Set<string>();
  for (const option of options) {
    if (!OPTION_ID.test(option.id)) {
      add(Code.BadOptionId, 'options');
    }
    const text = folded(option.text);
    if (ids.has(option.id) || (text !== '' && texts.has(text))) {
      add(Code.DuplicateOption, 'options');
    }
    ids.add(option.id);
    texts.add(text);
    // The closed set has no code for a blank text or for a consequence that repeats it: both say nothing about what
    // the option changes, so both are reported as an option without a consequence.
    if (text === '' || isBlank(option.consequence) || folded(option.consequence) === text) {
      add(Code.OptionWithoutConsequence, 'options');
    }
    if (tooLong(option.text) || tooLong(option.consequence)) {
      add(Code.PartTooLong, 'options');
    }
  }

  const recommend = single('recommend', Code.MissingRecommend);
  if (recommend !== undefined && !ids.has(recommend)) {
    add(Code.RecommendNotAnOption, 'recommend');
  }
  single('otherwise', Code.MissingOtherwise);

  const all = [
    question.context ?? '',
    ...options.flatMap((option) => [option.id, option.text, option.consequence]),
    question.recommend ?? '',
    question.otherwise ?? '',
  ];
  if (all.reduce((sum, value) => sum + utf8Bytes(value), 0) > contract.maxQuestionBytes) {
    add(Code.QuestionTooLong, 'question');
  }
  return violations;
}

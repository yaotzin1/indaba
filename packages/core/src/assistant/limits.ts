/** The bounds of the workflow assistant (specs/workflow-assistant, C-06): design choices that are not measured. */

/** Questions the assistant may ask for one request of the person (AC-06). */
export const MAX_QUESTIONS_PER_REQUEST = 5;
/** The most characters sent to the model in one call (AC-15). */
export const MAX_CONTEXT_CHARS = 200_000;
/** The most characters of the default context pack (AC-08). */
export const MAX_PACK_CHARS = 100_000;

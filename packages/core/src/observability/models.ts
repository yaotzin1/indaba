/** The parts of a model name: lower case, split at every character that is not a letter or a digit, empty parts dropped. */
function partsOf(name: string): readonly string[] {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((part) => part !== '');
}

/** Whether every part of `inner` occurs in `outer`, in order and next to each other. */
function within(inner: readonly string[], outer: readonly string[]): boolean {
  for (let start = 0; start + inner.length <= outer.length; start += 1) {
    if (inner.every((part, index) => outer[start + index] === part)) {
      return true;
    }
  }
  return false;
}

/**
 * Whether an agent tool ran another model than the one asked for (specs/model-mismatch-notice, C-03). Indaba keeps no
 * table of each tool's aliases: the two match when the parts of either occur, in order and next to each other, among
 * the parts of the other. So `haiku` matches `claude-haiku-5-5`, `4.5` matches `4-5`, and a dated id matches the undated
 * name a tool reports. That can miss a difference (`gpt-5` matches `gpt-5-mini`); the notice only informs, so a missed
 * one costs less than a false one. A name with no part (only separators) differs from every name. Nothing to compare
 * (either side undefined) is no difference. Pure.
 */
export function modelsDiffer(requested: string | undefined, reported: string | undefined): boolean {
  if (requested === undefined || reported === undefined) {
    return false;
  }
  const wanted = partsOf(requested);
  const ran = partsOf(reported);
  if (wanted.length === 0 || ran.length === 0) {
    return true;
  }
  return !within(wanted, ran) && !within(ran, wanted);
}

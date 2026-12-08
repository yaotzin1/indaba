/** The parts of a model name: lower case, split at every character that is not a letter or a digit, empty parts dropped. */
function partsOf(name: string): readonly string[] {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((part) => part !== '');
}

/**
 * Whether an agent tool ran another model than the one asked for (specs/model-mismatch-notice, C-03). Indaba keeps no
 * table of each tool's aliases: the two match when the parts of `requested` occur, in order and next to each other,
 * among the parts of `reported`, so `haiku` matches `claude-haiku-5-5` and `4.5` matches `4-5`. That can miss a
 * difference (`gpt-5` matches `gpt-5-mini`); the notice only informs, so a missed one costs less than a false one.
 * Nothing to compare (either side undefined) is no difference. Pure.
 */
export function modelsDiffer(requested: string | undefined, reported: string | undefined): boolean {
  if (requested === undefined || reported === undefined) {
    return false;
  }
  const wanted = partsOf(requested);
  const ran = partsOf(reported);
  if (wanted.length === 0) {
    return true;
  }
  for (let start = 0; start + wanted.length <= ran.length; start += 1) {
    if (wanted.every((part, index) => ran[start + index] === part)) {
      return false;
    }
  }
  return true;
}

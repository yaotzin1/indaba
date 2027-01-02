// Indaba plugin used by the `debate` benchmark arm.
//
// When two cross-examining reviewers do not reach unanimous AGREEMENT within four rounds, the `proceed` arbiter
// records an `accept` ruling so the debate's full `.indaba/artifacts/debate.transcript.md` is handed to the
// downstream `verify` step rather than stopping the workflow early. The trace records `indaba.arbiter.verdict`
// whenever arbitration was needed, so the benchmark distinguishes natural consensus from arbitrated completion.

import { Ruling, RulingSource, Verdict } from '../../packages/core/dist/index.js';

const proceed = {
  description: 'Hands an unconverged review debate transcript to the downstream verifier step.',
  async rule(request) {
    return new Ruling(
      Verdict.Accept,
      `Debate ended ${request.outcome} after ${request.rounds} round(s); passing transcript to verifier.`,
      RulingSource.Asked,
    );
  },
};

const plugin = {
  name: 'review-benchmark',
  register(host) {
    host.registerAdjudicator('proceed', proceed);
  },
};

export default plugin;

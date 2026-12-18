# API surface: debate-participant-failed

- `ConsensusOutcome` of `@indaba/core` gains `ParticipantFailed: 'participant_failed'` (a new union member).
- `AgentMessage` gains an optional fifth constructor argument and read-only field `failed?: boolean`.
- The value of `indaba.consensus.outcome` can be `participant_failed`.
- No workflow field and no command option is added.

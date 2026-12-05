# Events and span attributes: message-rendering

No new event and no new span. Two attributes are added to an existing span, slice 1.

| Attribute | Type | On | Set when | Value |
| :--- | :--- | :--- | :--- | :--- |
| `indaba.mesh.round` | int | `invoke_agent <runner>` | the call is one participant's reply in a debate step | the round, from 1 |
| `indaba.mesh.participant` | string | `invoke_agent <runner>` | as above | the role name from the workflow |

Both are set when the span starts, so a dashboard following a live run knows them before the reply arrives. They are
absent on every other agent call, on shell calls, and in traces written before this feature; a reader treats a missing
attribute as unknown (spec AC-04). Neither carries agent text or a secret: the round is a number and the role is a name
the workflow author wrote. The names are constants on `Tracer` in `@indaba/core`: `Tracer.ATTR_MESH_ROUND` and
`Tracer.ATTR_MESH_PARTICIPANT`.

`indaba.label` keeps its meaning (a display label, the role name for a debate call); the new participant attribute is the
one a reader should use to know who spoke.

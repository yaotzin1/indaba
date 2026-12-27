# Self-review: cost-source

> **Status**: reviewed by the author only. No debate and no second reviewer ran.

## 1. Boundary and layering

`core` gains one attribute name, `runners` reads the provider field, `engine` chooses between two figures and `tui`
formats them. No package gains an import.

## 2. Determinism and failure isolation

No clock or randomness is read. An unusable `cost` leaves the call as it was.

## 3. Public surface and semver

See `api-surface.md`. One existing test asserted that the table wins and now asserts the opposite.

## 4. Security

Only a finite number of at least 0 is taken from the response.

## 5. Observability and honest numbers

A failed or cut-off call still records no cost, although the provider may have billed it. A BYOK call of a model in the
table is priced from the table and marked `pricing_table`. The BYOK fields come from OpenRouter's documentation and were
not checked against a live response.

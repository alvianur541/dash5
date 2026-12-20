# Diagnostic checks and rollout

Run npm ci, npm run typecheck and npm test in cloudrun on Node 24.
The 40 synthetic identifiers × five checks in diagnostic-reliability.test.cjs verify
parsing and abstention only. They cannot measure answer accuracy.

## Staging first

- GROUNDING_MASK now defaults to on. Compare with explicit off in isolated replay.
  Check both SSE chunks and final text for unsupported numbers, missing valid values,
  condition swaps and user measurements. Measure TTFT and total latency. Do not roll
  out if any wrong critical number or wrong variant appears. The guard only covers
  recognized measurement formats. Metadata is not proof of serial applicability.
- PHOTO_FAULT_FIGURES defaults to off. Enable in staging with ENABLE_MANUAL_FIGURES
  and the existing model allowlist. Test one confirmed code, several codes,
  unreadable photos, conflicting titles, non-technician access and slow RPC.
  Suggestions are candidates only. They are not serial-verified instructions.
- Start fresh chats when switching real units. Explicit case boundaries trim context
  sent to the orchestrator, not persisted history, the browser cache or open voice sessions.
- Roll back the release if regression occurs. Disable the photo flag separately.

## Independent evaluation

Prepare 200 held-out cases with manual references checked by technicians:
40 faults, 40 symptoms, 30 specifications, 25 parts, 20 diagrams, 20 follow-ups,
15 monitor photos and 10 cases requiring clarification or abstention.
Keep cases and responses outside git. Use the same inputs for baseline and candidate.
Do not include names, serial numbers, credentials, images or raw customer messages.
Use approved exports only. No live ConSite connection is made.

Run node tools/field-eval.mjs /private/reviewed.json with an array of records like
this synthetic example (all reference fields are strings):

    [{"id":"case-01","source":"field","category":"spec","model":"ZX200-5G","reviewed":true,
      "expected":{"abstain":false,"document":"DEMO","page":"A-1","value":"2","unit":"mm","condition":"fixture"},
      "actual":{"abstain":false,"model":"ZX200-5G","document":"DEMO","page":"A-1","value":"2","unit":"mm","condition":"fixture","ttftMs":1000}}]

Sources: field, feedback or consite-export. These denote the source of the reviewed
case. They do not authorize access. A reviewer must normalize equivalent units and
verify actual claims from the transcript. Use expected.abstain=true for cases that
require clarification. Optional reference fields: revision, figure, faultCode, partNumber.
The scorer compares labeled fields only. Independently review extra unsupported
claims, procedure quality, safety, omissions and whether the diagram actually applies.
Output is grouped by model/category with p95 TTFT and IDs needing review.
Exit 1 indicates mismatches. Keep the review queue private. No automatic training.

LIVE_MANUAL_FIGURES defaults to off. When enabled alongside ENABLE_MANUAL_FIGURES
for allowlisted models and technician accounts, Live Voice can return figure
references to the chat UI via the existing authenticated lookup. Only answer text
is forwarded to the voice model. Verify display, asset ACLs, latency, interruption
and reconnect on staging. The voice model does not see the diagram pixels.

Use category keys fault, symptom, spec, parts, diagram, followup, photo, abstain.
Append --require-coverage after the filename to fail the run if any of the eight
minimum counts are missing. Coverage counts rows, not distinct technical scenarios.
Independence of cases and review of procedures remain human responsibilities.

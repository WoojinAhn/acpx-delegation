# Compatibility evidence

Validation date: 2026-11-16. This is an evidence record, not a guarantee that a
vendor update or a different account behaves identically.

## Runtime and provider versions

| Component | Tested version |
| --- | --- |
| acpx | 0.22.0, exact dependency and shipped lockfile |
| Node.js | 26.13.0 locally; Node 22 is the CI target |
| Grok Build | 1.0.77 (50ca579fa996) |
| Antigravity CLI | 1.5.9 |
| Devin CLI | 3000.12.57 (96542e930752) |
| Claude Code manifest validator / CLI help | 2.1.314 |
| Codex CLI help | 0.169.0 |

## Live provider checks

The helper used an isolated integration data directory and a temporary task cwd.
The tests used the installed CLIs and their existing authenticated accounts.
Each setup/model probe created an empty ACP session without inference. Task
prompts requested fixed markers or bounded capability checks; no project source
was delegated for modification.

| Capability | Grok | agy | Devin |
| --- | --- | --- | --- |
| ACP startup and cached authentication | Verified live | Verified live | Verified live |
| Fresh prompt and correlated settled result | Verified live | Verified live | Verified live through fresh CLI queue path |
| Exact model | Exact `grok-4.7` confirmed | `gemini-4-argon` + `high` confirmed | `swe-2-high` + `high`; `swe-2-flash-medium` confirmed |
| Read-only provider configuration | `plan` startup verified | `plan` confirmed | `ask` retained after empty-session recovery |
| File reading in read-only mode | Marker read live | Marker read live | Marker read live |
| Same-native-session continuation | Verified live | Verified live | Verified live |
| Explicit active cancellation | Settled `cancelled` live | Settled `cancelled` live | Settled `cancelled` live |

Read-only tests confirm the requested controls and file-reading path. They do not
prove universal write isolation, hostile-prompt resistance or an OS sandbox.
The controlled fixture tests cover protocol state transitions; vendor write-tool
permission denial is not independently tested. Write-capable execution is
configured but a live source-editing task is not part of this release check.

## Devin first-request behavior

The tested Devin CLI does not persist an empty native session before its first
prompt. Shared-runtime strict continuation correctly rejects reloading it. The
first request therefore uses acpx's public CLI and records its queue receipt;
the final native identity is bound only after a correlated settled result.

An initial integration probe exposed an acpx 0.22.0 interaction: re-supplying
`--model` on that CLI prompt caused model replacement to skip saved configuration
replay, including `mode=ask`. The final adapter selects and verifies the exact
model at creation and does not select it again during submission. Requested
mode/effort are explicitly saved even when already current. A live controlled
comparison confirmed that this preserves the selected model and read-only mode.
Continuation still uses the strict shared runtime and never this recovery path.

## Fixture and packaging checks

Local complete suite: `npm test` — **31 passed, 0 failed** (Node 26.13.0).

- Real pinned acpx with a controlled ACP agent: request/result correlation,
  cross-process recovery, observation expiry, warm/cold strict continuation,
  model/access mismatch, targeted cancellation, concurrent admission, uncertain
  launch and finite setup cleanup.
- Empty-session fixture: CLI queue acknowledgement, unknown acknowledgement,
  provisional identity, terminal-result preservation on binding failure,
  bootstrap cancellation and strict follow-up.
  The production configuration/submission adapters are exercised directly,
  including preservation of a non-default model, ask mode and high effort.
- Offline installer fixtures: exact pin and lock hash, atomic setup, concurrent
  installation, immutable package cache and no global dependency fallback.
- Host packaging: manifests, command/skill inventories, relative references and
  shipped runtime files. All eight native Codex skills passed the skill validator.
  Claude plugin and marketplace passed its strict native manifest validator.
- A real `setup --install` downloaded and loaded the shipped locked runtime in
  isolated integration storage. No existing host configuration was modified.

A complete installed Claude/Codex interaction, native worker scheduling and host
UI command discovery were not exercised. Command syntax was checked against the
installed host help; package discovery is supported by manifest/path validation.
The native-worker lifecycle is a host instruction contract, not a second runtime.

## Maintenance boundary

Re-run the fixture suite when changing the acpx pin. Re-run the affected live
cells when changing provider startup, model, permission or continuation behavior.
A version pin freezes neither provider binaries nor cloud APIs. Keep unverified
cells visible instead of treating one successful prompt as provider parity.

## Claude extension (2026-11-28, issue #7)

Source contract: acpx 0.22.0 names the upstream adapter range `^0.95.0` in its
registry. The integration uses the installed `claude-agent-acp` executable,
without acpx's npm download fallback. Inspection and isolated adapter probes
used `@agentclientprotocol/claude-agent-acp` 0.95.0; the installed Claude CLI
reported 2.1.332. See the [upstream adapter source](https://github.com/agentclientprotocol/claude-agent-acp/tree/v0.95.0/src)
and [acpx agent documentation](https://github.com/openclaw/acpx/blob/main/docs/agents.md);
current upstream documentation is not a substitute for the pinned contract.

| Capability | Observed evidence |
| --- | --- |
| Setup / model discovery without inference | Real adapter startup succeeded and returned five advertised IDs plus an `effort` control |
| Explicit model / effort / read-only mode | Public session metadata retained exact `sonnet`, `high`, `plan` through first CLI submission and final identity binding |
| Fresh execution | Initial request settled in authentication failure; a later explicit recheck returned a queue acknowledgement and correlated `completed` result with the exact requested marker |
| Authentication / inference | Initial OAuth expiry/refresh failure; later native and adapter CLI checks reported authenticated, and the production path completed a `sonnet` / `high` / read-only request |
| Successful strict resume, tool permissions, write task and cancellation | Unverified live; not exercised by the successful fresh-request recheck and covered separately by synthetic contract tests |
| Host manifests | Claude Code 2.1.332 strict validation passed for plugin and marketplace; nine command names include `rescue:claude` |
| Installed-host discovery / scheduling | Unverified; no installed host plugins were changed |

Setup/model discovery can succeed despite expired credentials. It is evidence of
startup and metadata access, not inference authorization. The failed request was
not resubmitted and no login was changed. Task-owned probe sessions were closed.

The successful recheck also occurred on 2026-11-28, after an explicit request to
check authentication again. It used adapter 0.95.0 and the same production fresh
submission path, with the exact response `CLAUDE_RESCUE_READY`. This is historical
evidence of fresh inference access, not a claim about current credentials or the
remaining live capabilities. No authentication changes were performed by the
integration, and the completed probe session was closed.

Claude Code writes a native conversation at its first prompt. A control applied
through a new adapter process can therefore replace an empty native session.
A real pre-prompt probe caught this as `SESSION_CHANGED`. Claude now reuses the
existing fresh-only CLI queue path: save controls even when already current,
allow native identity replacement only in the unused fresh scope, submit once
without repeating the model, and bind identity after the correlated settled
result. Subsequent prompts use strict shared-runtime continuation.

Read-only configures `plan` and acpx `approve-reads` with noninteractive denial.
The ACP policy approves requested read/search operations, not network research.
Claude-native settings, hooks and operations that do not request ACP permission
remain provider-controlled. This is not universal write/network isolation or an
OS sandbox. `allowedTools` is not used as a deny-all tool allowlist: in the SDK it
means automatic permission approval.

Final extension suite: `npm run check` (which runs `npm test`) — **42 passed,
0 failed**, Node 26.13.0. New Claude-shaped fixtures use the production profile,
configuration and first-submission adapters with the real pinned acpx runtime.
They cover model/effort rejection, advertised `default` effort, preferences,
empty-session replacement, correlated results, same-native warm/cold resume,
read/search approval versus edit/execute/fetch denial, write-mode approvals,
targeted cancellation and no automatic replacement after uncertain submission.
The cold tests verify distinct adapter process IDs. These permission results are
synthetic ACP requests, not proof that every native Claude tool requests approval.

The package inventory now has nine native Codex skills and nine Claude commands.
The isolated package help and relative entrypoint links pass, and native Claude
strict manifest validation passes. Its optional directory icon advisory is
pre-existing and unrelated to this extension. Independent review and the effort
correction are recorded in [implementation review](implementation-review.md).

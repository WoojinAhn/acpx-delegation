# Implementation review

A fresh independent Codex reviewer examined the source, specification, manifests
and tests without reading the specification review verdict. Review covered the
runtime boundary, provider configuration, host instructions and installer. The
reviewer did not invoke live providers or install the host package.

## Findings and disposition

| Finding | Resolution and evidence |
| --- | --- |
| Repeating the model on Devin's first CLI prompt skips saved mode/effort replay in acpx 0.22.0 | Select and verify the model at creation; inherit it at submission. Persist requested controls, including already-current values. Production-adapter fixture verifies a non-default model, ask mode and high effort through empty-session replacement. Live comparison confirmed the interaction. |
| Resume can target an older integration turn after a direct upstream request | Compare public `lastRequestId` with the selected receipt immediately before submission. Reviewer independently reproduced the old behavior; the regression now fails closed. |
| One malformed receipt prevents all status inspection | Return normal scoped rows and explicit unknown receipt IDs for inspection. Mutation remains conservative when the damaged receipt's scope cannot be established, because it may represent a newer request. |

The final focused re-review found no unresolved P1/P2 findings. It independently
ran the production-adapter bootstrap regression through the real pinned acpx and
confirmed retained model/mode/effort and same-native continuation. The complete
suite and live-provider evidence are coordinator verification, not claims made by
the reviewer.

## Reviewed implementation fingerprints

The implementation was reviewed before its first code commit. SHA-256 identifies
the reviewed files independently of the later documentation/packaging commit:

```text
executions.mjs  e410a8369678374f4da9c9046747a2b4dd30f1962daa2265fe03fa4f395d86f1
providers.mjs   a7075beeb2151ef63155d2645e8985c63328568c1721ac70481f7971fcb3011a
runtime.mjs     d5070296a6de25084b175bd55398750fea616c77b1b5a1812c38f4cbff664541
preferences.mjs 1d3eea0a015788ccf0c9f00364a4cb44d6f1084048394a68ee6ab7b7a0351e18
rescue.mjs      8bb3cdbd1eaa2517084d318565e4cce8d0d94cd655107b85ee6afe8098829379
executions.test.mjs 6c40d8cd79c58bf1f1dfc147832f3d9c072a37875b33ec220b26a
fixtures/agent.mjs  4f1c3e6fb53273eeb4dd9d9e3cee68cb8f3bee8305e40eba4e266a8c55a514a5
```

Runtime modules are under `plugins/rescue/scripts/lib`; the CLI is under
`plugins/rescue/scripts`. Host discovery remains a manifest/path validation claim,
not an installed-host UI observation. See [compatibility](compatibility.md).

## Claude extension review (issue #7, 2026-11-28)

A fresh independent native Codex reviewer inspected the complete change from
base `688187bdeda924550b10bb45da787e068ba19c5e`, including the new untracked
entrypoints and fixtures. The reviewer compared actual adapter 0.95.0 source,
pinned acpx 0.22.0 source and raw compatibility probe results. No live provider
prompt, login or installed-plugin change was performed by the reviewer.

| Finding | Disposition |
| --- | --- |
| P2: Claude advertised `effort=default`, but execution and preference validation rejected it | Confirmed with the adapter's exported effort builder and production profile validation. Allow the sentinel only for Claude, still require it to be advertised, and preserve it through preferences and cold resume. Existing providers retain their prior vocabulary. |

The coordinator raised that effort edge for investigation; the reviewer
independently reproduced it. The correction re-review found no remaining
blocking findings. It is a follow-up review by the same independent reviewer,
not another independent vote.

Reviewer-run checks:

- Initial candidate: `node --test --test-concurrency=1 tests/claude.test.mjs tests/providers.test.mjs tests/packaging.test.mjs`
  — 15 passed, 0 failed.
- Corrected candidate: `node --test --test-concurrency=1 tests/claude.test.mjs tests/providers.test.mjs`
  — 14 passed, 0 failed.

The corrected 21-file candidate was matched against its SHA-256 file manifest;
the manifest digest was
`decfd54145cc1dc3ca632deb78bbb5128c0425068867f943c51bc781b2781b14`.
Only factual review/verification documentation was appended after that review;
source, host instructions, manifests and tests retained reviewed contents.

Review and fixture success do not verify live Claude inference, live tool
enforcement or installed-host discovery. The initial real prompt settled as an
authentication failure; a subsequent user-requested fresh probe succeeded.
See the separately recorded [compatibility evidence](compatibility.md).

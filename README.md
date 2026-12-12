# Magpie Fingerprint

[简体中文](README.zh-CN.md) · [Magpie](https://github.com/yetone/magpie) · [lm-detector](https://github.com/Ikaleio/lm-detector)

This fork adds multi-account testing, automatic account monitoring, and a clear-history action. Upstream is [KaranocaVe/magpie-fingerprint](https://github.com/KaranocaVe/magpie-fingerprint).

Investigate suspected model substitution directly in Magpie. Compare numeric
response fingerprints across providers or repeat a run after a service changes.
The page reuses Magpie’s configured models and gateway; the pinned
`lmfpd-sdk` detector ranks nearby reference-bank models. Rankings are evidence
for investigation, not proof of model identity.

![Fingerprint workspace (explicit demo data)](docs/preview.png)

- Select up to 24 model/account pairs across providers, with the same three challenges per batch.
- Reuse Magpie authentication and native endpoint metadata; optionally pin an account.
- Choose editable Codex CLI, Claude Code, OpenCode, Cline or Roo Code header presets,
  or enter per-batch headers in Advanced settings;
  other headers require the provider's `passHeaders` setting in Magpie.
- Follow live sample counts, cancel work, and inspect the actual response route.
- Compare ranked candidates, including partial and unscorable outcomes.
- Keep raw replies and data versions in local history; export or copy JSON.
- Magpie's native page bridge, controls and design tokens; follows the host's theme and language.
- Compact model lists, keyboard-accessible view tabs, and narrow-screen layouts.

## Install

Disable the original Fingerprint plugin, then add this GitHub repository from **Plugins** or run the CLI command below. The built assets are included. Requires a current Magpie release with `page.service` support and Bun 1.4.2+.

```sh
magpie plugin add github:Shmi11y/magpie-fingerprint
```

Open **Fingerprint** in the sidebar, or choose **Fingerprint** from a provider's menu.

## Automatic tests

If you have a Codex account, **Automatic tests** selects Codex by default. Otherwise, choose a provider first. No models are selected on initial setup. Switching providers keeps selected models visible. Click × to remove a model.

Review the account and request counts, set an interval and click **Save and start first round**. Each account and model pair uses three requests. The service queues batches of up to 24 pairs and continues while the page is closed. An overdue monitor runs once on service restart.

Each round includes new cached accounts for configured providers. Select models for new providers. Pausing stops subsequent batches. Cancel the current batch separately. At 200 batches only the oldest automatic monitoring records rotate. If other history fills the available space, clear some manually.

The monitor supports overnight windows in local time, up to 50% additional random delay and a daily cap. Equal times allow the entire day. Zero means unlimited. Each round counts once before dispatch, including Run now, failed or cancelled rounds, even across multiple batches. The count survives pauses, edits, history clearing and restarts. Manual tests are independent of these limits.

Model selections, intervals and limits persist as a local draft until you save. You can exclude accounts from automatic tests and set a result lifetime in hours. Zero disables expiry. Optional rechecks are off by default. An automatic round can recheck newly suspected pairs once after five minutes, within the daily cap and time window. An earlier regular run takes precedence.

In-app alerts report new failures, suspected degradation and recovery per account and model. The first monitored run also reports existing issues. Unread alerts persist with history. Repeated anomalies are indicators, not proof of a model change.

## Manual test

Open **Manual test** below **Automatic tests**. The provider menu in Magpie opens this page directly. The layout matches **Automatic tests**, with Codex selected by default when available. Choose an account, then search for a model and select it. Switch accounts to add the same model again. Check the selected pairs and request estimate before starting. Choose Automatic routing to use the gateway's default route. Each selected pair sends three requests and uses the corresponding quota.

## History

Local backup keeps one snapshot of your saved schedule and detection history, including account identifiers and manual labels. Clearing history leaves this snapshot intact. Restore adds only missing records and replaces the schedule with a paused copy if present. It preserves the daily round count.

Configure recurring tests in **Automatic tests**. Legacy custom schedules remain on disk and no longer run. Once the active batch finishes, **Clear history** removes all records and keeps monitor settings. Temporary custom headers apply to manual runs only.

## Account status

This is the default landing page. Retest the displayed account and model directly, or expand the row to choose another monitored model. Retest issues covers only suspected and failed pairs in the current filtered list. Keep the page open for successive batches of 24. Quick tests use default options and consume model quota independently of the automatic schedule.

**Account status** opens with a compact list of Codex accounts and status counts when a Codex account is available. Otherwise, choose a provider first. Changing the provider on this page leaves your automatic tests unchanged. Suspected degradation and failures appear first.

The account status and sampling views draw on [Magpie Fingerprint Lab](https://github.com/2010384626/Magpie-Fingerprint-Lab). Search by account or model, or select **Issues only**. Expand an account to switch models, edit a verdict or view trends for 24 hours, 7 days, 30 days or all history. Bar heights encode target probabilities and colors reflect verdicts including manual overrides. Click a bar to inspect the run. The hourly chart counts suspected degradation. Sample histograms use the largest number observed so far in each reply and do not affect scoring.

**Account status** shows the latest run for each pinned account and model. With three valid samples and an exact reference match, the target must rank first at 75% or higher to be marked **Normal**. The plugin marks **Suspected degradation** if the target is at or below 10% and another candidate leads at 80% or higher. These percentages come from the fingerprint reference bank. Weaker evidence is inconclusive, and sampling or routing errors are shown as failures.

Edit the verdict on the account page or in the result details. A manual override applies to that run and can be reset. History and JSON exports retain the original automatic verdict and evidence. The override workflow is inspired by [gateway-ops](https://github.com/guliansheng/gateway-ops#分组降智测试).

## Development

Run these commands from the repository root. Source, tests and the built
`dist/` assets are checked in. Installation and the offline tests do not need
package downloads: `vendor/lmfpd-sdk` pins the MIT SDK at 0.2.0. Only rebuilding
the UI and running the type checker require the development dependencies.
Direct build-tool versions are exact in `package.json`; `bun.lock` fixes the
complete dependency graph using `registry.npmjs.org`. Builds use Bun 1.4.4.
After a source change, rebuild and commit the resulting `dist/` files. The
`prepack` script rebuilds the package when preparing an npm archive.

This version incorporates the community plugin through
[`529929f`](https://github.com/magpie-community/plugins/commit/529929fd93432cbaf1e5e2d9a5cafb540383a733).

```sh
bun run rebuild
bun start
```

`rebuild` installs with `--frozen-lockfile --ignore-scripts` in an isolated
copy, runs typecheck/tests/build, and copies `dist/` back. This avoids Bun
resolving the parent monorepo's workspaces; its temporary directory is removed
on completion. In a standalone copy of this package, `bun install
--frozen-lockfile --registry https://registry.npmjs.org` and `bun run check`
produce the same build.

The plugin page service listens on `4388` by default and uses Magpie's gateway
at `http://127.0.0.1:3425`. The service checks the reference catalog when the
page opens and every 24 hours while it stays open. If the remote detector
version changed, the plugin downloads and installs the new snapshot in the
background. Without a cache, it downloads the initial snapshot. A failed
check or download leaves any usable cache available for detection. The
**Check for updates** button runs the check immediately. The default primary source is
`https://lm.ikale.io/data/`; its fallback is
`https://cdn.jsdmirror.com/npm/lmfpd-data@latest/`. These hosts see the client's
IP address. Reference downloads carry no provider credentials, model ids,
prompts or replies. Manual runs and enabled account monitoring send sampling prompts
through the configured gateway. See [integration.md](integration.md) for gateway
authentication, `magpie web`, environment variables, local reference sources,
and the explicit `--demo` fixture.

## Scope and limits

The first release supports numeric fingerprinting. Each run retains its loaded
reference snapshot and records its `builtAt` value. The remote reference data
is not version-pinned or authenticated by a locally pinned hash; the fallback
uses `@latest`. Runs use three shared challenges per batch, bounded work, and
cancellation. It records proposed, observed, and failed evidence separately;
it does not prove provider identity, authenticate a model, or infer hidden
tokenizers. `--demo` runs an isolated illustrative workflow without model calls.

Magpie middleware and protocol adapters still apply. A changed actual provider/model
invalidates that target's aggregate score. Account pinning is optional; it does not
turn a routed channel into an upstream identity guarantee. Tokenizer probing is deferred.

MIT licensed. Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

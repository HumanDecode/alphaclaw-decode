# DecodeClaw 0.10.2 (OpenClaw 2026.12.20)

Status: release candidate. Not merged, not deployed to production.

## Provider accounts (Kevin, Telegram 743 to 836)

- **Logins live in Provider accounts.** Each agent's Anthropic, OpenAI and Gemini logins come from Models → Provider accounts. An account has a name, a company and its credential slots: a setup token or Codex OAuth, plus an API key.
- **Companies.** Each agent belongs to a company. An agent can use only that company's accounts. An agent with no company is blocked: it runs on the sentinel model `no-company/...`, has no fallbacks, and its override policy permits only that model.
- **Subscription first, then the secondary model.** When a subscription runs out (billing, `subscription_limit` or a rate-limit cooldown), OpenClaw skips that candidate and moves to the agent's secondary model, on that agent's own account. If the secondary is also unavailable, the run stops and the notice gives the reset time, or says it is unknown. An API key is used only in two cases: the account has no subscription, or the one-time approval (24 h) is on.
- **Env keys.** Once the feature is on, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` and `GEMINI_API_KEY` are removed from the gateway env and are no longer synced to `<provider>:default` profiles. `/data/.env` itself is not modified, so a rollback still has them.
- **Shared features.** Embeddings, TTS and Gemini web search get their keys from the shared-default account, through a file SecretRef.
- **Stop notices.** Channel and Chat-tab stop notices say when the subscription resets. For Edna (main), the notice reads main's own assigned subscription order rather than the gateway's legacy shared logins, so an exhausted Anthropic subscription is listed too (staging, Telegram 850).

## One-time migration on first boot

This runs only when `/data/.provider-accounts/accounts` does not exist.

1. **Import.** Env keys and `<provider>:default` API profiles become API key slots. Anthropic token profiles become setup token slots. OpenAI OAuth profiles become Codex OAuth slots; if two logins belong to the same Codex account, one is kept, the lastGood one first. A non-main agent's own logins become an account of that agent's company.
2. **Companies.** Every agent maps to the instance company (`DECODE_INSTANCE_COMPANY`, default Human Decode). The exceptions are an existing company file and the built-in mapping Luxo → Full Beaker. HD agents never receive FB accounts, and FB agents never receive HD accounts.
3. **Models are kept.** Configured models stay as they are. Each provider's first imported account with an API key becomes the shared default.
4. **Backup first.** Before anything is written, `/data/.provider-accounts-migration-backup-v1/` is created (dir 0700, files 0600). It holds `auth-backup.json`, with openclaw.json and every agent's and the shared store's auth rows, and `restore.cjs`. `restore.cjs` is standalone: it needs only node:sqlite and runs on 0.10.1 with the gateway stopped. It carries the freshest Codex token back to the original profile.
5. **Abort on failure.** If any step fails, the backup is restored, the store is moved aside and the marker `/data/.provider-accounts-migration-v1.json` records `failed`. The instance then keeps running with 0.10.1 credential behaviour: env keys are honoured, no sync runs and the accounts route returns 503. To retry, remove the marker.
6. **Idempotent.** A second boot with the store present changes nothing.

## Instance guard (incident 2026-12-25, Telegram 834)

- **What happened.** On 2026-12-25 at 21:18 UTC, a test run from a source checkout on HD production executed `routes-models.test.js`. That test registered `preview-accounts` with its old default paths, `/data` and `/data/.openclaw`, and wrote production state.
- **Explicit paths.** The runtime, the store and the company map now refuse to run without explicit paths.
- **Ownership check before every write.** Every write calls `assertInstanceOwner`. It requires the instance marker `/data/.provider-accounts-instance.json`, and that marker is written only by the AlphaClaw server process (`ALPHACLAW_INSTANCE_SERVER=<pid>`, set in `bin/alphaclaw.js`). The caller must have the same pid, the same package root and the same data and OpenClaw dirs.
- **What is refused.** A checkout script, a test, a CLI run or a host running an older build: all are refused before the first write.

## Other

- **Cron startup fix.** The system cron file gets the real startup root (`ALPHACLAW_ROOT_DIR`), and the hourly sync log is created 0600 with `O_NOFOLLOW`. Review note: if the log path is a symlink, the cron entry is skipped and the skip is logged. This fails safe.
- **OpenClaw 2026.12.20.**
  - Catalog includes `claude-opus-5-6` and `claude-sonnet-5-6`.
  - The built-in `opus` and `sonnet` aliases follow the catalog, so they now point to 5.6. Explicitly pinned model ids, such as `anthropic/claude-opus-5-5`, are unchanged.
  - The upstream SQLite snapshot cleanup and rollback changes from 12.16 to 12.19 apply. See the rollout runbook.

## Known limits

- **Codex OAuth copies.** Each assigned agent's auth store gets its own copy of a Codex OAuth login, and refresh tokens rotate. Whether OpenClaw keeps those copies in sync on refresh is not verified. Watch Codex refresh errors in the first 10 days, or keep Codex as secondary only.
- **Stale default profiles.** In the `state/openclaw.sqlite` layout, the old `<provider>:default` profiles stay in the gateway's shared store. They are not in any explicit order, but they are not deleted.
- **UI after a failed migration.** If migration failed, the Models and agent pages show "Account service unavailable" and agent models cannot be edited in the UI.

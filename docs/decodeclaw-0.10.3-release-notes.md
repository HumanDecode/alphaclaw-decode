# DecodeClaw 0.10.3

- OpenClaw 2026.12.26, with the Railway image pinned to Node 24.24.0 on the 24.x line for the December security fixes. AlphaClaw remains 0.9.37. No Available Models branch changes.
- General > Features follows the main agent's memory.search over the global setting. It recognizes managed file and environment references even when Envars hides the key. Enabled means a configured credential resolved for a supported provider, not a billable API probe. Audio is unchanged. Only openai, gemini, voyage and mistral are detected. All other providers, including local ones, show Disabled even when working. Auth-profile-only fallback and executable secret providers are not probed. Unreadable config or credential lookup errors show Disabled without interrupting Envars.
- Startup installs gog 0.52.0 or replaces an older managed /usr/local/bin/gog. Verify the archive against pinned SHA-256 before extraction and check the executable version before atomic replacement. Keep gog.previous alongside the binary. An explicit nondefault GOG_VERSION requires the matching platform archive digest in GOG_SHA256 for installation. A failed upgrade logs a warning and leaves the previous binary in place. Check the installed version, not just health.
- ACP compatibility: the SDK replaces synchronous readAcpSessionEntry with awaited readAcpSessionEntryAsync. No calls to the removed API in this fork. Check external plugins separately before rollout.

## Rollback

Before boot, snapshot the stopped database (including WAL), config, provider accounts, shared references, environment and gog configuration/keyring. Retain the old binary separately: container-local backups do not survive image replacement. Restore the previous template and matching verified state together before startup. Do not restore config alone over a migrated database. Check installed versions, gateway health, permissions and disabled integrations before resuming work.

Known risk: the binary is container-local. A fresh image without gog downloads it from GitHub on startup. If that fails on a fresh container, AlphaClaw can start without gog. A restart with an existing matching binary skips the download. Check gog independently of Gateway health.

# Decode 0.8.5 / OpenClaw 2026.12.1 test candidate

Scope: isolated Railway test service only. Production promotion is separate.

- Replace custom 11.6 artifact with exact npm 2026.12.1 and lockfile integrity.
- Adapt upstream `7d80396` explicit lock recovery before migration. Disabled unless an operator sets ALPHACLAW_RECOVER_GATEWAY_LOCK=1 after establishing no live shared-state owner.
- Do not include the 11.12-specific Doctor compatibility shim.
- Preserve Decode runtime, credentials, proxy, branding and restart changes.
- Update real Doctor migration version assertions; retain their content/authentication assertions.

Initial full sterile run: 853 passed / 3 failed, 112 files. All three failures were old 11.6 expected version strings after successful 12.1 migrations. Targeted Doctor rerun follows after correcting those assertions; its outcome is recorded in the release evidence, not presumed here.

Clean npm package installation includes production JS/CSS assets. Nine packaged creator-origin, cross-run and revocation checks pass via scripts/verify-packaged-cron-origin.mjs. These are not complete live account-scoped scheduling proof. The helper intentionally binds to this package's private export aliases and fails if they change.

Railway snapshot creation was refused by backup quota. A private local recovery archive on test contains 32 individually verified SQLite snapshots plus files/environment. It is not a globally atomic snapshot across all databases, nor a disaster-recovery copy off the volume. A full restore drill remains separate evidence; do not call rollback exercised.

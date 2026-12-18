# Google Workspace OAuth clients in Decode

In **Google Accounts → Add Company Account**, select the company before entering
the email. Human Decode uses gog's existing `default` client
(`credentials.json`); Full Beaker uses `fullbeaker`
(`credentials-fullbeaker.json`). Use a different Google Cloud OAuth app for
each company. If the selected client has credentials, setup reuses them. The
account row shows which client is bound to that account.

Setup will not overwrite an existing OAuth client or move a saved account to
another client. If a credential upload conflicts, setup names the accounts
bound to that client and leaves credentials and tokens untouched. Changed
credentials require an operator-planned rotation and reauthorization; do not
delete the credential file to force an upload.

Existing account bindings and token buckets are not migrated automatically.
If an account was previously configured under the wrong company, review the
current bindings and add it under the intended company; verify authorization
and any Gmail watch there before arranging removal of the old connection.

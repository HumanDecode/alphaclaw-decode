import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import htm from "htm";
import { ActionButton } from "./action-button.js";
import { Badge } from "./badge.js";
import { LoadingSpinner } from "./loading-spinner.js";
import { authFetch } from "../lib/api.js";

const html = htm.bind(h);
const kUrl = "/api/models/preview-accounts";
const kField = "w-full bg-field border border-border rounded-lg px-3 py-2 text-sm text-body outline-none focus:border-fg-muted";
const kSelect = "w-full bg-field border border-border rounded-lg pl-3 pr-8 py-2 text-sm text-body outline-none focus:border-fg-muted";
const kMask = "••••••••";

async function callApi(payload) {
  const res = await authFetch(kUrl, payload
    ? { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }
    : { cache: "no-store" });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || String(res.status));
  return body;
}

function useAccounts() {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    callApi().then((s) => live && setState(s)).catch(() => live && setError("Account service unavailable."));
    return () => { live = false; };
  }, []);
  const send = async (payload, { keep = false } = {}) => {
    setBusy(true);
    try {
      const s = await callApi(payload);
      if (!keep) setState(s);
      setError("");
      return s;
    } catch (e) {
      setError(/^\d+$/.test(e.message) ? "Not saved. Check the fields and try again." : e.message);
      return null;
    } finally { setBusy(false); }
  };
  return { state, error, busy, send };
}

const BuildTag = ({ build }) => html`<span class="text-xs text-fg-dim font-mono">Build ${build}</span>`;
const Field = ({ label, children }) => html`
  <label class="block space-y-1"><span class="text-xs text-fg-muted">${label}</span>${children}</label>`;
const Status = ({ slot }) => slot.set
  ? html`<${Badge} tone="success">Connected</${Badge}>`
  : html`<${Badge} tone="neutral">Not set</${Badge}>`;

// Read-only fixed credential order, e.g. "Subscription (Connected) → API key (Not set)".
// Shows only which slots are set; never secrets. Agents cannot change it.
export const orderText = (order, withStatus = true) =>
  order.map((o) => (withStatus ? o.label + " (" + (o.set ? "Connected" : "Not set") + ")" : o.label)).join(" → ");
const OrderLine = ({ account }) => html`
  <p class="text-xs text-fg-muted" data-testid="credential-order">
    <span class="text-fg-dim">Credential order:</span> ${orderText(account.order)}${account.order.length === 1 ? " · API only" : ""}
  </p>`;

const SecretSlot = ({ account, slotKey, meta, slot, busy, send }) => {
  const [editing, setEditing] = useState(false);
  const ref = useRef(null);
  const save = async (e) => {
    e.preventDefault();
    const el = ref.current, secret = el ? el.value : "";
    if (el) el.value = "";
    if (!secret.trim()) return;
    if (await send({ action: "setSlot", id: account.id, slot: slotKey, secret })) setEditing(false);
  };
  return html`<div class="px-3 py-2 space-y-2">
    <div class="flex items-center justify-between gap-2">
      <div class="text-xs text-body">${meta.label} <span class="text-fg-dim">· ${meta.billing}</span>
        ${slot.set ? html`<span class="ml-2 font-mono text-fg-dim">${kMask}</span>` : null}</div>
      <div class="flex items-center gap-2 shrink-0">
        <${Status} slot=${slot} />
        ${editing ? null : html`<${ActionButton} tone="secondary" size="sm" idleLabel=${slot.set ? "Replace" : "Set"} disabled=${busy} onClick=${() => setEditing(true)} />`}
        ${slot.set ? html`<button type="button" disabled=${busy} onClick=${() => send({ action: "clearSlot", id: account.id, slot: slotKey })}
          class="text-xs text-fg-dim hover:text-status-error-muted px-1">Remove</button>` : null}
      </div>
    </div>
    ${editing ? html`<form autocomplete="off" onSubmit=${save} class="flex items-center gap-2">
      <input ref=${ref} class=${kField + " font-mono"} required type="password" autocomplete="new-password" spellcheck="false" placeholder=${"Paste " + meta.label.toLowerCase()} />
      <${ActionButton} type="submit" tone="primary" size="sm" idleLabel="Save" loading=${busy} loadingMode="inline" loadingLabel="Saving…" />
      <${ActionButton} tone="secondary" size="sm" idleLabel="Cancel" disabled=${busy} onClick=${() => setEditing(false)} />
    </form>` : null}
  </div>`;
};

const OauthSlot = ({ account, meta, slot, busy, send }) => {
  const [pending, setPending] = useState(false);
  const ref = useRef(null);
  const start = async () => {
    // Open synchronously inside the click so the popup is not blocked, then navigate it.
    const popup = window.open("about:blank", "codex-account-auth", "popup=yes,width=640,height=780");
    const r = await send({ action: "oauthStart", id: account.id }, { keep: true });
    if (!r) { popup?.close(); return; }
    if (popup && !popup.closed) popup.location.href = r.authUrl; else window.open(r.authUrl, "_blank", "noopener");
    setPending(true);
  };
  const finish = async (e) => {
    e.preventDefault();
    const el = ref.current, input = el ? el.value : "";
    if (el) el.value = "";
    if (!input.trim()) return;
    if (await send({ action: "oauthExchange", id: account.id, input })) setPending(false);
  };
  return html`<div class="px-3 py-2 space-y-2">
    <div class="flex items-center justify-between gap-2">
      <div class="text-xs text-body">${meta.label} <span class="text-fg-dim">· ${meta.billing}</span>
        ${slot.set && slot.expires ? html`<span class="ml-2 text-fg-dim">token expires ${new Date(slot.expires).toLocaleString()}</span>` : null}</div>
      <div class="flex items-center gap-2 shrink-0">
        <${Status} slot=${slot} />
        <${ActionButton} tone=${slot.set ? "secondary" : "primary"} size="sm" idleLabel=${slot.set ? "Sign in again" : "Sign in with ChatGPT"} disabled=${busy} onClick=${start} />
        ${slot.set ? html`<button type="button" disabled=${busy} onClick=${() => send({ action: "clearSlot", id: account.id, slot: "codex_oauth" })}
          class="text-xs text-fg-dim hover:text-status-error-muted px-1">Remove</button>` : null}
      </div>
    </div>
    ${pending ? html`<form autocomplete="off" onSubmit=${finish} class="space-y-2">
      <p class="text-xs text-fg-muted">After signing in, the window lands on a localhost page that will not load. Copy that full address and paste it here. It links only to ${account.name}, not the gateway login.</p>
      <div class="flex items-center gap-2">
        <input ref=${ref} class=${kField + " font-mono"} required type="password" autocomplete="off" spellcheck="false" placeholder="http://localhost:1455/auth/callback?code=…" />
        <${ActionButton} type="submit" tone="primary" size="sm" idleLabel="Connect" loading=${busy} loadingMode="inline" loadingLabel="Connecting…" />
        <${ActionButton} tone="secondary" size="sm" idleLabel="Cancel" disabled=${busy} onClick=${() => setPending(false)} />
      </div>
    </form>` : null}
  </div>`;
};

const AccountRow = ({ account, catalog, busy, send }) => html`
  <div class="border border-border rounded-lg divide-y divide-border">
    <div class="flex items-center justify-between gap-3 px-3 py-2">
      <div class="min-w-0">
        <div class="text-sm text-body truncate">${account.name}</div>
        <div class="text-xs text-fg-muted">${account.company} · <span class="text-fg-dim">Order: ${orderText(account.order, false)}${account.order.length === 1 ? " (API only)" : ""}</span></div>
      </div>
      <button type="button" disabled=${busy} onClick=${() => send({ action: "remove", id: account.id })}
        class="text-xs text-fg-dim hover:text-status-error-muted px-1">Remove account</button>
    </div>
    ${catalog.providers[account.provider].slots.map((k) => catalog.slots[k].entry === "oauth"
      ? html`<${OauthSlot} key=${k} account=${account} meta=${catalog.slots[k]} slot=${account.slots[k]} busy=${busy} send=${send} />`
      : html`<${SecretSlot} key=${k} account=${account} slotKey=${k} meta=${catalog.slots[k]} slot=${account.slots[k]} busy=${busy} send=${send} />`)}
  </div>`;

const AddAccountForm = ({ provider, catalog, busy, send, onDone }) => {
  const companies = Object.values(catalog.companies);
  const [company, setCompany] = useState(companies[0]);
  const [name, setName] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (await send({ action: "create", provider, company, name: name.trim() })) { setName(""); onDone(); }
  };
  return html`
    <form autocomplete="off" onSubmit=${submit} class="border border-border rounded-lg p-3 space-y-3">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <${Field} label="Account name">
          <input class=${kField} required maxlength="80" value=${name} onInput=${(e) => setName(e.target.value)} placeholder="e.g. Kevin personal" />
        </${Field}>
        <${Field} label="Company">
          <select class=${kSelect} value=${company} onChange=${(e) => setCompany(e.target.value)}>
            ${companies.map((c) => html`<option value=${c}>${c}</option>`)}
          </select>
        </${Field}>
      </div>
      <p class="text-xs text-fg-dim">Holds ${catalog.providers[provider].slots.map((k) => catalog.slots[k].label).join(" + ")}. Add credentials after saving.</p>
      <div class="flex items-center justify-end gap-2">
        <${ActionButton} tone="secondary" size="sm" idleLabel="Cancel" onClick=${onDone} disabled=${busy} />
        <${ActionButton} type="submit" tone="primary" size="sm" idleLabel="Save account" loading=${busy} loadingMode="inline" loadingLabel="Saving…" />
      </div>
    </form>`;
};

const ProviderCard = ({ provider, state, busy, send }) => {
  const [adding, setAdding] = useState(false);
  const rows = state.accounts.filter((a) => a.provider === provider);
  return html`
    <div class="bg-surface border border-border rounded-xl p-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <h3 class="card-label">${provider}</h3>
          <${Badge} tone="neutral">${rows.length} ${rows.length === 1 ? "account" : "accounts"}</${Badge}>
        </div>
        ${adding ? null : html`<${ActionButton} tone="primary" size="sm" idleLabel="Add account" onClick=${() => setAdding(true)} />`}
      </div>
      ${rows.length === 0 ? html`<p class="text-xs text-fg-muted">No ${provider} accounts saved yet.</p>` : null}
      ${rows.map((a) => html`<${AccountRow} key=${a.id} account=${a} catalog=${state.catalog} busy=${busy} send=${send} />`)}
      ${adding ? html`<${AddAccountForm} provider=${provider} catalog=${state.catalog} busy=${busy} send=${send} onDone=${() => setAdding(false)} />` : null}
    </div>`;
};

export const ProviderAccounts = () => {
  const { state, error, busy, send } = useAccounts();
  return html`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="font-semibold text-base">Provider accounts</h2>
        ${state ? html`<${BuildTag} build=${state.build} />` : null}
      </div>
      <p class="text-xs text-fg-muted">Temporary staging preview. Each named account holds its own credentials in a fixed order: subscription first, then API key. Gemini is API key only. No provider calls except ChatGPT sign-in, no runtime switching.</p>
      ${!state
        ? html`<div class="bg-surface border border-border rounded-xl p-4 text-sm text-fg-muted flex items-center gap-2">
            ${error ? error : html`<${LoadingSpinner} className="h-4 w-4" /> Loading accounts…`}</div>`
        : Object.keys(state.catalog.providers).map((p) => html`<${ProviderCard} key=${p} provider=${p} state=${state} busy=${busy} send=${send} />`)}
      ${state && error ? html`<p role="status" class="text-xs text-status-error-muted">${error}</p>` : null}
    </div>`;
};

export const AgentAccounts = ({ agent }) => {
  const { state, error, busy, send } = useAccounts();
  const [v, setV] = useState({ primary: {}, secondary: {} });
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (state) {
      const p = state.pairs[agent] || {};
      setV({ primary: { ...(p.primary || {}) }, secondary: { ...(p.secondary || {}) } });
    }
  }, [state === null, agent]);
  const header = html`<div class="flex items-center justify-between gap-2">
      <h3 class="card-label">Provider accounts</h3>${state ? html`<${BuildTag} build=${state.build} />` : null}</div>`;
  if (!state) return html`<div class="bg-surface border border-border rounded-xl p-4 space-y-2">${header}
      <p class="text-xs text-fg-muted">${error || "Loading accounts…"}</p></div>`;
  const { providers, companies } = state.catalog;
  const company = companies[agent];
  if (!company) return html`<div class="bg-surface border border-border rounded-xl p-4 space-y-2">${header}
      <p class="text-xs text-fg-muted">No company mapping for this agent in the staging preview. Use main (Human Decode) or luxo (Full Beaker).</p></div>`;
  const providerOf = (m) => Object.keys(providers).find((p) => providers[p].models.includes(m));
  const models = Object.values(providers).flatMap((x) => x.models);
  const set = (role, patch) => { setV({ ...v, [role]: { ...v[role], ...patch } }); setNotice(""); };
  const saved = state.pairs[agent];
  const role = (label, key, options) => {
    const r = v[key], provider = providerOf(r.model);
    const accounts = provider ? state.accounts.filter((a) => a.company === company && a.provider === provider) : [];
    const acct = accounts.find((a) => a.id === r.account);
    return html`<div class="space-y-2">
      <div class="text-xs font-medium text-body">${label}</div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <${Field} label="Model">
          <select class=${kSelect} value=${r.model || ""} onChange=${(e) => {
            const m = e.target.value;
            const next = { ...v, [key]: { model: m } };
            if (key === "primary" && providerOf(m) === providerOf(v.secondary.model)) next.secondary = {};
            setV(next); setNotice("");
          }}>
            <option value="">Choose model</option>
            ${options.map((m) => html`<option value=${m}>${m} · ${providerOf(m)}</option>`)}
          </select>
        </${Field}>
        <${Field} label="Account">
          <select class=${kSelect} disabled=${!provider} value=${r.account || ""} onChange=${(e) => set(key, { account: e.target.value })}>
            <option value="">${!provider ? "Choose a model first" : accounts.length ? "Choose account" : "No " + provider + " accounts for " + company}</option>
            ${accounts.map((a) => html`<option value=${a.id} disabled=${!a.order.some((o) => o.set)}>${a.name} · ${a.company}${a.order.some((o) => o.set) ? "" : " · no credentials"}</option>`)}
          </select>
        </${Field}>
      </div>
      ${acct ? html`<${OrderLine} account=${acct} />` : null}
      ${saved && saved[key] && !saved[key].ready ? html`<p class="text-xs text-status-error-muted">The saved account has no credentials set. This role stops.</p>` : null}
    </div>`;
  };
  const payload = (key) => ({ model: v[key].model, account: v[key].account });
  const ready = v.primary.model && v.primary.account && v.secondary.model && v.secondary.account;
  const save = async () => {
    const ok = await send({ action: "assign", agent, primary: payload("primary"), secondary: payload("secondary") });
    setNotice(ok ? "Assignments saved." : "");
  };
  return html`
    <div class="bg-surface border border-border rounded-xl p-4 space-y-3">
      ${header}
      <p class="text-xs text-fg-muted">${agent} · ${company}. Primary and secondary use different providers. Choose a model and an account; the account's credential order is fixed (subscription first, then API key). Staging preview, no runtime routing or switching.</p>
      ${role("Primary", "primary", models)}
      ${role("Secondary", "secondary", models.filter((m) => !v.primary.model || providerOf(m) !== providerOf(v.primary.model)))}
      <div class="flex items-center justify-end gap-3">
        <span role="status" class="text-xs ${error ? "text-status-error-muted" : "text-fg-muted"}">${error || notice}</span>
        <${ActionButton} tone="primary" size="sm" idleLabel="Save assignments" disabled=${!ready} loading=${busy} loadingMode="inline" loadingLabel="Saving…" onClick=${save} />
      </div>
    </div>`;
};

export const Demo = ({ agent }) => (agent ? h(AgentAccounts, { agent }) : h(ProviderAccounts));

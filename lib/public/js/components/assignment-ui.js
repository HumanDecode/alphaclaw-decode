import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import htm from "htm";
import { ActionButton } from "./action-button.js";
import { Badge } from "./badge.js";
import { LoadingSpinner } from "./loading-spinner.js";
import { authFetch } from "../lib/api.js";
import { catalog, companies, providerOf } from "./assignment-demo.mjs";

const html = htm.bind(h);
const kUrl = "/api/models/preview-accounts";
const kField = "w-full bg-field border border-border rounded-lg px-3 py-2 text-sm text-body outline-none focus:border-fg-muted";
const kSelect = "w-full bg-field border border-border rounded-lg pl-3 pr-8 py-2 text-sm text-body outline-none focus:border-fg-muted";
// OAuth is hidden: the existing Codex OAuth flow stores tokens in the live gateway
// auth profile, not in a separate named account, so it cannot back this list safely.
const kEntryTypes = { OpenAI: ["API key"], Anthropic: ["Setup token", "API key"], Gemini: ["API key"] };
const kSecretLabel = { "API key": "API key", "Setup token": "Setup token" };

async function callApi(payload) {
  const res = await authFetch(kUrl, payload
    ? { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }
    : { cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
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
  const send = async (payload) => {
    setBusy(true);
    try { const s = await callApi(payload); setState(s); setError(""); return true; }
    catch { setError("Not saved. Check the fields and try again."); return false; }
    finally { setBusy(false); }
  };
  return { state, error, busy, send };
}

const BuildTag = ({ build }) => html`<span class="text-xs text-fg-dim font-mono">Build ${build}</span>`;

const Field = ({ label, children }) => html`
  <label class="block space-y-1">
    <span class="text-xs text-fg-muted">${label}</span>
    ${children}
  </label>`;

const AddAccountForm = ({ provider, busy, onAdd, onCancel }) => {
  const types = kEntryTypes[provider];
  const [type, setType] = useState(types[0]);
  const [company, setCompany] = useState(Object.values(companies)[0]);
  const [name, setName] = useState("");
  const secretRef = useRef(null);
  const submit = async (e) => {
    e.preventDefault();
    const el = secretRef.current;
    const secret = el ? el.value : "";
    if (el) el.value = "";
    if (!name.trim() || !secret.trim()) return;
    const ok = await onAdd({ action: "add", provider, type, company, name: name.trim(), secret });
    if (ok) { setName(""); onCancel(); }
  };
  return html`
    <form autocomplete="off" onSubmit=${submit} class="border border-border rounded-lg p-3 space-y-3">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <${Field} label="Account name">
          <input class=${kField} required maxlength="80" value=${name} onInput=${(e) => setName(e.target.value)} placeholder="e.g. Kevin personal" />
        </${Field}>
        <${Field} label="Company">
          <select class=${kSelect} value=${company} onChange=${(e) => setCompany(e.target.value)}>
            ${Object.values(companies).map((c) => html`<option value=${c}>${c}</option>`)}
          </select>
        </${Field}>
        <${Field} label="Credential type">
          <select class=${kSelect} value=${type} onChange=${(e) => setType(e.target.value)}>
            ${types.map((t) => html`<option value=${t}>${t} · ${t === "API key" ? "Metered" : "Subscription"}</option>`)}
          </select>
        </${Field}>
        <${Field} label=${kSecretLabel[type]}>
          <input ref=${secretRef} class=${kField + " font-mono"} required type="password" autocomplete="new-password" spellcheck="false" placeholder="Paste ${kSecretLabel[type].toLowerCase()}" />
        </${Field}>
      </div>
      <div class="flex items-center justify-end gap-2">
        <${ActionButton} tone="secondary" size="sm" idleLabel="Cancel" onClick=${onCancel} disabled=${busy} />
        <${ActionButton} type="submit" tone="primary" size="sm" idleLabel="Save account" loading=${busy} loadingMode="inline" loadingLabel="Saving…" />
      </div>
      <p class="text-xs text-fg-dim">Stored only on this staging server. Never shown again after saving.</p>
    </form>`;
};

const ProviderCard = ({ provider, accounts, busy, send }) => {
  const [adding, setAdding] = useState(false);
  const rows = accounts.filter((a) => a.provider === provider);
  return html`
    <div class="bg-surface border border-border rounded-xl p-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <h3 class="card-label">${provider}</h3>
          <${Badge} tone="neutral">${rows.length} ${rows.length === 1 ? "account" : "accounts"}</${Badge}>
        </div>
        ${adding ? null : html`<${ActionButton} tone="primary" size="sm" idleLabel="Add account" onClick=${() => setAdding(true)} />`}
      </div>
      ${rows.length === 0
        ? html`<p class="text-xs text-fg-muted">No ${provider} accounts saved yet.</p>`
        : html`<div class="divide-y divide-border border border-border rounded-lg">
            ${rows.map((a) => html`
              <div class="flex items-center justify-between gap-3 px-3 py-2">
                <div class="min-w-0">
                  <div class="text-sm text-body truncate">${a.name}</div>
                  <div class="text-xs text-fg-muted">${a.company} · ${a.type}</div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <${Badge} tone=${a.billing === "Metered" ? "warning" : "cyan"}>${a.billing}</${Badge}>
                  <button type="button" disabled=${busy} onClick=${() => send({ action: "remove", id: a.id })}
                    class="text-xs text-fg-dim hover:text-status-error-muted px-1">Remove</button>
                </div>
              </div>`)}
          </div>`}
      ${provider === "OpenAI"
        ? html`<p class="text-xs text-fg-dim">OpenAI OAuth sign-in is not available for named accounts on staging yet. The existing Codex sign-in connects the gateway's own profile, not a separate account, so it is hidden here. API key accounts only.</p>`
        : null}
      ${adding ? html`<${AddAccountForm} provider=${provider} busy=${busy} onAdd=${send} onCancel=${() => setAdding(false)} />` : null}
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
      <p class="text-xs text-fg-muted">Temporary staging preview. Named accounts per provider. No provider calls and no automatic fallback.</p>
      ${!state
        ? html`<div class="bg-surface border border-border rounded-xl p-4 text-sm text-fg-muted flex items-center gap-2">
            ${error ? error : html`<${LoadingSpinner} className="h-4 w-4" /> Loading accounts…`}</div>`
        : Object.keys(catalog).map((p) => html`<${ProviderCard} key=${p} provider=${p} accounts=${state.accounts} busy=${busy} send=${send} />`)}
      ${state && error ? html`<p role="status" class="text-xs text-status-error-muted">${error}</p>` : null}
    </div>`;
};

export const AgentAccounts = ({ agent }) => {
  const { state, error, busy, send } = useAccounts();
  const [v, setV] = useState({});
  const [notice, setNotice] = useState("");
  useEffect(() => { if (state) setV(state.pairs[agent] || {}); }, [state === null, agent]);
  const company = companies[agent];
  const models = Object.values(catalog).flatMap((x) => x.models);
  const header = html`<div class="flex items-center justify-between gap-2">
      <h3 class="card-label">Provider accounts</h3>${state ? html`<${BuildTag} build=${state.build} />` : null}</div>`;
  if (!state) return html`<div class="bg-surface border border-border rounded-xl p-4 space-y-2">${header}
      <p class="text-xs text-fg-muted">${error || "Loading accounts…"}</p></div>`;
  if (!company) return html`<div class="bg-surface border border-border rounded-xl p-4 space-y-2">${header}
      <p class="text-xs text-fg-muted">No company mapping for this agent in the staging preview. Use main (Human Decode) or luxo (Full Beaker).</p></div>`;
  const accountsFor = (model) => state.accounts.filter((a) => a.company === company && a.provider === providerOf(model));
  const set = (patch) => { setV({ ...v, ...patch }); setNotice(""); };
  const modelSelect = (label, key, idKey, options) => html`
    <${Field} label=${label}>
      <select class=${kSelect} value=${v[key] || ""} onChange=${(e) => {
        const m = e.target.value, patch = { [key]: m, [idKey]: "" };
        if (key === "primary" && providerOf(m) === providerOf(v.secondary)) { patch.secondary = ""; patch.second = ""; }
        set(patch);
      }}>
        <option value="">Choose model</option>
        ${options.map((m) => html`<option value=${m}>${m} · ${providerOf(m)}</option>`)}
      </select>
    </${Field}>`;
  const accountSelect = (label, key, idKey) => {
    const rows = v[key] ? accountsFor(v[key]) : [];
    return html`<${Field} label=${label}>
      <select class=${kSelect} disabled=${!v[key]} value=${v[idKey] || ""} onChange=${(e) => set({ [idKey]: e.target.value })}>
        <option value="">${!v[key] ? "Choose a model first" : rows.length ? "Choose account" : "No " + providerOf(v[key]) + " accounts for " + company}</option>
        ${rows.map((a) => html`<option value=${a.id}>${a.name} · ${a.company} · ${a.billing}</option>`)}
      </select></${Field}>`;
  };
  const ready = v.primary && v.secondary && v.first && v.second;
  const save = async () => { const ok = await send({ action: "assign", agent, ...v }); setNotice(ok ? "Assignments saved." : ""); };
  return html`
    <div class="bg-surface border border-border rounded-xl p-4 space-y-3">
      ${header}
      <p class="text-xs text-fg-muted">${agent} · ${company}. Primary and secondary must use different providers. Staging preview, no runtime routing.</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        ${modelSelect("Primary model", "primary", "first", models)}
        ${accountSelect("Primary account", "primary", "first")}
        ${modelSelect("Secondary model", "secondary", "second", models.filter((m) => !v.primary || providerOf(m) !== providerOf(v.primary)))}
        ${accountSelect("Secondary account", "secondary", "second")}
      </div>
      <div class="flex items-center justify-end gap-3">
        <span role="status" class="text-xs ${error ? "text-status-error-muted" : "text-fg-muted"}">${error || notice}</span>
        <${ActionButton} tone="primary" size="sm" idleLabel="Save assignments" disabled=${!ready} loading=${busy} loadingMode="inline" loadingLabel="Saving…" onClick=${save} />
      </div>
    </div>`;
};

// Back-compat export for any lingering imports.
export const Demo = ({ agent }) => (agent ? h(AgentAccounts, { agent }) : h(ProviderAccounts));

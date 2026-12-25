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
// Without an account (None) the same line shows the fixed order with no status.
const OrderLine = ({ account, slots }) => html`
  <p class="text-xs text-fg-muted" data-testid="credential-order">
    ${account ? orderText(account.order) : html`<span class="text-fg-dim">${orderText(slots, false)} · not used</span>`}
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

const AccountRow = ({ account, catalog, busy, send, isDefault }) => html`
  <div class="border border-border rounded-lg divide-y divide-border">
    <div class="flex items-center justify-between gap-3 px-3 py-2">
      <div class="min-w-0">
        <div class="text-sm text-body truncate flex items-center gap-2">${account.name}${isDefault ? html`<${Badge} tone="info">Default for shared features</${Badge}>` : null}</div>
        <div class="text-xs text-fg-muted">${account.company} · <span class="text-fg-dim">Order: ${orderText(account.order, false)}${account.order.length === 1 ? " (API only)" : ""}</span></div>
      </div>
      <div class="flex items-center gap-3 shrink-0">
        <label class="flex items-center gap-1 text-xs text-fg-muted" title=${account.slots.api_key?.set ? "" : "Needs an API key"}>
          <input type="radio" name=${"shared-default-" + account.provider} checked=${isDefault} disabled=${busy || !account.slots.api_key?.set}
            onChange=${() => send({ action: "sharedDefault", provider: account.provider, account: account.id })} />
          Default for shared features
        </label>
        <button type="button" disabled=${busy} onClick=${() => send({ action: "remove", id: account.id })}
          class="text-xs text-fg-dim hover:text-status-error-muted px-1">Remove account</button>
      </div>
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
      ${rows.map((a) => html`<${AccountRow} key=${a.id} account=${a} catalog=${state.catalog} busy=${busy} send=${send} isDefault=${(state.sharedDefaults || {})[provider] === a.id} />`)}
      ${rows.length ? html`<label class="flex items-center gap-1 text-xs text-fg-muted">
          <input type="radio" name=${"shared-default-" + provider} checked=${!(state.sharedDefaults || {})[provider]} disabled=${busy}
            onChange=${() => send({ action: "sharedDefault", provider, account: null })} />
          No default for shared features
        </label>` : null}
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
      <p class="text-xs text-fg-muted">Staging preview. These accounts, with Provider Authentication above, are the logins that make models selectable on agent pages. Each account's order is fixed: subscription first, then API key. Gemini is API key only. Anthropic, OpenAI and Gemini env keys are not used on this instance.</p>
      ${!state
        ? html`<div class="bg-surface border border-border rounded-xl p-4 text-sm text-fg-muted flex items-center gap-2">
            ${error ? error : html`<${LoadingSpinner} className="h-4 w-4" /> Loading accounts…`}</div>`
        : Object.keys(state.catalog.providers).map((p) => html`<${ProviderCard} key=${p} provider=${p} state=${state} busy=${busy} send=${send} />`)}
      ${state ? html`<${SharedFeatures} state=${state} />` : null}
      ${state && error ? html`<p role="status" class="text-xs text-status-error-muted">${error}</p>` : null}
    </div>`;
};

const kPid = { OpenAI: "openai", Anthropic: "anthropic", Gemini: "google" };
const familyOf = (key) => {
  const p = String(key || "").split("/")[0];
  if (p === "openai" || p === "openai-codex") return "OpenAI";
  if (p === "anthropic") return "Anthropic";
  if (p === "google" || p === "gemini" || p.startsWith("google-")) return "Gemini";
  return p || null;
};
const modelLabel = (m) => (m.alias ? m.alias + " (" + m.key + ")" : m.key);
const configuredText = (rt) => {
  const m = rt && (rt.configuredModel || rt.defaultModel);
  if (!m) return "not set";
  const primary = typeof m === "string" ? m : m.primary;
  const fb = typeof m === "object" && Array.isArray(m.fallbacks) && m.fallbacks.length ? " · fallback " + m.fallbacks.join(", ") : "";
  return (primary || "not set") + fb + (rt.configuredModel ? "" : " (instance default)");
};
// Read-only view of what OpenClaw will use for this provider, from the agent's own store.
const runtimeText = (order, provider) => {
  if (order === undefined) return null;
  if (order === null) return "Runtime: instance default order";
  if (!order.length) return "Runtime: blocked, no " + provider + " account for this agent";
  return "Runtime: " + order.map((id) => (/-sub$/.test(id) ? "Subscription" : /-api$/.test(id) ? "API key" : id)).join(" → ");
};

export const AgentAccounts = ({ agent }) => {
  const { state, error, busy, send } = useAccounts();
  const [v, setV] = useState({});
  const [m, setM] = useState({ primary: "", secondary: "" });
  const [ap, setAp] = useState({});
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (state) {
      const row = state.assignments[agent] || {};
      setV(Object.fromEntries(Object.keys(state.catalog.providers).map((p) => [p, row[p]?.account || ""])));
      const sel = (state.models || {})[agent] || {};
      setM({ primary: sel.primary || "", secondary: sel.secondary || "" });
      const act = (state.apiApprovals || {})[agent] || {};
      setAp(Object.fromEntries(Object.keys(state.catalog.providers).map((p) => [p, !!act[p]])));
    }
  }, [state === null, agent]);
  const header = html`<div class="flex items-center justify-between gap-2">
      <h3 class="card-label">Models and provider accounts</h3>${state ? html`<${BuildTag} build=${state.build} />` : null}</div>`;
  if (!state) return html`<div class="bg-surface border border-border rounded-xl p-4 space-y-2">${header}
      <p class="text-xs text-fg-muted">${error || "Loading accounts…"}</p></div>`;
  const { providers, slots, companies } = state.catalog;
  const company = companies[agent];
  if (!company) return html`<div class="bg-surface border border-border rounded-xl p-4 space-y-2">${header}
      <p class="text-xs text-fg-muted">No company mapping for this agent in the staging preview. Use main (Human Decode) or luxo (Full Beaker).</p></div>`;
  const saved = state.assignments[agent] || {};
  const rt = state.runtime?.agents?.[agent] || null;
  const logins = new Set([...(state.logins?.gateway || []), ...((state.logins?.company || {})[company] || [])]);
  const models = state.availableModels || [];
  const pFam = familyOf(m.primary);
  const modelSelect = (role) => {
    const isSecondary = role === "secondary";
    const none = isSecondary ? "None" : "Keep configured model: " + configuredText(rt);
    return html`<select class=${kSelect} value=${m[role]} disabled=${isSecondary && !m.primary} data-testid=${role + "-model"}
        onChange=${(e) => { const next = { ...m, [role]: e.target.value }; if (!next.primary || familyOf(next.secondary) === familyOf(next.primary)) next.secondary = ""; setM(next); setNotice(""); }}>
        <option value="">${none}</option>
        ${models.filter((x) => !isSecondary || x.provider !== pFam).map((x) => html`<option value=${x.key} disabled=${!logins.has(x.provider)}>${modelLabel(x)}${logins.has(x.provider) ? "" : " · no login"}</option>`)}
      </select>`;
  };
  const needs = [familyOf(m.primary), familyOf(m.secondary)].filter((p) => p && providers[p] && !v[p]);
  const row = (provider) => {
    const accounts = state.accounts.filter((a) => a.company === company && a.provider === provider);
    const acct = accounts.find((a) => a.id === v[provider]);
    const order = providers[provider].slots.map((k) => ({ slot: k, label: slots[k].billing === "Subscription" ? "Subscription" : "API key", set: false }));
    const both = acct && acct.order.length > 1 && acct.order.every((o) => o.set);
    const active = (state.apiApprovals || {})[agent]?.[provider];
    const rtLine = rt && rt.order ? runtimeText(rt.order[kPid[provider]], provider) : null;
    return html`<div class="space-y-1" key=${provider}>
      <${Field} label=${provider + " account"}>
        <select class=${kSelect} value=${v[provider] || ""} onChange=${(e) => { setV({ ...v, [provider]: e.target.value }); setAp({ ...ap, [provider]: false }); setNotice(""); }}>
          <option value="">None</option>
          ${accounts.map((a) => html`<option value=${a.id} disabled=${!a.order.some((o) => o.set)}>${a.name}${a.order.some((o) => o.set) ? "" : " · no credentials"}</option>`)}
        </select>
      </${Field}>
      <${OrderLine} account=${acct} slots=${order} />
      ${both ? html`<label class="flex items-center gap-2 text-xs text-fg-muted">
          <input type="checkbox" checked=${!!ap[provider]} onChange=${(e) => { setAp({ ...ap, [provider]: e.target.checked }); setNotice(""); }} />
          Kevin approves one-time API key use for ${provider} (metered, 24 hours)${active ? html` · <span class="text-status-warning">active until ${new Date(active.expiresAt).toLocaleString()}</span>` : null}
        </label>` : null}
      ${rtLine ? html`<p class="text-xs text-fg-dim" data-testid="runtime-order">${rtLine}</p>` : null}
      ${!accounts.length ? html`<p class="text-xs text-fg-dim">No ${provider} accounts saved for ${company}. Add one under Models.</p>` : null}
      ${saved[provider] && !saved[provider].ready ? html`<p class="text-xs text-status-error-muted">The saved account has no credentials set.</p>` : null}
    </div>`;
  };
  const save = async () => {
    const accounts = Object.fromEntries(Object.keys(providers).map((p) => [p, v[p] || null]));
    const apiApproval = Object.fromEntries(Object.keys(providers).map((p) => [p, !!ap[p] && !!v[p]]));
    const ok = await send({ action: "assign", agent, accounts, models: m.primary ? { primary: m.primary, secondary: m.secondary || null } : null, apiApproval });
    setNotice(ok ? "Saved and applied to " + agent + "." : "");
  };
  return html`
    <div class="bg-surface border border-border rounded-xl p-4 space-y-3">
      ${header}
      <p class="text-xs text-fg-muted">${agent} · ${company}. Staging preview. If the subscription is exhausted, rate-limited or unavailable, the agent stops and reports the reset time. It never switches to an API key on its own.</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <${Field} label="Primary model">${modelSelect("primary")}</${Field}>
        <${Field} label="Secondary model (different provider)">${modelSelect("secondary")}</${Field}>
      </div>
      ${rt && rt.model ? html`<p class="text-xs text-fg-dim" data-testid="runtime-model">Runtime model: ${rt.model.primary || "not set"}${Array.isArray(rt.model.fallbacks) ? " · fallback " + (rt.model.fallbacks.join(", ") || "none") : ""}</p>` : null}
      ${needs.length ? html`<p class="text-xs text-status-warning">No ${needs.join(" or ")} account selected below. That model will stop rather than use another account.</p>` : null}
      <div class="space-y-3">${Object.keys(providers).map(row)}</div>
      <div class="flex items-center justify-end gap-3">
        <span role="status" class="text-xs ${error ? "text-status-error-muted" : "text-fg-muted"}">${error || notice}</span>
        <${ActionButton} tone="primary" size="sm" idleLabel="Save" loading=${busy} loadingMode="inline" loadingLabel="Saving…" onClick=${save} />
      </div>
    </div>`;
};

// Read-only: which default account powers each gateway-wide feature, through the
// feature's own key setting only. Never used for agent chat.
const SharedFeatures = ({ state }) => {
  const feats = state.catalog.features || {};
  const label = { Embeddings: "Memory embeddings", TTS: "Text to speech", WebSearch: "Web search (Gemini)", STT: "Speech to text", Image: "Image generation" };
  const byId = Object.fromEntries(state.accounts.map((a) => [a.id, a]));
  const line = ([f, meta]) => {
    if (!meta.wired) return html`<li key=${f}><span class="text-body">${label[f]}</span>: off. OpenClaw has no separate key for it; it only uses agent credentials.</li>`;
    const p = meta.providers.find((x) => byId[(state.sharedDefaults || {})[x]]);
    return html`<li key=${f}><span class="text-body">${label[f]}</span>: ${p ? byId[state.sharedDefaults[p]].name + " (" + p + " API key)" : "off, no default"}</li>`;
  };
  return html`<div class="bg-surface border border-border rounded-xl p-4 space-y-2" data-testid="shared-features">
    <div class="flex items-center gap-2"><h3 class="card-label">Shared features</h3><${Badge} tone="warning">Metered · gateway-wide</${Badge}></div>
    <p class="text-xs text-fg-muted">Set with "Default for shared features" on an account above. These keys are never used by agents for chat.</p>
    <ul class="text-xs text-fg-muted space-y-1">${Object.entries(feats).map(line)}</ul>
  </div>`;
};

export const Demo = ({ agent }) => (agent ? h(AgentAccounts, { agent }) : h(ProviderAccounts));

// Stop-and-ask notice: reset time (Telegram 820).
//
// When a subscription is exhausted, rate-limited or unavailable, the agent stops instead of
// switching to an API key. OpenClaw's failure notice does not always say when the
// subscription comes back. This rewrites only that final failure reply, through the
// supported reply_payload_sending hook, on every channel:
// - The provider reported a reset (OpenClaw stores it as blockedUntil with
//   blockedReason "subscription_limit", or as rateLimitReset.at on a rate_limit cooldown):
//   append "<Provider> subscription resets <time>".
// - Otherwise: append "Reset time unknown." OpenClaw's own backoff windows (cooldownUntil,
//   disabledUntil) are guesses, not provider-reported resets, so they are not shown as one.
// - The notice already names a reset (OpenClaw renders one for some rate limits): unchanged.
// Read-only: it never writes an auth store and never exposes account names or secrets.
const fs = require("fs");
const path = require("path");

const kStopPattern =
  /short break|rate.?limit|usage limit|subscription limit|temporarily unavailable|unavailable for|quota|billing|out of credits|credit balance|limit (?:reached|exceeded)|no usable profiles|try again later/i;
const kHasResetPattern = /\breset(?:s|ting)?\b|retry with account|reset time unknown/i;
const kProviderNames = { anthropic: "Anthropic", openai: "OpenAI", "openai-codex": "OpenAI", google: "Gemini", gemini: "Gemini" };
const kSentinel = /:hdp-00000000-none$/;

const agentIdFrom = (event, ctx) => {
  const direct = String(ctx?.agentId || event?.agentId || "").trim();
  if (direct) return direct;
  const key = String(ctx?.sessionKey || event?.sessionKey || "");
  const m = /^agent:([^:]+):/.exec(key);
  return m ? m[1] : "";
};

const isStopNotice = (payload) => {
  if (!payload || payload.isError !== true || payload.isStatusNotice === true) return false;
  const text = typeof payload.text === "string" ? payload.text : "";
  if (!text.trim() || /^model switched\b/i.test(text.replace(/^\W+/, ""))) return false;
  return kStopPattern.test(text);
};

const providerOf = (profileId) => String(profileId || "").split(":")[0];

// Provider-reported reset for one profile, or null.
const reportedResetAt = (stats, nowMs) => {
  if (!stats || typeof stats !== "object") return null;
  if (stats.blockedReason === "subscription_limit" && Number(stats.blockedUntil) > nowMs) return Number(stats.blockedUntil);
  const at = Number(stats.rateLimitReset?.at);
  if (stats.cooldownReason === "rate_limit" && at > nowMs) return at;
  return null;
};

const isUnusable = (stats, nowMs) =>
  Boolean(stats) && ["blockedUntil", "cooldownUntil", "disabledUntil"].some((k) => Number(stats[k]) > nowMs);

// state = { order?: {provider: [profileId]}, usageStats?: {profileId: stats} }
// Returns [{ provider, resetAt }] for unusable profiles, earliest reported reset per provider.
const collectResets = (state, nowMs) => {
  const usage = (state && state.usageStats) || {};
  const ordered = state && state.order && typeof state.order === "object"
    ? Object.values(state.order).flat().filter((p) => typeof p === "string")
    : Object.keys(usage);
  const byProvider = new Map();
  for (const pid of new Set(ordered)) {
    if (kSentinel.test(pid)) continue;
    const stats = usage[pid];
    if (!isUnusable(stats, nowMs)) continue;
    const provider = providerOf(pid);
    const at = reportedResetAt(stats, nowMs);
    const prev = byProvider.get(provider);
    if (!prev) byProvider.set(provider, { provider, resetAt: at });
    else if (at && (!prev.resetAt || at < prev.resetAt)) prev.resetAt = at;
  }
  return [...byProvider.values()];
};

const formatTime = (ms, nowMs, timeZone) => {
  const opts = { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" };
  let abs;
  try { abs = new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: timeZone || "UTC" }).format(new Date(ms)); }
  catch { abs = new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(new Date(ms)); }
  const mins = Math.max(1, Math.ceil((ms - nowMs) / 60000));
  const rel = mins < 60 ? `${mins} min` : mins < 2880 ? `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}` : `${Math.round(mins / 1440)} days`;
  return `${abs} (in ${rel})`;
};

const buildResetLine = (resets, nowMs, timeZone) => {
  const known = resets.filter((r) => r.resetAt).sort((a, b) => a.resetAt - b.resetAt);
  if (!known.length) return "Reset time unknown.";
  const parts = known.map((r) => `${kProviderNames[r.provider] || r.provider} subscription resets ${formatTime(r.resetAt, nowMs, timeZone)}`);
  const unknown = resets.filter((r) => !r.resetAt).map((r) => kProviderNames[r.provider] || r.provider);
  return parts.join("; ") + "." + (unknown.length ? ` ${unknown.join(", ")}: reset time unknown.` : "");
};

// Returns the rewritten text, or null to leave the payload unchanged.
const rewriteStopText = ({ payload, state, nowMs = Date.now(), timeZone }) => {
  if (!isStopNotice(payload)) return null;
  if (kHasResetPattern.test(payload.text)) return null;
  const line = buildResetLine(collectResets(state, nowMs), nowMs, timeZone);
  return `${payload.text.trimEnd()}\n${line}`;
};

const createStateReader = ({ stateDir, DatabaseSync }) => {
  const readJson = (file, sql, key, col) => {
    if (!fs.existsSync(file)) return null;
    let db;
    try {
      db = new DatabaseSync(file, { readOnly: true });
      const row = db.prepare(sql).get(key);
      return row ? JSON.parse(row[col]) : null;
    } catch { return null; } finally { try { db && db.close(); } catch {} }
  };
  return (agentId) => {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(agentId)) return null;
    const own = readJson(path.join(stateDir, "agents", agentId, "agent", "openclaw-agent.sqlite"),
      "SELECT state_json FROM auth_profile_state WHERE state_key = ?", "primary", "state_json");
    if (agentId !== "main") return own;
    // main: current OpenClaw keeps the shared auth state in state/openclaw.sqlite.
    const shared = readJson(path.join(stateDir, "state", "openclaw.sqlite"),
      "SELECT value_json FROM config_machine_state WHERE state_key = ?", "authProfiles.state", "value_json");
    if (!shared) return own;
    // main's own store carries the order AlphaClaw assigned (its company subscription). The
    // gateway's shared order still lists the legacy logins (anthropic:manual, :default), so it
    // only fills providers main has no order for; otherwise an exhausted assigned subscription
    // was never examined and its reset line went missing (staging, Telegram 850).
    return { order: { ...(shared.order || {}), ...(own?.order || {}) }, usageStats: { ...(own?.usageStats || {}), ...(shared.usageStats || {}) } };
  };
};

const readTimeZone = (stateDir) => {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(stateDir, "openclaw.json"), "utf8"));
    return cfg?.agents?.defaults?.userTimezone || undefined;
  } catch { return undefined; }
};

const createStopNoticeHook = ({ stateDir, DatabaseSync, logger, now = () => Date.now() }) => {
  const readState = createStateReader({ stateDir, DatabaseSync });
  return (event, ctx) => {
    try {
      const payload = event?.payload;
      if (!isStopNotice(payload)) return undefined;
      const agentId = agentIdFrom(event, ctx);
      const state = agentId ? readState(agentId) : null;
      const text = rewriteStopText({ payload, state, nowMs: now(), timeZone: readTimeZone(stateDir) });
      if (!text) return undefined;
      return { payload: { ...payload, text } };
    } catch (err) {
      logger?.warn?.(`[usage-tracker] stop notice: ${err?.message || err}`);
      return undefined;
    }
  };
};

// AlphaClaw Chat tab: a run that stops before it starts (for example every subscription
// unavailable at auth preparation) reaches the browser only as a gateway chat error event,
// which never passes through reply_payload_sending. Returns the stop notice with its reset
// line for that error, or null when the error is not a subscription stop.
const describeStopForChat = ({ errorMessage, sessionKey, stateDir, DatabaseSync, nowMs = Date.now() }) => {
  const text = String(errorMessage || "").trim().slice(0, 1000);
  const payload = { text, isError: true };
  if (!isStopNotice(payload)) return null;
  const agentId = agentIdFrom({}, { sessionKey });
  const state = agentId && stateDir ? createStateReader({ stateDir, DatabaseSync })(agentId) : null;
  return rewriteStopText({ payload, state, nowMs, timeZone: stateDir ? readTimeZone(stateDir) : undefined }) || text;
};

module.exports = {
  describeStopForChat,
  readTimeZone,
  agentIdFrom,
  isStopNotice,
  reportedResetAt,
  collectResets,
  buildResetLine,
  rewriteStopText,
  createStateReader,
  createStopNoticeHook,
};

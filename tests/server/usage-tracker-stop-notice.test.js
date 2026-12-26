const fs = require("fs");
const os = require("os");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const {
  agentIdFrom,
  isStopNotice,
  collectResets,
  rewriteStopText,
  createStopNoticeHook,
  describeStopForChat,
} = require("../../lib/plugin/usage-tracker/stop-notice");

const kNow = Date.UTC(2026, 11, 26, 11, 13, 0);
const kReset = Date.UTC(2026, 11, 26, 13, 43, 0);
const stopPayload = (text = "⚠️ Auth profile \"anthropic:hdp-651fce00-sub\" is temporarily unavailable for anthropic/claude-opus-5-5.") => ({ text, isError: true });

const writeAgentState = (dir, agent, state) => {
  const d = path.join(dir, "agents", agent, "agent");
  fs.mkdirSync(d, { recursive: true });
  const db = new DatabaseSync(path.join(d, "openclaw-agent.sqlite"));
  db.exec("CREATE TABLE auth_profile_state (state_key TEXT PRIMARY KEY, state_json TEXT, updated_at INTEGER)");
  db.prepare("INSERT INTO auth_profile_state VALUES (?, ?, ?)").run("primary", JSON.stringify(state), kNow);
  db.close();
};

describe("usage-tracker/stop-notice", () => {
  it("finds the agent from ctx or the session key", () => {
    expect(agentIdFrom({}, { agentId: "luxo" })).toBe("luxo");
    expect(agentIdFrom({}, { sessionKey: "agent:main:rc-a-1" })).toBe("main");
    expect(agentIdFrom({ sessionKey: "agent:luxo:cron:x" }, {})).toBe("luxo");
    expect(agentIdFrom({}, {})).toBe("");
  });

  it("only treats subscription stop failures as stop notices", () => {
    expect(isStopNotice(stopPayload())).toBe(true);
    expect(isStopNotice({ text: "⚠️ The AI service needs a short break. Please try again in a few minutes.", isError: true })).toBe(true);
    expect(isStopNotice({ text: "⚠️ You've hit your usage limit.", isError: true })).toBe(true);
    expect(isStopNotice({ text: "OK" })).toBe(false);
    expect(isStopNotice({ text: "Model switched from anthropic/claude-opus-5-5 to openai/gpt-6.3-astra (rate_limit).", isError: true })).toBe(false);
    expect(isStopNotice({ text: "rate limit", isError: true, isStatusNotice: true })).toBe(false);
    expect(isStopNotice({ text: "Unknown model: no-company/assign-a-company-to-this-agent-in-alphaclaw", isError: true })).toBe(false);
  });

  it("appends a provider-reported subscription reset", () => {
    const state = {
      order: { anthropic: ["anthropic:hdp-651fce00-sub"], openai: ["openai:hdp-d7555045-sub"], google: ["google:hdp-00000000-none"] },
      usageStats: {
        "anthropic:hdp-651fce00-sub": { blockedUntil: kReset, blockedReason: "subscription_limit", disabledUntil: kReset, disabledReason: "billing" },
        "openai:hdp-d7555045-sub": { cooldownUntil: kReset + 3600e3, cooldownReason: "rate_limit", rateLimitReset: { at: kReset + 3600e3 } },
        "google:hdp-00000000-none": { disabledUntil: kReset },
      },
    };
    const text = rewriteStopText({ payload: stopPayload(), state, nowMs: kNow, timeZone: "Europe/Rome" });
    expect(text).toContain("\nAnthropic subscription resets Sat 26 Dec, 14:43 CET (in 2 h 30 min); OpenAI subscription resets Sat 26 Dec, 15:43 CET (in 3 h 30 min).");
    expect(text).not.toMatch(/hdp-00000000|Gemini/);
  });

  it("says reset time unknown for OpenClaw backoff windows or no stored state", () => {
    const backoff = { order: { anthropic: ["anthropic:a-sub"] }, usageStats: { "anthropic:a-sub": { disabledUntil: kReset, disabledReason: "billing", cooldownUntil: kReset, cooldownReason: "billing" } } };
    expect(rewriteStopText({ payload: stopPayload(), state: backoff, nowMs: kNow })).toMatch(/\nReset time unknown\.$/);
    expect(rewriteStopText({ payload: stopPayload(), state: null, nowMs: kNow })).toMatch(/\nReset time unknown\.$/);
    // A rate_limit cooldown whose reset was not reported by the provider is a guess.
    const guess = { usageStats: { "openai:x": { cooldownUntil: kReset, cooldownReason: "rate_limit" } } };
    expect(collectResets(guess, kNow)).toEqual([{ provider: "openai", resetAt: null }]);
  });

  it("mixes known and unknown providers and ignores expired windows", () => {
    const state = { usageStats: {
      "anthropic:a": { blockedUntil: kReset, blockedReason: "subscription_limit" },
      "openai:b": { disabledUntil: kReset, disabledReason: "billing" },
      "google:c": { blockedUntil: kNow - 1000, blockedReason: "subscription_limit" },
    } };
    const text = rewriteStopText({ payload: stopPayload(), state, nowMs: kNow });
    expect(text).toContain("Anthropic subscription resets Sat 26 Dec, 13:43 UTC (in 2 h 30 min). OpenAI: reset time unknown.");
    expect(text).not.toContain("Gemini");
  });

  it("leaves notices that already name a reset, and non-stop replies, unchanged", () => {
    const state = { usageStats: { "anthropic:a": { blockedUntil: kReset, blockedReason: "subscription_limit" } } };
    expect(rewriteStopText({ payload: stopPayload("⚠️ Anthropic (claude-opus-5-5) resets in 3 hours (Dec 26, 2:43 PM UTC)."), state, nowMs: kNow })).toBeNull();
    expect(rewriteStopText({ payload: { text: "OK" }, state, nowMs: kNow })).toBeNull();
  });

  it("hook reads the agent store (legacy and state-db layouts) and rewrites only the text", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alphaclaw-stop-notice-"));
    writeAgentState(dir, "luxo", { order: { anthropic: ["anthropic:l"] }, usageStats: { "anthropic:l": { blockedUntil: kReset, blockedReason: "subscription_limit" } } });
    writeAgentState(dir, "main", { order: {}, usageStats: {} });
    fs.mkdirSync(path.join(dir, "state"), { recursive: true });
    const sdb = new DatabaseSync(path.join(dir, "state", "openclaw.sqlite"));
    sdb.exec("CREATE TABLE config_machine_state (state_key TEXT PRIMARY KEY, value_json TEXT)");
    sdb.prepare("INSERT INTO config_machine_state VALUES (?, ?)").run("authProfiles.state", JSON.stringify({ order: { openai: ["openai:m"] }, usageStats: { "openai:m": { cooldownUntil: kReset, cooldownReason: "rate_limit", rateLimitReset: { at: kReset } } } }));
    sdb.close();
    fs.writeFileSync(path.join(dir, "openclaw.json"), JSON.stringify({ agents: { defaults: { userTimezone: "Europe/Rome" } } }));
    const hook = createStopNoticeHook({ stateDir: dir, DatabaseSync, now: () => kNow });

    const luxo = hook({ payload: { ...stopPayload(), channelData: { a: 1 } } }, { sessionKey: "agent:luxo:rc-c-2" });
    expect(luxo.payload.text).toMatch(/\nAnthropic subscription resets Sat 26 Dec, 14:43 CET/);
    expect(luxo.payload.channelData).toEqual({ a: 1 });
    expect(luxo.payload.isError).toBe(true);

    const main = hook({ payload: stopPayload() }, { sessionKey: "agent:main:main" });
    expect(main.payload.text).toMatch(/\nOpenAI subscription resets Sat 26 Dec, 14:43 CET/);

    expect(hook({ payload: stopPayload() }, { sessionKey: "agent:nobody:x" }).payload.text).toMatch(/Reset time unknown\.$/);
    expect(hook({ payload: { text: "Hello" } }, { sessionKey: "agent:luxo:x" })).toBeUndefined();
    expect(hook({ payload: stopPayload() }, { sessionKey: "agent:../../etc:x" }).payload.text).toMatch(/Reset time unknown\.$/);

    // Chat tab: gateway chat error events (pre-start stops) get the same reset line.
    const chat = describeStopForChat({ errorMessage: "⚠️ Anthropic (claude-opus-5-5) returned a billing error — check your account for subscription or usage limits, then try again.", sessionKey: "agent:luxo:rc-g-1", stateDir: dir, DatabaseSync, nowMs: kNow });
    expect(chat).toMatch(/billing error[^\n]*\nAnthropic subscription resets Sat 26 Dec, 14:43 CET \(in 2 h 30 min\)\.$/);
    expect(describeStopForChat({ errorMessage: "socket hang up", sessionKey: "agent:luxo:x", stateDir: dir, DatabaseSync, nowMs: kNow })).toBeNull();
    expect(describeStopForChat({ errorMessage: "", sessionKey: "agent:luxo:x", stateDir: dir, DatabaseSync })).toBeNull();
    expect(describeStopForChat({ errorMessage: "Rate limit reached", sessionKey: "agent:luxo:x", stateDir: "", DatabaseSync })).toBe("Rate limit reached\nReset time unknown.");
  });
  it("main: its own assigned order wins over the gateway's legacy shared order (Telegram 850)", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alphaclaw-stop-notice-main-"));
    writeAgentState(dir, "main", {
      order: { anthropic: ["anthropic:hdp-main-sub"], openai: ["openai:hdp-main-sub"] },
      usageStats: {
        "anthropic:hdp-main-sub": { blockedUntil: kReset, blockedReason: "subscription_limit", disabledUntil: kReset, disabledReason: "billing" },
        "openai:hdp-main-sub": { blockedUntil: kReset, blockedReason: "subscription_limit", disabledUntil: kReset, disabledReason: "billing" },
      },
    });
    fs.mkdirSync(path.join(dir, "state"), { recursive: true });
    const sdb = new DatabaseSync(path.join(dir, "state", "openclaw.sqlite"));
    sdb.exec("CREATE TABLE config_machine_state (state_key TEXT PRIMARY KEY, value_json TEXT)");
    sdb.prepare("INSERT INTO config_machine_state VALUES (?, ?)").run("authProfiles.state", JSON.stringify({
      order: { anthropic: ["anthropic:manual", "anthropic:default"], google: ["google:g"] },
      usageStats: { "anthropic:manual": { lastUsed: kNow - 1000 }, "google:g": { blockedUntil: kReset + 7200e3, blockedReason: "subscription_limit" } },
    }));
    sdb.close();
    const hook = createStopNoticeHook({ stateDir: dir, DatabaseSync, now: () => kNow });
    const text = hook({ payload: stopPayload() }, { sessionKey: "agent:main:main" }).payload.text;
    expect(text).toContain("\nAnthropic subscription resets Sat 26 Dec, 13:43 UTC (in 2 h 30 min); OpenAI subscription resets Sat 26 Dec, 13:43 UTC (in 2 h 30 min); Gemini subscription resets");
    const chat = describeStopForChat({ errorMessage: "⚠️ The AI service reported a billing problem.", sessionKey: "agent:main:x", stateDir: dir, DatabaseSync, nowMs: kNow });
    expect(chat).toMatch(/Anthropic subscription resets Sat 26 Dec, 13:43 UTC/);
  });

});

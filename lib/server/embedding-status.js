// Describe configured readiness without sending an embedding or exposing a key.
const keys = {
  openai: ["OPENAI_API_KEY"],
  gemini: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  voyage: ["VOYAGE_API_KEY"],
  mistral: ["MISTRAL_API_KEY"],
};
const configured = (v) => typeof v === "string" && !!v.trim();
const disabled = { active: false, provider: null };
async function embeddingStatus(config, env, resolveRef) {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    console.warn("[alphaclaw] Memory embeddings status unavailable: config unreadable");
    return disabled;
  }
  try {
    return await lookupProvider(config, env, resolveRef);
  } catch {
    // Resolver errors can include secret values, file names or config details.
    console.warn("[alphaclaw] Memory embeddings status unavailable: provider lookup failed");
    return disabled;
  }
}

async function lookupProvider(config, env, resolveRef) {
  const global = config.memory?.search || {};
  const agent = config.agents?.entries?.main?.memory?.search || {};
  if ((agent.enabled ?? global.enabled) === false || config.plugins?.slots?.memory === "none" ||
      config.plugins?.entries?.["memory-core"]?.enabled === false) return disabled;

  const requested = agent.provider || global.provider || "auto";
  const providers = requested === "auto" ? Object.keys(keys) : [requested];
  const key = agent.remote?.apiKey ?? global.remote?.apiKey;
  const available = async (value) => {
    if (typeof value === "object" && value) {
      // No arbitrary executable secret providers on a dashboard read.
      if (value.source !== "env" && value.source !== "file") return false;
      return configured(await resolveRef({ config, value, env }));
    }
    const ref = String(value || "").match(/^\$\{([A-Z0-9_]+)\}$/);
    return configured(ref ? env[ref[1]] : value);
  };
  for (const provider of providers) {
    if (!Object.hasOwn(keys, provider)) continue;
    const ready = key != null ? await available(key)
      : keys[provider].some((name) => configured(env[name])) ||
        await available(config.models?.providers?.[provider]?.apiKey);
    if (ready) return { active: true, provider: provider === "gemini" ? "google" : provider };
  }
  return disabled;
}
module.exports = { embeddingStatus };

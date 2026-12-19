const { WhisperGateway } = require("./vercel");
const { routerModels } = require("./providers");

// Kilo's gateway speaks the OpenAI API. Its catalogue is public, but a
// request carrying a key is checked, so the key check in connections.js
// reads this same list with the key attached.
const base = "https://ai-gateway.kilo.ai/api/v1";

async function kiloModels(request = fetch) {
  const response = await request(base + "/models", {
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("Kilo model list unavailable.");
  const data = (await response.json())?.data;
  if (!Array.isArray(data)) throw Error("Kilo model list unavailable.");
  // Only models that can see the screen and call the desktop tool; Kilo's
  // text-only free models cannot help on screen, so they are not listed.
  // Free models come first and are labeled, so a new setup can start
  // without credits. Some free models carry no ":free" tag, so the
  // catalogue price decides as well as the name.
  const zero = (value) => value !== undefined && Number(value) === 0;
  const freeIds = new Set(
    data
      .filter(
        (m) =>
          typeof m?.id === "string" &&
          (m.id.endsWith(":free") ||
            m.id.endsWith("/free") ||
            (zero(m.pricing?.prompt) && zero(m.pricing?.completion))),
      )
      .map((m) => m.id),
  );
  return routerModels(data)
    .map(({ id }) => ({ id, ...(freeIds.has(id) ? { free: true } : {}) }))
    .sort(
      (a, b) =>
        Number(b.free || false) - Number(a.free || false) ||
        a.id.localeCompare(b.id),
    );
}

class Kilo extends WhisperGateway {
  static stream = true;
  static label = "Kilo";
  static endpoint = base + "/chat/completions";
}

module.exports = { Kilo, kiloModels };

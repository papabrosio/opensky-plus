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
  // Only models that can see the screen and call the desktop tool.
  // Free models come first, so a new setup can start without credits.
  const free = (id) => id.endsWith(":free") || id.endsWith("/free");
  return routerModels(data)
    .map(({ id }) => ({ id }))
    .sort(
      (a, b) =>
        Number(free(b.id)) - Number(free(a.id)) || a.id.localeCompare(b.id),
    );
}

class Kilo extends WhisperGateway {
  static stream = true;
  static label = "Kilo";
  static endpoint = base + "/chat/completions";
}

module.exports = { Kilo, kiloModels };

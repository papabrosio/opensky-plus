const test = require("node:test");
const assert = require("node:assert/strict");
const { Kilo, kiloModels } = require("../app/kilo");
const { recognize, services } = require("../app/ai");
const { checkKey } = require("../app/connections");
const {
  availableKey,
  defaults,
  readKey,
  saveConfig,
} = require("../app/providers");

const base = "https://ai-gateway.kilo.ai/api/v1";
const model = defaults.kilo;
const vision = (
  id,
  input = ["text", "image"],
  output = ["text"],
  parameters = ["tools"],
) => ({
  id,
  architecture: { input_modalities: input, output_modalities: output },
  supported_parameters: parameters,
});

test("a kilo_pat_ token is recognized as Kilo before anything is sent", () => {
  assert.deepEqual(recognize("kilo_pat_synthetic"), { service: "Kilo" });
  assert.ok(services.some((s) => s.name === "Kilo"));
  // A legacy Kilo JWT is not claimed: it looks like any other JWT.
  assert.equal(recognize("eyJhbGciOiJIUzI1NiJ9.synthetic").service, undefined);
});

test("the public catalog lists only screen-capable models, free first", async () => {
  const list = await kiloModels(async (url, options) => {
    assert.equal(url, base + "/models");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers, undefined);
    return Response.json({
      data: [
        vision("anthropic/claude-sonnet-4.6"),
        vision(model),
        vision("vendor/text-only", ["text"]),
        vision("vendor/no-tools", ["image"], ["text"], []),
        vision("vendor/batch:batch"),
        null,
      ],
    });
  });
  assert.deepEqual(list, [
    { id: model },
    { id: "anthropic/claude-sonnet-4.6" },
  ]);
  await assert.rejects(
    kiloModels(async () => new Response(null, { status: 503 })),
    /Kilo model list unavailable/,
  );
});

test("the key check proves a token against the model list", async () => {
  await checkKey("kilo", model, "kilo_pat_synthetic", async (url, options) => {
    assert.equal(url, base + "/models");
    assert.equal(options.headers.Authorization, "Bearer kilo_pat_synthetic");
    return Response.json({ data: [] });
  });
  await assert.rejects(
    checkKey("kilo", model, "kilo_pat_wrong", async () =>
      Response.json({ error: "invalid_token" }, { status: 401 }),
    ),
    /didn’t accept this key/,
  );
});

test("Kilo keeps its saved key separate and refuses other keys", () => {
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(s),
    decryptString: (b) => b.toString(),
  };
  const prefs = { provider: "kilo", model, preferences: "" };
  assert.throws(
    () =>
      saveConfig(
        {},
        { ...prefs, provider: "openrouter", key: "kilo_pat_synthetic" },
        storage,
        {},
      ),
    /Choose Kilo for this key/,
  );
  assert.throws(
    () =>
      saveConfig(
        {},
        { ...prefs, key: "eyJhbGciOiJIUzI1NiJ9.legacy" },
        storage,
        {},
      ),
    /kilo_pat_/,
  );
  const saved = saveConfig(
    {},
    { ...prefs, key: "kilo_pat_synthetic" },
    storage,
    {},
  );
  assert.equal(readKey("kilo", saved, storage, {}), "kilo_pat_synthetic");
  const removed = saveConfig(saved, { ...prefs, remove: true }, storage, {});
  assert.equal(readKey("kilo", removed, storage, {}), "");
});

test("a Kilo key is discovered from KILO_API_KEY, last in priority", () => {
  assert.equal(
    availableKey({}, { KILO_API_KEY: "kilo_pat_synthetic" }),
    "kilo",
  );
  assert.equal(
    availableKey(
      {},
      { KILO_API_KEY: "kilo_pat_synthetic", OPENROUTER_API_KEY: "sk-or-x" },
    ),
    "openrouter",
  );
});

test("a Kilo screen request streams using the bearer token", async () => {
  const replies = [];
  const client = new Kilo(
    "kilo_pat_synthetic",
    {
      model,
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      frame: async () => "data:image/jpeg;base64,AA==",
      act: assert.fail,
      error: assert.fail,
      done: (reply) => replies.push(reply),
    },
    async (url, options) => {
      assert.equal(url, base + "/chat/completions");
      assert.equal(options.headers.Authorization, "Bearer kilo_pat_synthetic");
      const body = JSON.parse(options.body);
      assert.equal(body.model, model);
      assert.equal(body.stream, true);
      assert.equal(body.tools[0].function.name, "desktop");
      assert.equal(body.messages.at(-1).content[1].type, "image_url");
      return new Response(
        'data: {"choices":[{"index":0,"delta":{"content":"A browser window"},"finish_reason":"stop"}]}\n\n',
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  );
  await client.ask("What is on my screen?");
  assert.deepEqual(replies, ["A browser window"]);
});

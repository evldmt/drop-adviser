import assert from "node:assert/strict";
import test from "node:test";
import { BACKUPS, fetchWithBackups, withBackups } from "../js/model-fallback.js";

const URL_OPENROUTER = "https://openrouter.ai/api/v1/chat/completions";
const body = (model) => JSON.stringify({ model, messages: [], stream: true });

test("a free OpenRouter model gets free backups and keeps the rest of the request", () => {
  const sent = JSON.parse(withBackups(URL_OPENROUTER, body("google/gemma-4-31b-it:free")));
  assert.deepEqual(sent.models, ["google/gemma-4-31b-it:free", ...BACKUPS]);
  assert.ok(sent.models.length <= 3, "OpenRouter rejects a longer list");
  assert.equal(sent.stream, true);
  assert.ok(sent.models.every((name) => /[:/]free$/.test(name)), "a free choice must stay free");
  assert.equal(new Set(JSON.parse(withBackups(URL_OPENROUTER, body(BACKUPS[0]))).models).size, BACKUPS.length);
});

test("paid models and other providers are left alone", () => {
  assert.equal(withBackups(URL_OPENROUTER, body("qwen/qwen3.8-flash")), null);
  assert.equal(withBackups("https://api.otari.ai/api/v1/chat/completions", body("x:free")), null);
  assert.equal(withBackups(URL_OPENROUTER, undefined), null);
});

test("if the list is rejected, the original request is sent once", async () => {
  const sent = [];
  const send = fetchWithBackups(async (url, options) => { sent.push(options); return { status: sent.length === 1 ? 400 : 200 }; });
  const options = { method: "POST", headers: { Authorization: "Bearer test" }, body: body("google/gemma-4-31b-it:free") };
  assert.equal((await send(URL_OPENROUTER, options)).status, 200);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].headers, options.headers);
  assert.equal(sent[1], options);
});

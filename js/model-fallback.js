// Free models on OpenRouter are shared by everyone and are sometimes busy (HTTP 429).
// OpenRouter can then pass the request to the next model in a `models` list. The runtime
// sends one model, so this file adds the list to requests for a free OpenRouter model.
// Any other provider, and any paid model, is left alone: a free choice never becomes a paid one.

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
// From different companies, because a busy one is often busy for all its models. The last
// entry is OpenRouter's own router, which picks any free model that can call tools.
export const BACKUPS = [
  "nvidia/nemotron-3-ultra-550b-a55b:free", "z-ai/glm-5.3:free",
  "nvidia/nemotron-3.5-lightning:free", "openrouter/free",
];

/** The request body with backup models added, or null when it should stay as it is. */
export function withBackups(url, body) {
  if (url !== ENDPOINT || typeof body !== "string") return null;
  let request;
  try { request = JSON.parse(body); } catch { return null; }
  if (!String(request.model).endsWith(":free") || request.models) return null;
  const models = [request.model, ...BACKUPS.filter((name) => name !== request.model)];
  return JSON.stringify({ ...request, models });
}

/** Wrap a fetch function. If OpenRouter rejects the list itself, the original request is sent. */
export function fetchWithBackups(fetchOriginal) {
  return async (input, options) => {
    const body = withBackups(typeof input === "string" ? input : input?.href, options?.body);
    if (body === null) return fetchOriginal(input, options);
    const reply = await fetchOriginal(input, { ...options, body });
    return reply.status === 400 || reply.status === 404 ? fetchOriginal(input, options) : reply;
  };
}

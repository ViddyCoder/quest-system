// Adapter that runs the editor's LLM tasks on Claude through the Messages API, straight from
// the browser. The API key comes from an api.key file the user picks; it is kept in memory
// only (never stored), so it has to be picked again after a reload.
//
// api.key holds JSON: { "apiKey": "sk-ant-...", "model": "claude-opus-5-5" } (model optional).
// The SDK is loaded on first connect, so pages that never use Claude don't download it.

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

let Anthropic = null; // the SDK's client class, once loaded
let connection = null; // { client, model }
const listeners = new Set();

function notify() {
  listeners.forEach((listener) => listener());
}

/** For useSyncExternalStore: subscribe to connect / disconnect. */
export function subscribeClaude(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The connected model id, or "" when Claude is not connected. */
export function getClaudeModel() {
  return connection?.model || "";
}

function parseKeyFile(text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('api.key must contain JSON such as { "apiKey": "sk-ant-..." }.');
  }

  const apiKey = [json?.apiKey, json?.api_key, json?.ANTHROPIC_API_KEY, json?.key].find(
    (value) => typeof value === "string" && value.trim(),
  );
  if (!apiKey) {
    throw new Error('api.key has no "apiKey" value.');
  }

  const model =
    typeof json.model === "string" && json.model.trim() ? json.model.trim() : DEFAULT_CLAUDE_MODEL;
  return { apiKey: apiKey.trim(), model };
}

function describeError(error) {
  if (!Anthropic) {
    return error.message;
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return "Claude rejected the API key in api.key.";
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return "This API key is not allowed to use Claude for this request.";
  }
  if (error instanceof Anthropic.NotFoundError) {
    return "Claude did not recognise the model named in api.key.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Claude is rate limiting requests. Wait a moment and try again.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "Could not reach Claude. Check the internet connection.";
  }
  if (error instanceof Anthropic.APIError) {
    return `Claude request failed (${error.status ?? "no status"}): ${error.message}`;
  }
  return error.message;
}

/**
 * Reads api.key text, checks the key and model with Claude, and connects.
 * Resolves to the model id; rejects with a readable message.
 */
export async function connectClaude(keyFileText) {
  const { apiKey, model } = parseKeyFile(keyFileText);
  if (!Anthropic) {
    try {
      Anthropic = (await import("@anthropic-ai/sdk")).default;
    } catch {
      throw new Error("Could not load the Claude client. Check the internet connection.");
    }
  }
  // The key is the user's own, read from their file, and sent only to Anthropic.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

  try {
    await client.models.retrieve(model);
  } catch (error) {
    throw new Error(describeError(error));
  }

  connection = { client, model };
  notify();
  return model;
}

export function disconnectClaude() {
  connection = null;
  notify();
}

/** A "complete" function for runTask (see tasks.js) that sends the request to Claude. */
export async function completeWithClaude({ system, user, maxTokens }) {
  if (!connection) {
    throw new Error("Claude is not connected.");
  }

  let response;
  try {
    response = await connection.client.messages.create({
      model: connection.model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: user }],
      // These are short answers; low effort keeps thinking within the task's token limit.
      output_config: { effort: "low" },
    });
  } catch (error) {
    throw new Error(describeError(error));
  }

  if (response.stop_reason === "refusal") {
    throw new Error("Claude declined this request. Try different wording.");
  }

  const content = response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();

  if (!content && response.stop_reason === "max_tokens") {
    throw new Error("Claude ran out of tokens before answering. Try again.");
  }
  return { content };
}

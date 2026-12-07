// Runs an LLM task (placement, blocker or layout) on Claude when it is connected, otherwise on
// the dev server's local model. Resolves to the task's result; rejects with a readable Error.
import { completeWithClaude, getClaudeModel } from "./claude";
import { runTask } from "./tasks";

async function postJson(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || "The request failed");
  }

  return result;
}

export function requestTask(name, payload) {
  return getClaudeModel()
    ? runTask(name, payload, completeWithClaude)
    : postJson(`/api/${name}`, payload);
}

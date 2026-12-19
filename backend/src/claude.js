import Anthropic from "@anthropic-ai/sdk";

function getApiKey() {
  return process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY || "";
}

export function isClaudeConfigured() {
  return Boolean(getApiKey());
}

let client;

function getClient() {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY (or CLAUDE_API_KEY) is not set");
  }
  if (!client) {
    client = new Anthropic({ apiKey });
  }
  return client;
}

/**
 * @param {string} userMessage
 * @param {{ system?: string, maxTokens?: number }} [options]
 */
export async function sendClaudeMessage(userMessage, options = {}) {
  const anthropic = getClient();
  const model = process.env.CLAUDE_MODEL ?? "claude-sonnet-5";
  const max_tokens = options.maxTokens ?? Number(process.env.CLAUDE_MAX_TOKENS ?? 1024);

  const message = await anthropic.messages.create({
    model,
    max_tokens,
    ...(options.system ? { system: options.system } : {}),
    messages: [{ role: "user", content: userMessage }],
  });

  const text = message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  return { text, model: message.model, id: message.id, stopReason: message.stop_reason };
}

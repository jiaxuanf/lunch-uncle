import { buildSystemPrompt } from "./prompt.js";
import { toolDefinitions, executeTool } from "./tools.js";

// OpenCode Go speaks the OpenAI chat-completions API. callModel appends
// "/chat/completions", so the base URL stops at the version segment.
const LLM_BASE_URL = "https://opencode.ai/zen/go/v1";
const LLM_MODEL = "glm-5.3";

const LLM_TIMEOUT_MS = 20_000;
const MAX_ROUNDS = 8;

const FALLBACK_REPLY = "Just go Berseh Food Centre lah.";

/**
 * Whether Uncle has to fall back to a canned reply instead of searching.
 *
 * Takes only env, deliberately. This used to also test the message against a
 * list of food words, which meant every question Uncle exists to answer --
 * "where to eat lunch?" -- was answered with the canned line before the model
 * was ever called. Whether Uncle can search depends on having a Places key,
 * never on what was asked.
 */
export function shouldUseFallback(env) {
  return !env.GOOGLE_PLACES_API_KEY;
}

/**
 * Run the agentic loop for one user turn and return Uncle's reply.
 *
 * history is the prior conversation as OpenAI-style {role, content} messages.
 */
export async function runLoop(history, message, env) {
  // Without a Places key Uncle cannot search, so give a safe answer.
  if (shouldUseFallback(env)) {
    return FALLBACK_REPLY;
  }

  const messages = [
    { role: "system", content: buildSystemPrompt() },
    ...history,
    { role: "user", content: message },
  ];

  let round = 0;
  while (round < MAX_ROUNDS) {
    const assistant = await callModel(messages, env);
    messages.push(assistant);

    const toolCalls = assistant.tool_calls ?? [];
    if (toolCalls.length === 0) {
      return assistant.content ?? "";
    }

    for (const call of toolCalls) {
      const args = parseArgs(call.function.arguments);
      console.log(`round ${round}: ${call.function.name}`, args);
      const result = await executeTool(call.function.name, args, env);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: result,
      });
    }
  }

  return "Uncle tried too many times already. Ask something simpler.";
}

async function callModel(messages, env) {
  const res = await fetch(`${LLM_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${env.OPENCODE_API_KEY}`,
    },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages,
      tools: toolDefinitions,
    }),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`LLM returned ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();
  return data.choices[0].message;
}

function parseArgs(raw) {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}

import { config, requireEnv } from "./config";
import { fetchJson } from "./http";

interface ChatResponse {
  choices: { message: { content: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export async function chat(
  messages: { role: "system" | "user"; content: string }[],
): Promise<{ text: string; promptTokens: number; completionTokens: number }> {
  const res = await fetchJson<ChatResponse>("Groq LLM", "https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${requireEnv("GROQ_API_KEY")}`,
    },
    body: JSON.stringify({
      model: config.llm.model,
      messages,
      temperature: config.llm.temperature,
      max_tokens: config.llm.maxTokens,
      ...(config.llm.model.includes("gpt-oss") ? { reasoning_effort: "low", include_reasoning: false } : {}),
    }),
  });
  return {
    text: res.choices[0]?.message?.content?.trim() ?? "",
    promptTokens: res.usage?.prompt_tokens ?? 0,
    completionTokens: res.usage?.completion_tokens ?? 0,
  };
}

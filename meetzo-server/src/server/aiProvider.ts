/** Shared server-side adapter for the configured OpenAI-compatible AI provider. */

export type AIChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

function boundedNumber(name: string, fallback: number, minimum: number, maximum: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : fallback;
}

export function getConfiguredAIModel(): string {
  return process.env.AI_MODEL || "nvidia/nemotron-3.5-bolt-e4b";
}

/**
 * Generates text with the configured provider. Returns null when the provider
 * is not configured or is temporarily unavailable, allowing callers to use a
 * clearly marked local fallback without exposing credentials or provider data.
 */
export async function generateAIText(messages: AIChatMessage[], maxTokens?: number, timeoutMs = 20_000): Promise<string | null> {
  const provider = (process.env.AI_PROVIDER || "nvidia").trim().toLowerCase();
  const apiKey = process.env.NVIDIA_API_KEY?.trim();
  if (provider !== "nvidia" || !apiKey) return null;

  const baseUrl = (process.env.AI_BASE_URL || "https://integrate.api.nvidia.com/v1").replace(/\/+$/, "");
  const model = getConfiguredAIModel();
  const temperature = boundedNumber("AI_TEMPERATURE", 0.4, 0, 2);
  const topP = boundedNumber("AI_TOP_P", 0.95, 0.01, 1);
  const configuredMaxTokens = Math.round(boundedNumber("AI_MAX_TOKENS", 256, 32, 2048));
  const requestedMaxTokens = maxTokens === undefined
    ? configuredMaxTokens
    : Math.max(32, Math.min(2048, Math.floor(maxTokens)));

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        top_p: topP,
        max_tokens: Math.min(configuredMaxTokens, requestedMaxTokens),
        stream: false,
        chat_template_kwargs: { enable_thinking: false },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      console.warn(`[ai] configured chat provider returned HTTP ${response.status}`);
      return null;
    }

    const payload = await response.json() as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    return typeof content === "string" && content.trim() ? content.trim() : null;
  } catch {
    console.warn("[ai] configured chat provider request failed");
    return null;
  }
}

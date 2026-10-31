import type { Config } from "@tooltips-help/core";
import { requireToken } from "../state.js";

/**
 * Thin client for Workers AI's REST endpoint. Used at setup time only.
 * Runtime decisions happen inside the Worker via the AI binding.
 * Every call asks for JSON mode with a schema so output is typed.
 */
export class WorkersAI {
  private base: string;
  private token: string;
  public spent = { inputTokens: 0, outputTokens: 0, calls: 0 };

  constructor(private cfg: Config) {
    this.base = `https://api.cloudflare.com/client/v4/accounts/${cfg.cloudflare.accountId}/ai/run/`;
    this.token = requireToken(cfg);
  }

  async json<T>(model: string, system: string, user: string, schema: object): Promise<T> {
    const res = await fetch(this.base + model, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_schema", json_schema: schema },
      }),
    });
    if (!res.ok) throw new Error(`Workers AI ${model}: ${res.status} ${await res.text()}`);
    const data = (await res.json()) as { result: { response: unknown; usage?: { prompt_tokens: number; completion_tokens: number } } };
    this.spent.calls++;
    this.spent.inputTokens += data.result.usage?.prompt_tokens ?? 0;
    this.spent.outputTokens += data.result.usage?.completion_tokens ?? 0;
    const r = data.result.response;
    return (typeof r === "string" ? JSON.parse(r) : r) as T;
  }
}

/**
 * Neurons per million tokens, [input, output], from developers.cloudflare.com/workers-ai/platform/pricing
 * as of 2026-10-20 ($0.011 per 1,000 neurons). Clef models bill input only. Re-check when models change.
 */
export const NEURON_RATES: Record<string, [number, number]> = {
  "@cf/zai-org/glm-5.3-flash": [13_636, 45_455],
  "@cf/zai-org/glm-5.3": [127_273, 400_000],
  "@cf/zai-org/glm-5.2": [127_273, 400_000],
  "@cf/zai-org/glm-4.7-flash": [5_500, 36_400],
  "@cf/openai/gpt-oss-120b": [31_818, 68_182],
  "@cf/openai/gpt-oss-20b": [18_182, 27_273],
  "@cf/deepseek-ai/deepseek-v4-pro-0813": [120_000, 360_000],
  "@cf/deepseek-ai/deepseek-v4-flash-0731": [40_000, 120_000],
  "@cf/cloudflare/clef-flash": [3_455, 0],
  "@cf/cloudflare/clef": [21_818, 0],
  "@cf/cloudflare/clef-omni": [13_636, 0],
};
/** Used for a model not in the table: about the median text model, so the estimate errs high rather than low. */
const DEFAULT_RATE: [number, number] = [30_000, 70_000];

/** Neuron estimate shown before generation runs. Free allowance is 10,000 neurons a day. */
export function estimateNeurons(inputTokens: number, model: string, outputTokens = 0): number {
  const [inRate, outRate] = NEURON_RATES[model] ?? DEFAULT_RATE;
  return Math.round((inputTokens / 1_000_000) * inRate + (outputTokens / 1_000_000) * outRate);
}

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

/** Rough neuron estimate shown before generation runs. Free tier is 10,000 neurons/day. */
export function estimateNeurons(inputTokens: number, model: string): number {
  // Placeholder rates; real per-model rates are on the pricing page and should be fetched or tabled.
  const perMillion = /glm-5\.3$|deepseek-v4-pro/.test(model) ? 12000 : /flash|20b/.test(model) ? 900 : 2500;
  return Math.round((inputTokens / 1_000_000) * perMillion);
}

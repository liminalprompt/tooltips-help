import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
// From packages/core/dist the prompts are in ../src/prompts. When core is bundled into the published CLI,
// this file runs from the CLI's dist/ and the prompts ship in ../assets/prompts.
const promptsDir =
  [join(here, "..", "src", "prompts"), join(here, "..", "assets", "prompts")].find((d) => existsSync(join(d, "digest.md"))) ??
  join(here, "..", "src", "prompts");

export type PromptName = "digest" | "faqs" | "terms" | "variants" | "brand";

/** Prompts live as editable Markdown so the review UI can show and tweak them. */
export function loadPrompt(name: PromptName, vars: Record<string, string | number> = {}): string {
  let text = readFileSync(join(promptsDir, `${name}.md`), "utf8");
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{{${k}}}`, String(v));
  return text;
}

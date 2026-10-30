import type { Bundle, Config } from "@tooltips-help/core";
import { requireToken } from "./state.js";

/**
 * Keep the AI Search instance (built-in storage) in sync with the reviewed deck.
 * One Markdown item per FAQ and per term, named by id so search chunks map back.
 * Items are small, so the whole deck re-uploads on every deploy; stale items are deleted.
 */
export async function syncAiSearchItems(cfg: Config, bundle: Bundle, log: (s: string) => void): Promise<void> {
  const token = requireToken(cfg);
  const base = `https://api.cloudflare.com/client/v4/accounts/${cfg.cloudflare.accountId}/ai-search/namespaces/default/instances/${cfg.cloudflare.aiSearchInstance}`;
  const headers = { Authorization: `Bearer ${token}` };

  const existing = new Map<string, string>(); // key -> item id
  for (let page = 1; page < 50; page++) {
    const r = await fetch(`${base}/items?per_page=50&page=${page}&source=builtin`, { headers });
    if (!r.ok) throw new Error(`AI Search list items ${r.status}: ${await r.text()}`);
    const j = (await r.json()) as { result: Array<{ id: string; key: string }>; result_info?: { total_count?: number } };
    for (const it of j.result ?? []) existing.set(it.key, it.id);
    if (!j.result?.length || j.result.length < 50) break;
  }

  const wanted = new Map<string, string>();
  for (const f of bundle.faqs.filter((f) => f.approved)) wanted.set(`${f.id}.md`, `# ${f.question}\n\nTopic: ${f.topic}\n\n${f.answer}`);
  for (const t of bundle.terms.filter((t) => t.approved)) wanted.set(`${t.id}.md`, `# ${t.term}\n\nAlso: ${t.aliases.join(", ")}\n\n${t.definition}`);

  let up = 0, del = 0;
  for (const [key, content] of wanted) {
    const fd = new FormData();
    fd.append("file", new Blob([content], { type: "text/markdown" }), key);
    const r = await fetch(`${base}/items`, { method: "POST", headers, body: fd });
    if (!r.ok) throw new Error(`AI Search upload ${key} ${r.status}: ${await r.text()}`);
    up++;
  }
  for (const [key, id] of existing) {
    if (wanted.has(key)) continue;
    const r = await fetch(`${base}/items/${id}`, { method: "DELETE", headers });
    if (r.ok) del++;
  }
  log(`AI Search: ${up} items uploaded, ${del} stale removed. Indexing continues in the background.`);
}

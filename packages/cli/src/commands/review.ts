import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pc from "picocolors";
import { readState, writeState, loadConfig } from "../state.js";
import { fetchStats } from "../analytics.js";
import { writeFileSync } from "node:fs";

/**
 * Serves the review UI (packages/ui) and a tiny JSON API over the .tooltips-help state.
 * Nothing leaves the machine. The UI lets the user approve, edit, or reject terms,
 * variants, FAQs, tweak prompts, set profiles, and see the size suggestion.
 */
export async function review(opts: { port: string }) {
  const here = dirname(fileURLToPath(import.meta.url));
  const uiDir = join(here, "..", "..", "..", "ui", "public");
  const port = Number(opts.port);
  const STATE_KEYS = ["pages", "digests", "faqs", "terms", "size-suggestion", "brand"];

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    if (url.pathname.startsWith("/api/state/")) {
      const key = url.pathname.replace("/api/state/", "");
      if (!STATE_KEYS.includes(key)) return send(res, 404, { error: "unknown key" });
      if (req.method === "GET") return send(res, 200, readState(key) ?? null);
      if (req.method === "PUT") {
        let body = "";
        for await (const c of req) body += c;
        writeState(key, JSON.parse(body));
        return send(res, 200, { ok: true });
      }
    }
    if (url.pathname === "/api/config") {
      if (req.method === "PUT") {
        let body = "";
        for await (const c of req) body += c;
        writeFileSync("tooltips-help.config.json", JSON.stringify(JSON.parse(body), null, 2));
        return send(res, 200, { ok: true });
      }
      return send(res, 200, existsSync("tooltips-help.config.json") ? JSON.parse(readFileSync("tooltips-help.config.json", "utf8")) : null);
    }
    if (url.pathname === "/api/stats") {
      try {
        return send(res, 200, await fetchStats(loadConfig(), Number(url.searchParams.get("days") ?? 30)));
      } catch (e) {
        return send(res, 200, { error: (e as Error).message });
      }
    }
    const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    const p = join(uiDir, file);
    if (existsSync(p)) {
      res.writeHead(200, { "Content-Type": file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html" });
      return res.end(readFileSync(p));
    }
    res.writeHead(404).end();
  });

  server.listen(port, () => console.log(pc.green(`Review UI: http://localhost:${port}`)));
}

function send(res: import("node:http").ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

import pc from "picocolors";
import { loadConfig } from "../state.js";
import { fetchStats } from "../analytics.js";

export async function statsCmd(opts: { days: string }) {
  const cfg = loadConfig();
  const s = await fetchStats(cfg, Number(opts.days));
  console.log(pc.cyan(`Last ${s.days} days\n`));
  console.log(pc.bold("Most hovered terms"));
  for (const r of s.byTerm.slice(0, 15)) {
    const ctr = r.shows ? Math.round((r.clicks / r.shows) * 100) : 0;
    console.log(`  ${r.term.padEnd(28)} ${String(Math.round(r.shows)).padStart(6)} shows  ${String(ctr).padStart(3)}% click  ${r.avg_dwell_ms ? Math.round(r.avg_dwell_ms) + "ms dwell" : ""}`);
  }
  if (s.byFraming.length) {
    console.log(pc.bold("\nFraming comparison (where personalization or A/B is on)"));
    const byTerm = new Map<string, typeof s.byFraming>();
    for (const r of s.byFraming) byTerm.set(r.term, [...(byTerm.get(r.term) ?? []), r]);
    for (const [term, rows] of [...byTerm].slice(0, 10)) {
      console.log(`  ${term}`);
      for (const r of rows) console.log(`    ${r.framing.padEnd(8)} ${String(Math.round(r.shows)).padStart(6)} shows  ${r.shows ? Math.round((r.clicks / r.shows) * 100) : 0}% click`);
    }
  }
  if (s.misses.length) {
    console.log(pc.bold("\nSearches with no answer (new FAQ candidates)"));
    for (const r of s.misses.slice(0, 15)) console.log(`  ${r.query.padEnd(50)} ${Math.round(r.count)}`);
  }
  console.log(pc.bold("\nPages with most tooltips shown"));
  for (const r of s.byPage.slice(0, 10)) console.log(`  ${r.path.padEnd(40)} ${Math.round(r.shows)}`);
}

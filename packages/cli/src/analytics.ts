import type { Config } from "@tooltips-help/core";
import { requireToken } from "./state.js";

/**
 * Same aggregates as the Worker's /stats, over the Analytics Engine SQL REST API.
 * Needs a token with Account Analytics: Read.
 */
export interface Stats {
  days: number;
  byTerm: Array<{ term: string; shows: number; dismisses: number; clicks: number; avg_dwell_ms: number | null }>;
  byFraming: Array<{ term: string; framing: string; shows: number; clicks: number; avg_dwell_ms: number | null }>;
  byPage: Array<{ path: string; shows: number }>;
  misses: Array<{ query: string; count: number }>;
}

export async function fetchStats(cfg: Config, days = 30, dataset = "tooltips_help_events"): Promise<Stats> {
  const token = requireToken(cfg);
  const url = `https://api.cloudflare.com/client/v4/accounts/${cfg.cloudflare.accountId}/analytics_engine/sql`;
  const since = `timestamp >= NOW() - INTERVAL '${days}' DAY`;
  const q = async <T>(sql: string): Promise<T[]> => {
    const r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: sql + " FORMAT JSON" });
    if (!r.ok) throw new Error(`Analytics SQL ${r.status}: ${await r.text()}`);
    return ((await r.json()) as { data: T[] }).data;
  };
  return {
    days,
    byTerm: await q(`SELECT index1 AS term,
        SUM(IF(blob1 = 'show', double2, 0)) AS shows,
        SUM(IF(blob1 = 'dismiss', double2, 0)) AS dismisses,
        SUM(IF(blob1 = 'click', double2, 0)) AS clicks,
        AVG(IF(blob1 = 'dismiss', double1, NULL)) AS avg_dwell_ms
      FROM ${dataset} WHERE ${since} GROUP BY term ORDER BY shows DESC LIMIT 250`),
    byFraming: await q(`SELECT index1 AS term, blob2 AS framing,
        SUM(IF(blob1 = 'show', double2, 0)) AS shows,
        SUM(IF(blob1 = 'click', double2, 0)) AS clicks,
        AVG(IF(blob1 = 'dismiss', double1, NULL)) AS avg_dwell_ms
      FROM ${dataset} WHERE ${since} AND blob2 != '' GROUP BY term, framing ORDER BY term, shows DESC LIMIT 1000`),
    byPage: await q(`SELECT blob4 AS path, SUM(IF(blob1 = 'show', double2, 0)) AS shows
      FROM ${dataset} WHERE ${since} AND blob4 != '' GROUP BY path ORDER BY shows DESC LIMIT 100`),
    misses: await q(`SELECT blob6 AS query, SUM(double2) AS count
      FROM ${dataset} WHERE ${since} AND blob1 = 'search_miss' AND blob6 != '' GROUP BY query ORDER BY count DESC LIMIT 50`),
  };
}

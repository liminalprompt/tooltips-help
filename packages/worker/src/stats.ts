import type { Env } from "./env.js";

/**
 * Aggregates for the owner dashboard, via the Analytics SQL binding.
 * Mirrors packages/cli/src/analytics.ts, which runs the same SQL over the REST API.
 */
export async function stats(env: Env, days = 30) {
  if (!env.ANALYTICS_SQL) return null;
  const ds = env.EVENTS_DATASET ?? "tooltips_help_events";
  const from = `events.analyticsEngine."${ds}"`;
  const since = `timestamp >= NOW() - INTERVAL '${days}' DAY`;

  const byTerm = await env.ANALYTICS_SQL.query({
    query: `SELECT index1 AS term,
              SUM(IF(blob1 = 'show', double2, 0)) AS shows,
              SUM(IF(blob1 = 'dismiss', double2, 0)) AS dismisses,
              SUM(IF(blob1 = 'click', double2, 0)) AS clicks,
              AVG(IF(blob1 = 'dismiss', double1, NULL)) AS avg_dwell_ms
            FROM ${from} WHERE ${since}
            GROUP BY term ORDER BY shows DESC LIMIT 250`,
  });

  const byFraming = await env.ANALYTICS_SQL.query({
    query: `SELECT index1 AS term, blob2 AS framing,
              SUM(IF(blob1 = 'show', double2, 0)) AS shows,
              SUM(IF(blob1 = 'click', double2, 0)) AS clicks,
              AVG(IF(blob1 = 'dismiss', double1, NULL)) AS avg_dwell_ms
            FROM ${from} WHERE ${since} AND blob2 != ''
            GROUP BY term, framing ORDER BY term, shows DESC LIMIT 1000`,
  });

  const byPage = await env.ANALYTICS_SQL.query({
    query: `SELECT blob4 AS path, SUM(IF(blob1 = 'show', double2, 0)) AS shows
            FROM ${from} WHERE ${since} AND blob4 != ''
            GROUP BY path ORDER BY shows DESC LIMIT 100`,
  });

  const misses = await env.ANALYTICS_SQL.query({
    query: `SELECT blob6 AS query, SUM(double2) AS count
            FROM ${from} WHERE ${since} AND blob1 = 'search_miss' AND blob6 != ''
            GROUP BY query ORDER BY count DESC LIMIT 50`,
  });

  return { days, byTerm: byTerm.data, byFraming: byFraming.data, byPage: byPage.data, misses: misses.data };
}

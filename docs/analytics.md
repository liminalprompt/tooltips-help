# Analytics

Events are written to a Workers Analytics Engine dataset (default name `tooltips_help_events`) through the `EVENTS` binding. Writes are non-blocking and do not count against KV.

## Data point schema

One point per event. Written by `recordEvent` in `packages/worker/src/events.ts`.

| Field | Content |
|---|---|
| `index1` | term id (`term-12`), or `none` for a search miss. The only index, because every query groups by term. |
| `blob1` | event type: `show`, `dismiss`, `click`, `search`, `search_miss` |
| `blob2` | framing shown (`plain`, `value`, ...) or empty |
| `blob3` | decision source: `default`, `rules`, `ab`, `local-model`, `clef`, or empty |
| `blob4` | page path, up to 200 characters |
| `blob5` | matched profile id, or empty |
| `blob6` | normalized search query, search events only |
| `double1` | dwell in milliseconds for `dismiss`, else 0 |
| `double2` | always 1, for counting |

`show` is written by `/decide` when a decision is made. `dismiss` and `click` come from the client via `/events`. `search` and `search_miss` come from `/search`.

## Queries

Three places run the same SQL: the Worker's `/stats` (Analytics SQL binding), the CLI's `stats` command (REST SQL API with the token), and the UI's Stats tab (whichever of the two is behind it).

Per term:

```sql
SELECT index1 AS term,
       SUM(IF(blob1 = 'show', double2, 0))    AS shows,
       SUM(IF(blob1 = 'dismiss', double2, 0)) AS dismisses,
       SUM(IF(blob1 = 'click', double2, 0))   AS clicks,
       AVG(IF(blob1 = 'dismiss', double1, NULL)) AS avg_dwell_ms
FROM tooltips_help_events
WHERE timestamp >= NOW() - INTERVAL '30' DAY
GROUP BY term ORDER BY shows DESC LIMIT 250
```

Per framing (meaningful when A/B or personalization is on): the same grouped by `index1, blob2` where `blob2 != ''`.

Per page: grouped by `blob4`.

Unanswered searches:

```sql
SELECT blob6 AS query, SUM(double2) AS count
FROM tooltips_help_events
WHERE timestamp >= NOW() - INTERVAL '30' DAY AND blob1 = 'search_miss' AND blob6 != ''
GROUP BY query ORDER BY count DESC LIMIT 50
```

Through the Analytics SQL binding the table is `events.analyticsEngine."tooltips_help_events"`; through the Analytics Engine REST API it is the bare dataset name. Analytics Engine samples adaptively at high volume and the SQL layer applies sample weights to counts and averages.

## Retention and limits

Data points are kept three months. Free plan: 100,000 writes and 10,000 read queries a day. One hover produces at most three points. See [limits-and-costs.md](limits-and-costs.md).

## Reading the numbers

- A high `shows` count with very short average dwell means visitors brush the term by accident. Consider turning the term off on that page.
- A high dwell with low click-through to the glossary is normal; a very high dwell may mean the definition is not landing.
- Framing comparison needs volume. With fewer than a few hundred shows per framing, differences are noise.
- Search misses are the direct list of questions the site does not answer. They are the best source of new FAQs.

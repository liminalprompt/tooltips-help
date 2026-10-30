import type { ClientEvent, Decision, SessionState } from "@tooltips-help/core";
import type { Env } from "./env.js";

/**
 * One data point per event. Index is the term id since every query groups by term.
 * blob1 type, blob2 framing, blob3 source, blob4 page path, blob5 profile.
 * blob6 normalized search query (search events only). double1 dwell ms, double2 = 1 for counting.
 */
export function recordEvent(env: Env, e: ClientEvent, profile?: string): void {
  env.EVENTS?.writeDataPoint({
    indexes: [e.term.slice(0, 96)],
    blobs: [e.type, e.framing ?? "", e.source ?? "", (e.path ?? "").slice(0, 200), profile ?? "", (e.query ?? "").slice(0, 200)],
    doubles: [e.dwell ?? 0, 1],
  });
}

export function recordDecision(env: Env, s: SessionState, d: Decision, path: string, profile?: string): void {
  recordEvent(env, { type: "show", term: s.element, framing: d.framing, source: d.source, path, t: Date.now() }, profile);
}

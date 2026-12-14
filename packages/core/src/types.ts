/** Copy framings a term can be served in. Clef picks one at runtime. */
export const FRAMINGS = ["plain", "value", "trust", "tech", "resume"] as const;
export type Framing = (typeof FRAMINGS)[number];

export interface Variant {
  framing: Framing;
  /** One or two sentences. Hard cap enforced at generation time. */
  text: string;
  approved: boolean;
}

export interface Term {
  id: string;
  term: string;
  aliases: string[];
  /** Short definition used as the default tooltip and on the glossary page. */
  definition: string;
  variants: Variant[];
  /** Ranking inputs, filled by the crawl and detection passes. */
  stats: {
    pagesSeen: number;
    occurrences: number;
    definedInPlace: boolean;
    faqMentions: number;
  };
  score: number;
  /** Starting default is true at generation. Publishes only together with reviewed (see isKept). */
  approved: boolean;
  /** Set by the owner's Keep or Skip in review. Unset means not reached yet, so the word does not publish. */
  reviewed?: boolean;
  relatedFaqIds: string[];
  /** One real sentence from the site containing the term, shown on the review card. */
  example?: { sentence: string; url: string; title: string };
  /** Pages where the term appears, most occurrences first. */
  pages: { url: string; title: string; count: number }[];
  /** Give this term its own glossary page. */
  glossaryPage: boolean;
  /** Set when the definition was edited after the framings were written; cleared when they are rewritten. */
  variantsStale?: boolean;
  /**
   * Which mentions on a page get a tooltip. Unset means the site default
   * (generation.mentions, "first" unless changed).
   */
  mentions?: "first" | "all";
  /** Page paths where this term never gets a tooltip. Exact paths or globs like /blog/*. */
  excludePaths?: string[];
}

export interface Faq {
  id: string;
  question: string;
  answer: string;
  /** Short grouping label for the help center, e.g. "Shipping", "Billing". */
  topic: string;
  sourceUrls: string[];
  /** Starting default is true at generation. Publishes only together with reviewed (see isKept). */
  approved: boolean;
  /** Set when the owner includes or excludes the question in review. Unset means not reviewed, so it does not publish. */
  reviewed?: boolean;
}

/** Help-center search. The client sends lexical candidates; Clef picks or declines. */
export interface SearchRequest {
  q: string;
  /** ids of FAQs/terms the client's lexical index ranked highest, best first, max 10 */
  candidates: string[];
}
export interface SearchResponse {
  /** id of the best answer, or null when nothing answers the question */
  best: string | null;
  confidence: number;
  source: "clef" | "lexical" | "none";
}

export interface CrawledPage {
  url: string;
  title: string;
  text: string;
  wordCount: number;
}

export interface SiteBrand {
  fontFamily: string;
  colors: { primary: string; text: string; background: string };
  logoUrl?: string;
  faviconUrl?: string;
  siteName: string;
}

/** The bundle the Worker and client consume. Everything in it was reviewed. */
export interface Bundle {
  version: 1;
  generatedAt: string;
  siteName: string;
  terms: Term[];
  faqs: Faq[];
  perPageCap: number;
  /** Site default for how many mentions per page get a tooltip. */
  mentions: "first" | "all";
  /** Site-wide paths where no tooltip appears, and whether pages with payment or password fields are skipped. */
  excludePaths?: string[];
  skipSensitivePages?: boolean;
  glossaryBase?: string;
  /** Where the published pages are confirmed to be served from (the site's own domain once routed, else unset = this Worker). */
  pagesOrigin?: string;
  help?: { basePath: string; contactUrl?: string; title: string; searchLog?: "queries" | "counts" | "none" };
  agents?: { summary?: string; signals: { search: string; aiInput: string; aiTrain: string } };
  siteUrl?: string;
  personalization: { enabled: boolean; abTest: boolean };
  /** Profiles are duplicated into the bundle so the Worker needs no config file. */
  profiles: unknown[];
}

/** Compact session state sent to the Worker. Keep it small: Clef truncates long text state. */
export interface SessionState {
  element: string;
  profile?: string;
  visits: number;
  referrer?: string;
  utmCampaign?: string;
  device: "mobile" | "desktop";
  pagesThisSession: number;
  scrollPct: number;
  knownCustomer: boolean;
  cartState?: "none" | "active" | "abandoned";
}

export interface Decision {
  framing: Framing;
  show: boolean;
  source: "default" | "rules" | "ab" | "local-model" | "clef";
  probabilities?: Record<Framing, number>;
}

/** Feedback event from the client. Becomes one Analytics Engine data point. */
export interface ClientEvent {
  type: "show" | "dismiss" | "click" | "search" | "search_miss";
  term: string;
  framing?: Framing;
  source?: string;
  path?: string;
  dwell?: number;
  /** For search events: the normalized query. */
  query?: string;
  t: number;
}

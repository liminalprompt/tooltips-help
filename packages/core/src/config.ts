import { z } from "zod";
import { FRAMINGS } from "./types.js";

/** A rule matches session signals to a profile. All listed conditions must hold. */
export const RuleSchema = z.object({
  referrerIncludes: z.array(z.string()).optional(),
  utmCampaignIncludes: z.array(z.string()).optional(),
  minVisits: z.number().int().optional(),
  knownCustomer: z.boolean().optional(),
  cartState: z.enum(["none", "active", "abandoned"]).optional(),
  device: z.enum(["mobile", "desktop"]).optional(),
});

export const ProfileSchema = z.object({
  id: z.string(),
  label: z.string(),
  rules: RuleSchema,
  /**
   * 0 = default variant only, no model call
   * 1 = rules pick a preferred framing
   * 2 = in-browser model (when trained) refines it
   * 3 = Clef-flash decides at the edge
   */
  personalizationLevel: z.number().int().min(0).max(3),
  preferredFraming: z.enum(FRAMINGS).optional(),
});

export const ModelsSchema = z.object({
  /** One-time generation. Defaults keep a free-tier account working end to end. */
  /**
   * Digest: 131K context, free-plan eligible, and the cheapest JSON-capable model on Workers AI
   * (about 5,500 neurons per million input tokens). glm-5.3-flash has 1M context but needs
   * Workers Paid; set it here if you have that plan and a very large site.
   */
  digest: z.string().default("@cf/zai-org/glm-4.7-flash"),
  extract: z.string().default("@cf/openai/gpt-oss-120b"),
  copywrite: z.string().default("@cf/openai/gpt-oss-120b"),
  /** Opt-in quality tier for the copywriting pass. Needs Workers Paid plan. */
  copywriteQuality: z.string().default("@cf/zai-org/glm-5.3"),
  /** Runtime decisions. Picks among variants, never writes. */
  decide: z.string().default("@cf/cloudflare/clef-flash"),
});

export const ConfigSchema = z.object({
  site: z.object({
    url: z.string().url(),
    name: z.string().optional(),
    sitemap: z.string().url().optional(),
    maxPages: z.number().int().default(500),
  }),
  cloudflare: z.object({
    accountId: z.string(),
    /** Read from CLOUDFLARE_API_TOKEN env var. Never written to disk. */
    tokenEnv: z.string().default("CLOUDFLARE_API_TOKEN"),
    workerName: z.string().default("tooltips-help"),
    kvNamespace: z.string().default("TOOLTIPS_HELP_CACHE"),
    /** AI Search instance (built-in storage) that holds approved FAQs and terms for help search. */
    aiSearchInstance: z.string().default("tooltips-help-search"),
  }),
  models: ModelsSchema.prefault({}),
  generation: z.object({
    faqTarget: z.number().int().default(100),
    /** null = let the crawl suggest one. */
    glossaryTarget: z.number().int().nullable().default(null),
    glossaryFloor: z.number().int().default(25),
    glossaryCeiling: z.number().int().default(250),
    perPageCap: z.number().int().default(6),
    /** "first": only the first mention of a term on a page gets a tooltip. "all": every mention. Per-term override on the card. */
    mentions: z.enum(["first", "all"]).default("first"),
    variantMaxChars: z.number().int().default(160),
    useQualityTier: z.boolean().default(false),
  }).prefault({}),
  /**
   * Where tooltips may appear. excludePaths are site-wide: no tooltip on a matching path,
   * whatever the word. Globs allowed (`/checkout*`). skipSensitivePages makes the client stay
   * silent on any page with a payment or password field, whatever the path.
   */
  placement: z.object({
    excludePaths: z.array(z.string()).default(["/cart", "/checkout*", "/checkouts/*", "/account/*", "/my-account/*", "/login", "/wp-admin/*"]),
    skipSensitivePages: z.boolean().default(true),
  }).prefault({}),
  glossaryPages: z.object({
    enabled: z.boolean().default(false),
    basePath: z.string().default("/glossary"),
    outDir: z.string().default("./dist/glossary"),
  }).prefault({}),
  /**
   * Where visitors reach the published pages (help center, glossary, llms.txt) when that is not
   * the Worker itself: `https://example.com` once `/help/*` and friends are routed to the Worker
   * on the site's own domain. Links in llms.txt, glossary.json and the admin use it. The pages
   * themselves are served wherever the request arrives, so leaving it unset keeps the Worker URL.
   */
  pagesOrigin: z.string().url().optional(),
  /** Static help center page: search over FAQs and glossary, grouped FAQs, A to Z terms. */
  help: z.object({
    enabled: z.boolean().default(true),
    basePath: z.string().default("/help"),
    outDir: z.string().default("./dist/help"),
    title: z.string().default("Help center"),
    /** Shown when search finds nothing. */
    contactUrl: z.string().optional(),
    /**
     * What /search writes to Analytics Engine. "queries": the normalized question text, so unanswered
     * questions show up as FAQ candidates (default). "counts": only that a search hit or missed, no text.
     * "none": nothing. Retention is Analytics Engine's own (three months) and is not adjustable per dataset.
     */
    searchLog: z.enum(["queries", "counts", "none"]).default("queries"),
  }).prefault({}),
  /**
   * Machine-readable publishing for AI assistants and crawlers: llms.txt, llms-full.txt,
   * Markdown twins of every page, a JSON feed, and generated robots.txt content signals.
   * Content signals follow the robots.txt "Content-Signal" convention; "unset" omits the key.
   */
  agents: z.object({
    enabled: z.boolean().default(true),
    /** One paragraph about the business, used at the top of llms.txt. Generated from the digest when empty. */
    summary: z.string().optional(),
    signals: z.object({
      search: z.enum(["yes", "no", "unset"]).default("yes"),
      aiInput: z.enum(["yes", "no", "unset"]).default("yes"),
      aiTrain: z.enum(["yes", "no", "unset"]).default("unset"),
    }).prefault({}),
  }).prefault({}),
  /**
   * Personalization is an add-on over the reviewed deck. Off by default: every visitor
   * gets the plain definition and no model is called. abTest serves a random approved
   * framing per session so framings can be compared before any model is involved.
   */
  personalization: z.object({
    enabled: z.boolean().default(false),
    abTest: z.boolean().default(false),
  }).prefault({}),
  profiles: z.array(ProfileSchema).default([]),
});

export type Config = z.infer<typeof ConfigSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
export type Rule = z.infer<typeof RuleSchema>;

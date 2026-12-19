export interface Env {
  AI: Ai;
  CACHE: KVNamespace;
  /** Static assets: admin UI under /admin/, client script at /tooltips-help.js. */
  ASSETS: Fetcher;
  /** Workflows that run the crawl and the generation pipeline inside the account. */
  CRAWL: Workflow;
  GENERATE: Workflow;
  /** Workers Analytics Engine dataset. Every show/dismiss/click/decide/search becomes one data point. */
  EVENTS: AnalyticsEngineDataset;
  /** Analytics SQL binding (Wrangler 4.145+). Optional; stats are unavailable without it. */
  ANALYTICS_SQL?: { query(req: { query: string; params?: unknown }): Promise<{ data: Record<string, unknown>[]; rows: number }> };
  /** AI Search instance binding (built-in storage) holding approved FAQs and terms as items. */
  HELP_SEARCH?: {
    search(req: {
      query: string;
      ai_search_options?: { retrieval?: { max_num_results?: number; retrieval_type?: "vector" | "keyword" | "hybrid"; match_threshold?: number }; query_rewrite?: { enabled: boolean } };
    }): Promise<{ chunks: Array<{ id: string; text: string; score: number; item: { key: string } }> }>;
    items: {
      upload(name: string, content: string | Blob, opts?: { metadata?: Record<string, string> }): Promise<{ id: string; key: string }>;
      list(params?: { page?: number; per_page?: number; source?: string }): Promise<{ result: Array<{ id: string; key: string }>; result_info?: { total_count?: number } }>;
      delete(id: string): Promise<void>;
    };
  };
  PER_PAGE_CAP: string;
  EVENTS_DATASET?: string;
  /** Optional: restrict which origins may call the public runtime routes. Comma-separated. */
  ALLOWED_ORIGINS?: string;
  /**
   * Optional fallback gate for /admin and /api when Cloudflare Access is not set up yet.
   * Set with `wrangler secret put ADMIN_PASSWORD`. Access is the recommended protection.
   */
  ADMIN_PASSWORD?: string;
  /**
   * Cloudflare Access as a self-hosted Zero Trust application in front of /admin and /api: the Worker
   * verifies the Cf-Access-Jwt-Assertion JWT against these. Team domain like "myteam.cloudflareaccess.com",
   * AUD is the application's audience tag. Access enabled from the Worker's own dashboard page needs
   * neither: the runtime passes ctx.access. Without either, the header is ignored.
   */
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /**
   * Optional external writer for FAQs, term definitions and the five framings: any OpenAI-compatible
   * Chat Completions endpoint with JSON-schema output. Set all three as Worker secrets, or leave all unset
   * to stay on Workers AI. WRITER_API_KEY is the bearer token.
   */
  WRITER_API_KEY?: string;
  /** Base URL of the writer endpoint, such as https://api.slashy.com/v1. */
  WRITER_API_URL?: string;
  /** Model name sent to the writer endpoint, such as prose. */
  WRITER_MODEL?: string;
  /** Optional per-visitor rate limit on /decide, /search and /events. See wrangler.toml. */
  RATE_LIMIT?: RateLimit;
}

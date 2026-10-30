export interface Env {
  AI: Ai;
  CACHE: KVNamespace;
  /** Workers Analytics Engine dataset. Every show/dismiss/click/decide becomes one data point. */
  EVENTS: AnalyticsEngineDataset;
  /** Analytics SQL binding (Wrangler 4.145+). Optional; /stats returns 501 without it. */
  ANALYTICS_SQL?: { query(req: { query: string; params?: unknown }): Promise<{ data: Record<string, unknown>[]; rows: number }> };
  /** AI Search instance binding (built-in storage) holding approved FAQs and terms as items. */
  HELP_SEARCH?: {
    search(req: {
      query: string;
      ai_search_options?: { retrieval?: { max_num_results?: number; retrieval_type?: "vector" | "keyword" | "hybrid"; match_threshold?: number }; query_rewrite?: { enabled: boolean } };
    }): Promise<{ chunks: Array<{ id: string; text: string; score: number; item: { key: string } }> }>;
  };
  PER_PAGE_CAP: string;
  EVENTS_DATASET?: string;
  /** Optional: restrict which origins may call the Worker. Comma-separated. */
  ALLOWED_ORIGINS?: string;
}

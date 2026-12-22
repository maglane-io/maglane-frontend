export interface GlobalSettings {
  protocols: {
    http: boolean;
    https: boolean;
    socks4: boolean;
    socks5: boolean;
  };

  checker: {
    dynamic_threads: boolean;
    threads: number;
    max_threads: number;
    save_responses: boolean;
    retries: number;
    timeout: number;
    /** Monthly checks of every workspace without its own allowance. */
    monthly_checks_per_workspace: number;
    /** No default limit; inheriting workspaces must choose a fixed interval. */
    unlimited_monthly_checks: boolean;
    judges_threads: number;
    judges_timeout: number;
    judges: {
      url: string;
      regex: string;
    }[];
    judge_timer: {
      days: number;
      hours: number;
      minutes: number;
      seconds: number;
    };
    use_https_for_socks: boolean;
    ip_lookup: string;
    standard_header: string[];
    proxy_header: string[];
  };

  scraper: {
    dynamic_threads: boolean;
    threads: number;
    max_threads: number;
    retries: number;
    timeout: number;

    /** Monthly scrapes of every workspace without its own allowance. */
    monthly_scrapes_per_workspace: number;
    /** No default limit; inheriting workspaces must choose a fixed interval. */
    unlimited_monthly_scrapes: boolean;
    respect_robots_txt: boolean;

    scrape_sites: string[];
  };

  proxy_limits: {
    enabled: boolean;
    max_per_user: number;
    exclude_admins: boolean;
  };

  plugins: {
    ipgeolocation?: IPGeolocationPluginSettings;
    /** Missing on backends that predate the SearXNG plugin. */
    searxng?: SearXNGPluginSettings;
    geolite: {
      enabled: boolean;
      api_key: string;
      auto_update: boolean;
      update_timer: {
        days: number;
        hours: number;
        minutes: number;
        seconds: number;
      };
      last_updated_at?: string | null;
    };
    abuseipdb: {
      enabled: boolean;
      api_key: string;
      max_age_in_days: number;
      daily_limit: number;
      daily_remaining: number;
      daily_reset_at?: string | null;
      last_checked_at?: string | null;
      last_error?: string | null;
    };
  };

  blacklist_timer: {
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
  };

  blacklist_sources: string[];
  website_blacklist: string[];

  /** Has no page of its own. Every save sends it back, because the API replaces all settings at once. */
  runtime?: unknown;
}

export interface IPGeolocationPluginSettings {
  enabled: boolean;
  api_key: string;
  include_security: boolean;
  daily_credit_limit: number;
  cache_hours: number;
}

export interface IPGeolocationStatus {
  used_credits: number;
  daily_credit_limit: number;
  reset_at: string;
  next_request_at?: string | null;
  last_checked_at?: string | null;
  last_error: string;
}

export type SearXNGTimeRange = '' | 'day' | 'week' | 'month' | 'year';

export interface SearXNGPluginSettings {
  enabled: boolean;
  base_url: string;
  target_workspace_id: number;
  queries: string[];
  engines: string[];
  time_range: SearXNGTimeRange;
  pages_per_query: number;
  interval_minutes: number;
  max_active_sources: number;
  max_new_sources_per_run: number;
  prune_empty_failures: number;
  prune_after_hours: number;
  cooldown_hours: number;
  auto_tag_ids: number[];
  request_timeout_ms: number;
  respect_robots_txt: boolean;
  github_token: string;
}

/** idle (never ran), success, partial (some queries failed), capped (source limit reached) or error. */
export type SearXNGRunStatus = 'idle' | 'success' | 'partial' | 'capped' | 'error';

export interface SearXNGStatus {
  enabled: boolean;
  active: boolean;
  base_url: string;
  target_workspace_id: number;
  interval_minutes: number;
  max_active_sources: number;
  active_discovered_sources: number;
  pruned_discovered_sources: number;
  in_cooldown_sources: number;
  last_status: SearXNGRunStatus | string;
  last_error: string;
  last_run_at?: string | null;
  next_run_at?: string | null;
  last_queries_run: number;
  last_candidates_found: number;
  last_sources_added: number;
  last_sources_pruned: number;
  total_sources_added: number;
  total_sources_pruned: number;
}

export interface SearXNGTag {
  id: number;
  name: string;
  color: string;
}

/** A workspace the plugin may add sources to: every member is an instance admin. */
export interface SearXNGWorkspace {
  id: number;
  name: string;
  personal: boolean;
  tags: SearXNGTag[];
}

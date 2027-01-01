
window.RIPPLEMAP_SUPABASE_CONFIG = {
  url: "https://hmbpssmdojpxqamlxgsu.supabase.co",
  anonKey: "sb_publishable_vMoN9Ugbds_PtUQ9DnMB_g__8GN6-P-"
};


window.rippleMapSupabaseReady = function () {
  const config = window.RIPPLEMAP_SUPABASE_CONFIG;

  return Boolean(
    config &&
    typeof config.url === "string" &&
    config.url.trim() ===
      "https://hmbpssmdojpxqamlxgsu.supabase.co" &&
    typeof config.anonKey === "string" &&
    config.anonKey.trim().length > 0 &&
    window.supabase &&
    typeof window.supabase.createClient === "function"
  );
};


window.rippleMapGetSupabaseClient = function () {
  if (!window.rippleMapSupabaseReady()) return null;

  if (!window.__rippleMapSupabaseClient) {
    const config = window.RIPPLEMAP_SUPABASE_CONFIG;

    window.__rippleMapSupabaseClient =
      window.supabase.createClient(
        config.url.trim(),
        config.anonKey.trim()
      );
  }

  return window.__rippleMapSupabaseClient;
};

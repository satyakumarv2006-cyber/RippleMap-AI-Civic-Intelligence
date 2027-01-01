import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

// RippleMap AI — optional, explicitly requested place search.
// This endpoint does not submit reports, select exact issue coordinates,
// or forward the citizen's location, photo, IP address or complaint text.
const MAX_BODY_BYTES = 2048;
const MAX_QUERY_LENGTH = 120;
const MAX_RESULTS = 5;
const UPSTREAM_TIMEOUT_MS = 8000;
const COUNTRY_CODE = "in";

// Separate counters from submit-report and classify-complaint.
// Conservative prototype limits; these count attempts, including failures.
const PER_IP_MAX = 12;
const PER_IP_WINDOW = 600;
const GLOBAL_SECOND_MAX = 2;
const GLOBAL_MINUTE_MAX = 30;
const GLOBAL_DAY_MAX = 500;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function json(payload: unknown, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      ...extraHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readQuery(req: Request): Promise<string | Response> {
  if (!/^application\/json(?:\s*;|\s*$)/i.test(req.headers.get("content-type") || "")) {
    return json({ error: "Use application/json." }, 415);
  }

  const encoding = req.headers.get("content-encoding");
  if (encoding && encoding.trim().toLowerCase() !== "identity") {
    return json({ error: "Compressed request bodies are not supported." }, 415);
  }

  const advertised = req.headers.get("content-length");
  if (advertised !== null) {
    const length = Number(advertised);
    if (!/^\d+$/.test(advertised) || !Number.isSafeInteger(length)) {
      return json({ error: "Invalid content length." }, 400);
    }
    if (length > MAX_BODY_BYTES) {
      return json({ error: "Search request is too large." }, 413);
    }
  }

  if (!req.body) return json({ error: "A JSON request body is required." }, 400);

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;

      if (total > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return json({ error: "Search request is too large." }, 413);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const body: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!isRecord(body) || typeof body.query !== "string") {
      return json({ error: "Enter a village, area, town or city name." }, 400);
    }

    // Accept Unicode place names while excluding control characters.
    const raw = body.query;
    if (/[\u0000-\u001f\u007f]/u.test(raw)) {
      return json({ error: "Enter a valid place name." }, 400);
    }
    const query = raw.trim().replace(/\s+/gu, " ");
    if (query.length < 3 || query.length > MAX_QUERY_LENGTH) {
      return json({ error: "Place names must contain 3–120 characters." }, 400);
    }
    return query;
  } catch {
    return json({ error: "Invalid JSON search request." }, 400);
  }
}

async function fingerprint(salt: string, scope: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:ripplemap:search-places:v1:${scope}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

type PlaceResult = {
  label: string;
  latitude: number;
  longitude: number;
  type: string;
};

function normalizeResults(payload: unknown): PlaceResult[] | null {
  if (!isRecord(payload) || !Array.isArray(payload.results)) return null;

  const results: PlaceResult[] = [];
  const seen = new Set<string>();

  for (const place of payload.results) {
    if (!isRecord(place)) continue;

    const latitude = place.lat;
    const longitude = place.lon;
    if (
      typeof latitude !== "number" || !Number.isFinite(latitude) ||
      latitude < -90 || latitude > 90 ||
      typeof longitude !== "number" || !Number.isFinite(longitude) ||
      longitude < -180 || longitude > 180 ||
      place.country_code !== COUNTRY_CODE ||
      typeof place.formatted !== "string"
    ) continue;

    const label = place.formatted.trim().slice(0, 300);
    if (!label) continue;

    const key = `${latitude}:${longitude}:${label.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const type = typeof place.result_type === "string"
      ? place.result_type.slice(0, 40)
      : "unknown";

    results.push({ label, latitude, longitude, type });
    if (results.length >= MAX_RESULTS) break;
  }

  return results;
}

export default {
  fetch: withSupabase(
    { auth: ["publishable"] },
    async (req, ctx) => {
      if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
      }
      if (req.method !== "POST") {
        return json({ error: "Method not allowed." }, 405);
      }

      try {
        const query = await readQuery(req);
        if (query instanceof Response) return query;

        const apiKey = Deno.env.get("GEOAPIFY_API_KEY");
        const salt = Deno.env.get("RATE_LIMIT_SALT");
        if (!apiKey?.trim() || !salt?.trim()) {
          console.error("Place search configuration is incomplete.");
          return json({ error: "Place search is not configured. Use GPS or the map." }, 503);
        }

        // Same hosted gateway header as the existing classifier.
        // Never trust a browser-supplied IP in the JSON body.
        const clientIp = req.headers.get("cf-connecting-ip")?.trim();
        if (!clientIp) {
          return json({ error: "Could not verify your connection. Use GPS or the map." }, 503);
        }

        const limits = [
          { scope: `ip:${clientIp}`, max: PER_IP_MAX, window: PER_IP_WINDOW },
          { scope: "global:day", max: GLOBAL_DAY_MAX, window: 86400 },
          { scope: "global:minute", max: GLOBAL_MINUTE_MAX, window: 60 },
          { scope: "global:second", max: GLOBAL_SECOND_MAX, window: 1 }
        ];

        for (const limit of limits) {
          const key = await fingerprint(salt, limit.scope);
          const { data: allowed, error } = await ctx.supabaseAdmin.rpc(
            "check_report_rate_limit",
            {
              p_fingerprint: key,
              p_max_requests: limit.max,
              p_window_seconds: limit.window
            }
          );

          if (error || typeof allowed !== "boolean") {
            console.error("Place search rate-limit check failed.");
            return json({ error: "Place search is temporarily unavailable. Use GPS or the map." }, 503);
          }

          if (!allowed) {
            return json(
              { error: "Search limit reached. Try again later or select a location on the map." },
              429,
              { "Retry-After": String(limit.window) }
            );
          }
        }

        // Fixed upstream host: the browser cannot supply a provider URL.
        // Do not log this URL (it contains the API key and search text).
        const url = new URL("https://api.geoapify.com/v1/geocode/search");
        url.searchParams.set("text", query);
        url.searchParams.set("filter", `countrycode:${COUNTRY_CODE}`);
        url.searchParams.set("bias", "countrycode:none");
        url.searchParams.set("format", "json");
        url.searchParams.set("lang", "en");
        url.searchParams.set("limit", String(MAX_RESULTS));
        url.searchParams.set("apiKey", apiKey.trim());

        let upstream: Response;
        try {
          upstream = await fetch(url, {
            method: "GET",
            redirect: "error",
            headers: { "Accept": "application/json" },
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
          });
        } catch {
          console.warn("Place search provider request failed.");
          return json({ error: "Place search is unavailable. Use GPS or select the location manually." }, 503);
        }

        if (!upstream.ok) {
          console.warn("Place search provider returned HTTP", upstream.status);
          return json(
            { error: "Place search is temporarily unavailable. Use GPS or the map." },
            upstream.status === 429 ? 429 : 502
          );
        }

        const payload: unknown = await upstream.json();
        const results = normalizeResults(payload);
        if (results === null) {
          console.warn("Unexpected place search provider response.");
          return json({ error: "Place search returned an invalid response." }, 502);
        }

        return json({ results, provider: "Geoapify" });
      } catch {
        // Do not log exception details; provider URLs may contain a key.
        console.error("Place search request failed.");
        return json({ error: "Place search is temporarily unavailable. Use GPS or the map." }, 503);
      }
    }
  )
};

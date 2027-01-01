import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { verifyAiProof } from "../_shared/ai-proof.ts";
import { photoHasExpectedSignature } from "../_shared/photo-validation.ts";

// ==========================================
// 1. Configuration
// ==========================================

const BUCKET = "ripplemap-report-photos";
const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
// Allow multipart overhead and text fields, but bound the whole request.
const MAX_REQUEST_SIZE = 6 * 1024 * 1024;

const ALLOWED_CATEGORIES = [
  "Pothole",
  "Garbage",
  "Water leakage",
  "Broken streetlight",
  "Other"
];

const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp"
];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

// ==========================================
// 2. JSON response helper
// ==========================================

function response(
  message: string,
  status: number,
  extra = {}
) {
  return new Response(
    JSON.stringify({ message, ...extra }),
    {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    }
  );
}

// ==========================================
// 2a. Bound the request body before parsing
// ==========================================

async function readLimitedFormData(
  req: Request
): Promise<FormData | Response> {
  const contentType = req.headers.get("content-type") || "";

  if (!/^multipart\/form-data(?:\s*;|\s*$)/i.test(contentType)) {
    return response("Use multipart/form-data to submit a report.", 415);
  }

  const encoding = req.headers.get("content-encoding");
  if (encoding && encoding.trim().toLowerCase() !== "identity") {
    return response("Compressed request bodies are not supported.", 415);
  }

  // Keep the accepted size at 6 MiB. Allow a small bounded
  // discard-only window to finish reading near-limit rejected bodies.
  // This avoids returning early with unread upload data.
  const MAX_DISCARD_SIZE = 8 * 1024 * 1024;
  const tooLarge = () =>
    response("Report request must not exceed 6 MB.", 413);

  const contentLength = req.headers.get("content-length");
  let oversized = false;

  if (contentLength !== null) {
    const length = Number(contentLength);

    if (!/^\d+$/.test(contentLength) || !Number.isSafeInteger(length)) {
      return response("Invalid request content length.", 400);
    }

    if (length > MAX_DISCARD_SIZE) {
      return tooLarge();
    }

    oversized = length > MAX_REQUEST_SIZE;
  }

  if (!req.body) {
    return response("A report request body is required.", 400);
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      totalBytes += value.byteLength;

      // Never consume an unlimited stream. Do not wait on cancellation.
      if (totalBytes > MAX_DISCARD_SIZE) {
        void reader.cancel().catch(() => {});
        return tooLarge();
      }

      if (totalBytes > MAX_REQUEST_SIZE) {
        oversized = true;
      }

      if (oversized) {
        // Release earlier buffers and discard subsequent chunks.
        // No multipart parsing, CAPTCHA, database or storage operations.
        chunks.length = 0;
        continue;
      }

      chunks.push(value);
    }

    if (oversized) {
      console.warn("Rejected oversized report request.");
      return tooLarge();
    }

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;

    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return await new Response(bytes, {
      headers: { "Content-Type": contentType }
    }).formData();

  } catch {
    if (oversized) return tooLarge();
    return response("Invalid or incomplete multipart form data.", 400);

  } finally {
    reader.releaseLock();
  }
}

// ==========================================
// 2b. Check actual image file signatures
// ==========================================

// Shared binary signature check imported from _shared/photo-validation.ts.

// ==========================================
// 3. Validate coordinates
// ==========================================

function validCoordinate(
  value: FormDataEntryValue | null,
  min: number,
  max: number
): number | null {
  if (
    typeof value !== "string" ||
    value.trim() === ""
  ) {
    return null;
  }

  const number = Number(value);

  if (
    !Number.isFinite(number) ||
    number < min ||
    number > max
  ) {
    return null;
  }

  return number;
}

// ==========================================
// 4. Cloudflare Turnstile verification
// ==========================================

async function verifyCaptcha(
  token: string,
  remoteIp: string | null
): Promise<boolean> {
  const secret = Deno.env.get(
    "TURNSTILE_SECRET_KEY"
  );

  if (!secret || !token) {
    return false;
  }

  const body = new FormData();

  body.append("secret", secret);
  body.append("response", token);

  if (remoteIp) {
    body.append("remoteip", remoteIp);
  }

  try {
    const result = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body
      }
    );

    if (!result.ok) {
      return false;
    }

    const data = await result.json();

    return data.success === true;

  } catch (error) {
    console.error(
      "CAPTCHA verification failed:",
      error
    );

    return false;
  }
}

// ==========================================
// 5. Create privacy-preserving fingerprint
// ==========================================

async function createFingerprint(
  clientIp: string
): Promise<string> {
  const salt = Deno.env.get("RATE_LIMIT_SALT");

  if (!salt) {
    throw new Error(
      "RATE_LIMIT_SALT is not configured."
    );
  }

  const input = new TextEncoder().encode(
    `${salt}:${clientIp}`
  );

  const digest = await crypto.subtle.digest(
    "SHA-256",
    input
  );

  return Array.from(new Uint8Array(digest))
    .map((byte) =>
      byte.toString(16).padStart(2, "0")
    )
    .join("");
}
// ==========================================
// Validate the server-only recurrence RPC response
// ==========================================

type RecurrenceMatch = {
  id: string;
  category: string;
  status: string | null;
  createdAt: string;
  distanceMeters: number;
};

type RecurrenceResult = {
  isRecurring: boolean;
  matchCount: number;
  previousMatches: RecurrenceMatch[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validRecurrenceResult(
  value: unknown,
  category: string
): value is RecurrenceResult {
  if (
    !isRecord(value) ||
    typeof value.isRecurring !== "boolean" ||
    typeof value.matchCount !== "number" ||
    !Number.isSafeInteger(value.matchCount) ||
    value.matchCount < 0 ||
    !Array.isArray(value.previousMatches) ||
    value.matchCount !== value.previousMatches.length ||
    value.isRecurring !== (value.matchCount > 0)
  ) return false;

  const seen = new Set<string>();
  for (const match of value.previousMatches) {
    if (
      !isRecord(match) ||
      typeof match.id !== "string" || !match.id.trim() ||
      seen.has(match.id) ||
      typeof match.category !== "string" ||
      match.category.toLowerCase() !== category.toLowerCase() ||
      (match.status !== null && typeof match.status !== "string") ||
      typeof match.createdAt !== "string" ||
      typeof match.distanceMeters !== "number" ||
      !Number.isInteger(match.distanceMeters) ||
      match.distanceMeters < 0 || match.distanceMeters > 50
    ) return false;
    seen.add(match.id);
  }

  return true;
}

// ==========================================
// 6. Main Edge Function
// ==========================================

export default {
  fetch: withSupabase(
    { auth: ["publishable"] },

    async (req, ctx) => {

      // Handle CORS preflight requests.

      if (req.method === "OPTIONS") {
        return new Response("ok", {
          headers: corsHeaders
        });
      }

      if (req.method !== "POST") {
        return response(
          "Method not allowed.",
          405
        );
      }

      const admin = ctx.supabaseAdmin;

      let uploadedPath: string | null = null;

      try {

        // ==================================
        // 7. Read submitted form data
        // ==================================

        const parsedForm = await readLimitedFormData(req);

        if (parsedForm instanceof Response) {
          return parsedForm;
        }

        const form = parsedForm;

        const category = String(
          form.get("category") || ""
        ).trim();

        const userSelectedCategory = String(
          form.get("userSelectedCategory") ||
          category
        ).trim();

        const description = String(
          form.get("description") || ""
        ).trim();

        const latitude = validCoordinate(
          form.get("latitude"),
          -90,
          90
        );

        const longitude = validCoordinate(
          form.get("longitude"),
          -180,
          180
        );
        // Untrusted browser AI metadata is intentionally ignored.
        // Only a valid signed proof may populate the AI database columns.
        const aiProof = form.get("aiProof");

        const photo = form.get("photo");

        const captchaToken = String(
          form.get("cf-turnstile-response") || ""
        );

        // ==================================
        // 8. Validate report details
        // ==================================

        if (!ALLOWED_CATEGORIES.includes(category)) {
          return response(
            "Invalid report category.",
            400
          );
        }

        if (
          !ALLOWED_CATEGORIES.includes(
            userSelectedCategory
          )
        ) {
          return response(
            "Invalid selected category.",
            400
          );
        }

        if (
          !description ||
          description.length > 2000
        ) {
          return response(
            "Description must contain between 1 and 2000 characters.",
            400
          );
        }

        if (
          latitude === null ||
          longitude === null
        ) {
          return response(
            "Invalid report location.",
            400
          );
        }

        // ==================================
        // 9. Validate report photo
        // ==================================

        if (!(photo instanceof File)) {
          return response(
            "A report photo is required.",
            400
          );
        }

        if (!ALLOWED_TYPES.includes(photo.type)) {
          return response(
            "Only JPEG, PNG and WebP photos are allowed.",
            400
          );
        }

        if (
          photo.size <= 0 ||
          photo.size > MAX_PHOTO_SIZE
        ) {
          return response(
            "Photo must not exceed 5 MB.",
            400
          );
        }

        // Verify that the actual binary content matches the declared type.
        if (!(await photoHasExpectedSignature(photo))) {
          return response(
            "The photo content does not match a supported image format.",
            400
          );
        }

        // ==================================
        // 10. Verify CAPTCHA once
        // ==================================

        const captchaValid = await verifyCaptcha(
          captchaToken,
          null
        );

        if (!captchaValid) {
          return response(
            "Security verification failed. Please try again.",
            403
          );
        }

        // ==================================
        // 11. Obtain client IP
        // ==================================

        const clientIp = req.headers
          .get("cf-connecting-ip")
          ?.trim();

        if (!clientIp) {
          console.error(
            "Client IP header is missing."
          );

          return response(
            "Could not verify your connection. Please try again.",
            503
          );
        }

        // ==================================
        // 12. Generate fingerprint
        // ==================================

        let fingerprint: string;

        try {
          fingerprint = await createFingerprint(
            clientIp
          );

        } catch (error) {
          console.error(
            "Fingerprint creation failed:",
            error
          );

          return response(
            "Submission service is temporarily unavailable.",
            503
          );
        }

        // ==================================
        // 13. Check rate limit once
        // ==================================

        const {
          data: allowed,
          error: rateLimitError
        } = await admin.rpc(
          "check_report_rate_limit",
          {
            p_fingerprint: fingerprint,
            p_max_requests: 5,
            p_window_seconds: 600
          }
        );

        if (rateLimitError) {
          console.error(
            "Rate-limit check failed:",
            rateLimitError.message
          );

          return response(
            "Submission service is temporarily unavailable.",
            503
          );
        }

        if (allowed !== true) {
          return response(
            "Too many reports submitted. Please try again later.",
            429
          );
        }

        // Verify after CAPTCHA and the report rate limit. Invalid or expired
        // proof never prevents a valid citizen-selected report.
        const verifiedAi = await verifyAiProof(aiProof, description, photo);

        if (aiProof !== null && !verifiedAi) {
          console.warn("Unverified AI proof discarded.");
        }

        // ==================================
        // Server-side recurrence lookup — Phase 11.2
        // ==================================
        // PostGIS narrows candidates in PostgreSQL; the RPC keeps the exact
        // 50-metre Haversine check and the final category chosen by the citizen.
        // A scalar JSON result avoids paginated table-row responses.
        const {
          data: recurrenceResult,
          error: recurrenceError
        } = await admin.rpc("find_recurring_reports", {
          p_category: category,
          p_latitude: latitude,
          p_longitude: longitude,
          p_exclude_id: null
        });

        // Fail closed BEFORE uploading a photo or inserting a report.
        // Do not silently mark an issue non-recurring if the lookup fails.
        if (recurrenceError || !validRecurrenceResult(recurrenceResult, category)) {
          console.error("Recurrence lookup failed or returned an invalid result.");
          return response(
            "Could not check previous reports. Please try again.",
            503
          );
        }

        const {
          previousMatches,
          isRecurring,
          matchCount: recurrenceCount
        } = recurrenceResult;

        // ==================================
        // 14. Generate server-side report ID
        // ==================================

        const reportId =
          `RM-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`;

        const extension =
          photo.type === "image/png"
            ? "png"
            : photo.type === "image/webp"
              ? "webp"
              : "jpg";

        const photoPath =
          `${reportId}.${extension}`;

        const photoBytes = new Uint8Array(
          await photo.arrayBuffer()
        );

        // ==================================
        // 15. Upload photo to private storage
        // ==================================

        const { error: uploadError } =
          await admin.storage
            .from(BUCKET)
            .upload(photoPath, photoBytes, {
              contentType: photo.type,
              upsert: false
            });

        if (uploadError) {
          console.error(
            "Photo upload failed:",
            uploadError.message
          );

          return response(
            "Could not upload the report photo.",
            500
          );
        }

        uploadedPath = photoPath;

        // ==================================
        // 16. Insert report into database
        // ==================================

        const now = new Date().toISOString();

        const { error: insertError } =
          await admin
            .from("reports")
            .insert({
              id: reportId,
              category,
              user_selected_category:
                userSelectedCategory,
              description,
              latitude,
              longitude,
              photo_path: photoPath,
              status: "Reported",
              created_at: now,
              updated_at: now,

              ai_category: verifiedAi?.category ?? null,
              ai_confidence: verifiedAi?.confidence ?? null,
              ai_model: verifiedAi?.model ?? null,

              is_recurring: isRecurring,
              recurrence_count: recurrenceCount,
              previous_matches: previousMatches
            });

        // ==================================
        // 17. Handle database insertion errors
        // ==================================

        if (insertError) {
          console.error(
            "Report insert failed:",
            insertError.message
          );

          const { error: cleanupError } =
            await admin.storage
              .from(BUCKET)
              .remove([photoPath]);

          if (cleanupError) {
            console.error(
              "Photo cleanup failed:",
              cleanupError.message
            );
          }

          uploadedPath = null;

          return response(
            "Could not save the report.",
            500
          );
        }

        // Report and photo saved successfully.
        uploadedPath = null;

        // ==================================
        // 18. Return success response
        // ==================================

        return response(
          "Report submitted successfully.",
          201,
          { reportId }
        );

      } catch (error) {

        // ==================================
        // 19. Handle unexpected errors
        // ==================================

        console.error(
          "Submission error:",
          error
        );

        if (uploadedPath) {
          try {
            const { error: cleanupError } =
              await admin.storage
                .from(BUCKET)
                .remove([uploadedPath]);

            if (cleanupError) {
              console.error(
                "Photo cleanup failed:",
                cleanupError.message
              );
            }

          } catch (cleanupError) {
            console.error(
              "Unexpected cleanup error:",
              cleanupError
            );
          }
        }

        return response(
          "An unexpected error occurred.",
          500
        );
      }
    }
  )
};

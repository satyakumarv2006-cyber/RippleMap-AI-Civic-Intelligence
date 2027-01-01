// RippleMap AI — server-only classification proof.
// HMAC authenticity is not proof that the model's prediction is correct.
// A v1 proof can be reused for the same description until expiry.
// A v2 proof also binds the exact analyzed photo bytes and MIME type;
// it does not authenticate the citizen or replace report CAPTCHA/rate limits.

const encoder = new TextEncoder();
const maxAgeSeconds = 30 * 60;
const maxProofLength = 2048;
function namespace(version: 1 | 2): string {
  return `ripplemap-ai-proof:v${version}:`;
}
const categories = [
  "Pothole", "Garbage", "Water leakage", "Broken streetlight", "Other"
];

export type VerifiedAiMetadata = {
  category: string;
  confidence: number;
  model: string;
};

type Claims = VerifiedAiMetadata & {
  v: 1 | 2;
  descriptionHash: string;
  photoHash?: string;
  photoType?: string;
  issuedAt: number;
  expiresAt: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validMetadata(value: unknown): value is VerifiedAiMetadata {
  return (
    isRecord(value) &&
    typeof value.category === "string" &&
    categories.includes(value.category) &&
    typeof value.confidence === "number" &&
    Number.isFinite(value.confidence) &&
    value.confidence >= 0 && value.confidence <= 1 &&
    typeof value.model === "string" &&
    value.model.trim().length > 0 && value.model.length <= 200
  );
}

function secretHex(): string | null {
  const value = Deno.env.get("AI_CLASSIFICATION_SIGNING_KEY");
  return typeof value === "string" && /^[0-9a-f]{64}$/i.test(value)
    ? value
    : null;
}

export function hasAiSigningKey(): boolean {
  return secretHex() !== null;
}

async function signingKey(): Promise<CryptoKey | null> {
  const hex = secretHex();
  if (!hex) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return await crypto.subtle.importKey(
    "raw", bytes, { name: "HMAC", hash: "SHA-256" },
    false, ["sign", "verify"]
  );
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function decodeBase64Url(value: string): Uint8Array | null {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
    const padding = "=".repeat((4 - normalized.length % 4) % 4);
    const decoded = Uint8Array.from(atob(normalized + padding), c => c.charCodeAt(0));
    // Reject non-canonical encodings.
    return encodeBase64Url(decoded) === value ? decoded : null;
  } catch {
    return null;
  }
}

async function descriptionHash(description: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256", encoder.encode(description.trim())
  );
  return encodeBase64Url(new Uint8Array(digest));
}

async function photoHash(photo: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await photo.arrayBuffer());
  return encodeBase64Url(new Uint8Array(digest));
}

export async function createAiProof(
  description: string,
  metadata: VerifiedAiMetadata,
  photo?: Blob
): Promise<string> {
  if (!validMetadata(metadata)) throw new Error("Invalid AI metadata.");
  const key = await signingKey();
  if (!key) throw new Error("AI signing key is not configured.");

  const issuedAt = Math.floor(Date.now() / 1000);
  const version = photo ? 2 : 1;
  const claims: Claims = {
    v: version,
    descriptionHash: await descriptionHash(description),
    ...(photo ? { photoHash: await photoHash(photo), photoType: photo.type } : {}),
    category: metadata.category,
    confidence: metadata.confidence,
    model: metadata.model,
    issuedAt,
    expiresAt: issuedAt + maxAgeSeconds
  };
  const encoded = encodeBase64Url(encoder.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign(
    "HMAC", key, encoder.encode(namespace(version) + encoded)
  );
  return `v${version}.${encoded}.${encodeBase64Url(new Uint8Array(signature))}`;
}

// Every failure returns null, allowing the independently validated
// citizen-selected category to be submitted without AI metadata.
export async function verifyAiProof(
  value: unknown,
  description: string,
  photo?: Blob
): Promise<VerifiedAiMetadata | null> {
  if (typeof value !== "string" || value.length > maxProofLength) return null;

  try {
    const parts = value.split(".");
    if (parts.length !== 3 || !["v1", "v2"].includes(parts[0])) return null;
    const version = parts[0] === "v2" ? 2 : 1;

    const encoded = parts[1];
    const signature = decodeBase64Url(parts[2]);
    const payload = decodeBase64Url(encoded);
    if (!signature || signature.byteLength !== 32 || !payload) return null;

    const key = await signingKey();
    if (!key) return null;

    // Verify the original encoded bytes before trusting or parsing claims.
    // Copy the decoded signature into an ordinary ArrayBuffer-backed view.
    const valid = await crypto.subtle.verify(
      "HMAC", key, new Uint8Array(signature), encoder.encode(namespace(version) + encoded)
    );
    if (!valid) return null;

    const raw: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(payload)
    );
    if (!isRecord(raw) || !validMetadata(raw)) return null;

    const claims = raw as Claims;
    const now = Math.floor(Date.now() / 1000);
    if (
      claims.v !== version ||
      !Number.isSafeInteger(claims.issuedAt) ||
      !Number.isSafeInteger(claims.expiresAt) ||
      claims.expiresAt - claims.issuedAt !== maxAgeSeconds ||
      claims.issuedAt > now + 30 ||
      claims.expiresAt <= now ||
      claims.descriptionHash !== await descriptionHash(description)
    ) return null;

    // Never interpret a text-only proof as evidence about an image.
    // Image-aware proofs require the same MIME type and bytes at submission.
    if (version === 2) {
      if (
        !photo ||
        claims.photoType !== photo.type ||
        typeof claims.photoHash !== "string" ||
        claims.photoHash !== await photoHash(photo)
      ) return null;
    } else if (claims.photoHash !== undefined || claims.photoType !== undefined) {
      return null;
    }

    return {
      category: claims.category,
      confidence: claims.confidence,
      model: claims.model
    };
  } catch {
    return null;
  }
}

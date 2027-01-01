/* RippleMap AI — Gemini complaint classification.
   The Gemini API key and AI signing key stay server-side. */

(() => {
  const ALLOWED_CATEGORIES = [
    "Pothole", "Garbage", "Water leakage", "Broken streetlight", "Other"
  ];

  window.rippleMapClassifyComplaint = async function (description, options = {}) {
    const client = window.rippleMapGetSupabaseClient?.();

    if (!client) {
      return {
        configured: false,
        category: null,
        confidence: null,
        model: null,
        aiProof: null,
        analysisMode: null
      };
    }

    const complaint = typeof description === "string"
      ? description.trim()
      : "";

    if (complaint.length < 8 || complaint.length > 2000) {
      throw new Error("Description must contain 8–2000 characters.");
    }

    const photo = options.photo ?? null;
    const analysisMode = photo ? "text-and-image" : "text";
    let body = { description: complaint };

    if (photo) {
      if (options.photoConsent !== true) {
        throw new Error("Photo analysis requires your consent.");
      }
      if (
        !(photo instanceof Blob) ||
        !["image/jpeg", "image/png", "image/webp"].includes(photo.type) ||
        photo.size <= 0 || photo.size > 1024 * 1024
      ) {
        throw new Error("Use a valid JPEG, PNG or WebP photo no larger than 1 MiB.");
      }
      body = new FormData();
      body.append("description", complaint);
      const extension = photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg";
      body.append("photo", photo, `report.${extension}`);
      body.append("photoConsent", "true");
    }

    const { data, error } = await client.functions.invoke(
      "classify-complaint",
      { body }
    );

    if (error) {
      let detail = error.message || "AI classification is unavailable.";
      if (typeof error.context?.json === "function") {
        try {
          const failure = await error.context.json();
          if (typeof failure?.error === "string") detail = failure.error;
        } catch {}
      }
      throw new Error(detail);
    }

    if (
      !data ||
      !ALLOWED_CATEGORIES.includes(data.category) ||
      !Array.isArray(data.allowedCategories) ||
      !data.allowedCategories.includes(data.category)
    ) {
      throw new Error("The AI classifier returned an invalid category.");
    }

    if (data.analysisMode !== analysisMode) {
      throw new Error("The AI classifier returned an unexpected analysis mode.");
    }

    const confidence =
      typeof data.confidence === "number" &&
      Number.isFinite(data.confidence) &&
      data.confidence >= 0 &&
      data.confidence <= 1
        ? data.confidence
        : null;

    const model =
      typeof data.model === "string" &&
      data.model.trim().length > 0 &&
      data.model.trim().length <= 200
        ? data.model.trim()
        : null;

    // The browser transports the proof, not the signing secret.
    // The submission Edge Function independently verifies authenticity.
    const aiProof =
      typeof data.aiProof === "string" &&
      data.aiProof.length <= 2048 &&
      /^v[12]\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(data.aiProof) &&
      data.aiProof.startsWith(photo ? "v2." : "v1.")
        ? data.aiProof
        : null;

    return {
      configured: true,
      category: data.category,
      confidence,
      model,
      aiProof,
      analysisMode
    };
  };
})();

document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("reportForm");

  if (!form) return;

  const message = document.getElementById("formMessage");
  const submitButton = form.querySelector('[type="submit"]');

  // ==========================================
  // Optional AI suggestion — the citizen decides
  // ==========================================
  const categoryInput = document.getElementById("issueCategory");
  const descriptionInput = document.getElementById("issueDescription");
  const aiMessage = document.getElementById("aiClassificationMessage");
  const photoAiMessage = document.getElementById("aiPhotoClassificationMessage");
  const photoAiSection = document.getElementById("photoAiSection");
  const descriptionAiResult = document.getElementById("descriptionAiResult");
  const photoAiResult = document.getElementById("photoAiResult");
  const suggestButton = document.getElementById("classifyComplaintButton");
  const imageSuggestButton = document.getElementById("classifyWithPhotoButton");
  const photoConsent = document.getElementById("aiPhotoConsent");
  const photoInput = document.getElementById("issuePhoto");
  const suggestionPanel = document.getElementById("aiSuggestionPanel");
  const suggestionDetails = document.getElementById("aiSuggestionDetails");
  const applyButton = document.getElementById("applyAiSuggestion");
  const keepButton = document.getElementById("keepManualCategory");

  const allowedCategories = [
    "Pothole", "Garbage", "Water leakage", "Broken streetlight", "Other"
  ];
  const REVIEW_THRESHOLD = 0.80;
  const MAX_AI_PHOTO_BYTES = 1024 * 1024;
  const IMAGE_MODE = "text-and-image";
  const TEXT_MODE = "text";
  const defaultAiMessage =
    "AI suggestions are optional. You can submit using your own category.";
  const defaultPhotoAiMessage =
    "Photo analysis is optional. Give consent to enable it.";

  if (!categoryInput || !descriptionInput || !message) return;

  let suggestion = null;
  let aiPending = false;
  let pendingMode = null;
  let requestVersion = 0;
  let submitting = false;

  // Camera.js owns the selected File/Blob, including camera captures.
  // Keep its object identity as well as the exact immutable compressed Blob.
  function getSelectedPhoto() {
    if (typeof window.rippleMapGetSelectedPhoto === "function") {
      return window.rippleMapGetSelectedPhoto() || null;
    }
    return photoInput?.files?.[0] || null;
  }

  let lastSelectedPhoto = getSelectedPhoto();

  function isSuggestionCurrent() {
    if (!suggestion || suggestion.description !== descriptionInput.value.trim()) return false;
    return suggestion.analysisMode !== IMAGE_MODE ||
      (photoConsent?.checked === true &&
        suggestion.sourcePhoto === getSelectedPhoto() &&
        suggestion.compressedPhoto instanceof Blob);
  }

  function renderSuggestionDetails() {
    if (!suggestionDetails) return;
    if (!isSuggestionCurrent()) {
      suggestionDetails.textContent = "";
      return;
    }
    const scoreText = suggestion.confidence === null
      ? "Model score unavailable."
      : `Model-estimated confidence: ${Math.round(suggestion.confidence * 100)}%.`;
    const reviewText = suggestion.confidence === null || suggestion.confidence < REVIEW_THRESHOLD
      ? "Review carefully before choosing a category."
      : "Check whether this category matches the complaint.";
    const modeText = suggestion.analysisMode === IMAGE_MODE
      ? "Description + photo analysis."
      : "Description-only analysis.";
    const mismatchText = categoryInput.value && categoryInput.value !== suggestion.category
      ? ` Your selected category (${categoryInput.value}) differs from the AI suggestion.`
      : "";
    suggestionDetails.textContent =
      `${suggestion.category}. ${modeText} ${scoreText} ${reviewText}${mismatchText}`;
  }

  function setAiMessage(text, mode = suggestion?.analysisMode ?? pendingMode ?? TEXT_MODE) {
    const target = mode === IMAGE_MODE ? photoAiMessage : aiMessage;
    if (target) target.textContent = text;
  }

  function resetAiMessages() {
    setAiMessage(defaultAiMessage, TEXT_MODE);
    setAiMessage(defaultPhotoAiMessage, IMAGE_MODE);
  }

  function updateAiControls() {
    const available = isSuggestionCurrent();
    const photo = getSelectedPhoto();

    if (photoAiSection) photoAiSection.hidden = !photo;
    if (suggestionPanel) {
      // One active suggestion and one set of controls: display the same
      // panel beside the mode that produced it, never duplicate DOM IDs.
      const resultHost = available && suggestion.analysisMode === IMAGE_MODE
        ? photoAiResult
        : descriptionAiResult;
      if (resultHost && suggestionPanel.parentElement !== resultHost) {
        resultHost.appendChild(suggestionPanel);
      }
      suggestionPanel.hidden = !available;
    }
    if (photoConsent) photoConsent.disabled = submitting || !photo;
    if (suggestButton) {
      suggestButton.disabled = submitting || aiPending ||
        (available && suggestion.analysisMode === TEXT_MODE);
      suggestButton.textContent = aiPending && pendingMode === TEXT_MODE
        ? "Analyzing description..."
        : "Suggest from Description";
    }
    if (imageSuggestButton) {
      imageSuggestButton.disabled = submitting || aiPending || !photo ||
        photoConsent?.checked !== true ||
        (available && suggestion.analysisMode === IMAGE_MODE);
      imageSuggestButton.textContent = aiPending && pendingMode === IMAGE_MODE
        ? "Analyzing description + photo..."
        : "Analyze Description + Photo";
    }
    renderSuggestionDetails();
    if (applyButton) {
      applyButton.disabled =
        submitting || aiPending || !available || suggestion?.accepted === true;
    }
    if (keepButton) {
      keepButton.disabled = submitting || aiPending || !available;
    }
  }

  function clearSuggestion(restoreManualChoice = true) {
    requestVersion++;

    // If AI supplied the current selection, restore the prior manual
    // selection when the description changes. Never retain a stale suggestion.
    if (
      restoreManualChoice &&
      suggestion?.accepted &&
      categoryInput.value === suggestion.category
    ) {
      categoryInput.value = suggestion.beforeApply ?? "";
    }

    suggestion = null;
    if (suggestionDetails) suggestionDetails.textContent = "";
    updateAiControls();
  }

  // The camera script may update the preview after asynchronous capture.
  // Observe its existing UI and check the actual selected object on every
  // request, response, apply and submission as well.
  function syncPhotoSelection() {
    const current = getSelectedPhoto();
    if (current === lastSelectedPhoto) {
      updateAiControls();
      return;
    }
    lastSelectedPhoto = current;

    // A new photo always requires separate consent.
    if (photoConsent) photoConsent.checked = false;
    if (suggestion?.analysisMode === IMAGE_MODE || pendingMode === IMAGE_MODE) {
      clearSuggestion();
      setAiMessage(
        "Photo changed. Request a new AI suggestion or choose a category manually.",
        IMAGE_MODE
      );
    } else {
      setAiMessage(defaultPhotoAiMessage, IMAGE_MODE);
    }
    updateAiControls();
  }

  photoInput?.addEventListener("change", syncPhotoSelection);
  photoInput?.addEventListener("input", syncPhotoSelection);
  const preview = document.getElementById("photoPreview");
  const previewContainer = document.getElementById("photoPreviewContainer");
  if (typeof MutationObserver === "function") {
    const observer = new MutationObserver(syncPhotoSelection);
    if (preview) observer.observe(preview, { attributes: true, attributeFilter: ["src"] });
    if (previewContainer) observer.observe(previewContainer, {
      attributes: true, attributeFilter: ["hidden", "style", "class"]
    });
  }
  for (const id of ["capturePhotoButton", "removePhoto", "choosePhotoButton"]) {
    document.getElementById(id)?.addEventListener("click", () => {
      // Wait for the camera's own synchronous click handler to complete.
      setTimeout(syncPhotoSelection, 0);
    });
  }

  photoConsent?.addEventListener("change", () => {
    syncPhotoSelection();
    if (!photoConsent.checked &&
        (suggestion?.analysisMode === IMAGE_MODE || pendingMode === IMAGE_MODE)) {
      clearSuggestion();
      setAiMessage("Photo analysis consent withdrawn. Choose a category manually or request text-only analysis.", IMAGE_MODE);
    } else if (photoConsent.checked) {
      setAiMessage("Photo analysis is ready. Select Analyze Description + Photo to send it to Gemini.", IMAGE_MODE);
    } else {
      setAiMessage(defaultPhotoAiMessage, IMAGE_MODE);
    }
    updateAiControls();
  });

  descriptionInput.addEventListener("input", () => {
    const previousMode = suggestion?.analysisMode ?? pendingMode;
    clearSuggestion();
    resetAiMessages();

    if (previousMode) {
      const changedMessage =
        "Description changed. Request a new AI suggestion or choose a category manually.";
      setAiMessage(changedMessage, TEXT_MODE);
      if (previousMode === IMAGE_MODE) setAiMessage(changedMessage, IMAGE_MODE);
    }
  });

  categoryInput.addEventListener("change", () => {
    // A manual selection after accepting AI overrides that decision.
    if (suggestion) {
      suggestion.accepted = false;
      suggestion.beforeApply = null;
      setAiMessage(
        categoryInput.value
          ? "Your selected category will be used. You can still apply the AI suggestion."
          : "Choose a category or apply the AI suggestion."
      );
      updateAiControls();
    }
  });

  form.addEventListener("reset", () => {
    clearSuggestion(false);
    if (photoConsent) photoConsent.checked = false;
    resetAiMessages();
    // Reset event fires before native input values finish resetting.
    setTimeout(syncPhotoSelection, 0);
  });

  async function requestSuggestion(analysisMode) {
    syncPhotoSelection();
    if (submitting || aiPending ||
        (isSuggestionCurrent() && suggestion.analysisMode === analysisMode)) return;

    const sourcePhoto = analysisMode === IMAGE_MODE ? getSelectedPhoto() : null;
    if (analysisMode === IMAGE_MODE && (!sourcePhoto || photoConsent?.checked !== true)) {
      setAiMessage("Choose a photo and give consent before image analysis.", IMAGE_MODE);
      return;
    }
    const description = descriptionInput.value.trim();

    if (description.length < 8 || description.length > 2000) {
      setAiMessage(
        "Enter 8–2000 characters to request an AI suggestion, or choose a category manually.",
        analysisMode
      );
      return;
    }

    if (typeof window.rippleMapClassifyComplaint !== "function") {
      setAiMessage("AI is unavailable. Please choose a category manually.", analysisMode);
      return;
    }

    // Switching from one analysis mode to another invalidates the earlier
    // suggestion, restoring the citizen's manual selection if necessary.
    clearSuggestion();
    resetAiMessages();
    const version = ++requestVersion;
    aiPending = true;
    pendingMode = analysisMode;
    setAiMessage(analysisMode === IMAGE_MODE
      ? "Preparing the selected photo for Gemini..."
      : "AI is analyzing your description...");
    updateAiControls();

    const requestIsCurrent = () =>
      version === requestVersion &&
      description === descriptionInput.value.trim() &&
      !submitting &&
      (analysisMode !== IMAGE_MODE ||
        (photoConsent?.checked === true && sourcePhoto === getSelectedPhoto()));

    try {
      let compressedPhoto = null;
      if (analysisMode === IMAGE_MODE) {
        compressedPhoto = await compressPhoto(sourcePhoto);
        if (!requestIsCurrent()) return;
        if (compressedPhoto.size <= 0 || compressedPhoto.size > MAX_AI_PHOTO_BYTES) {
          throw new Error("The compressed photo is larger than the AI photo limit. Use text-only analysis or another photo.");
        }
        setAiMessage("Gemini is analyzing your description and photo...");
      }

      const result = await window.rippleMapClassifyComplaint(
        description,
        analysisMode === IMAGE_MODE ? { photo: compressedPhoto, photoConsent: true } : undefined
      );

      // Ignore late responses if the photo, consent, description or form changed.
      if (!requestIsCurrent()) return;

      if (
        result?.configured !== true ||
        result.analysisMode !== analysisMode ||
        !allowedCategories.includes(result.category)
      ) {
        setAiMessage("No valid AI suggestion. Please choose a category manually.");
        return;
      }

      const confidence =
        typeof result.confidence === "number" &&
        Number.isFinite(result.confidence) &&
        result.confidence >= 0 &&
        result.confidence <= 1
          ? result.confidence
          : null;

      const model =
        typeof result.model === "string" &&
        result.model.trim().length > 0 &&
        result.model.trim().length <= 200
          ? result.model.trim()
          : null;

      const aiProof =
        typeof result.aiProof === "string" &&
        result.aiProof.length <= 2048 &&
        /^v[12]\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(result.aiProof) &&
        result.aiProof.startsWith(analysisMode === IMAGE_MODE ? "v2." : "v1.")
          ? result.aiProof
          : null;

      suggestion = {
        description,
        analysisMode,
        sourcePhoto,
        compressedPhoto,
        aiProof,
        category: result.category,
        confidence,
        model,
        accepted: false,
        beforeApply: null
      };

      renderSuggestionDetails();

      setAiMessage(
        aiProof
          ? "Choose whether to use the AI suggestion or keep your own category."
          : "This suggestion has no verification proof. You can still choose a category manually."
      );
    } catch (error) {
      if (!requestIsCurrent()) return;

      // The backend returns bounded, user-facing errors; do not log image/proof data.
      setAiMessage(`${error?.message || "AI classification is unavailable."} You can still submit using your own category.`);
    } finally {
      aiPending = false;
      pendingMode = null;
      syncPhotoSelection();
    }
  }

  suggestButton?.addEventListener("click", () => requestSuggestion(TEXT_MODE));
  imageSuggestButton?.addEventListener("click", () => requestSuggestion(IMAGE_MODE));

  applyButton?.addEventListener("click", () => {
    syncPhotoSelection();
    if (
      submitting || aiPending || !isSuggestionCurrent() ||
      suggestion.accepted
    ) return;

    suggestion.beforeApply = categoryInput.value.trim();
    suggestion.accepted = true;
    categoryInput.value = suggestion.category;
    setAiMessage("AI suggestion accepted. You can still change the category before submitting.");
    updateAiControls();
  });

  keepButton?.addEventListener("click", () => {
    syncPhotoSelection();
    if (
      submitting || aiPending || !isSuggestionCurrent()
    ) return;

    if (suggestion.accepted && categoryInput.value === suggestion.category) {
      categoryInput.value = suggestion.beforeApply ?? "";
    }

    suggestion.accepted = false;
    suggestion.beforeApply = null;
    setAiMessage(
      categoryInput.value
        ? "Your selected category will be used."
        : "Please choose a category manually."
    );
    updateAiControls();
  });

  resetAiMessages();
  updateAiControls();

  // ==========================================
  // 1. Compress photo into a JPEG Blob
  // ==========================================

  function compressPhoto(file) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      const objectUrl = URL.createObjectURL(file);

      image.onload = () => {
        URL.revokeObjectURL(objectUrl);

        try {
          const maxWidth = 800;
          const maxHeight = 600;

          const scale = Math.min(
            maxWidth / image.width,
            maxHeight / image.height,
            1
          );

          const canvas = document.createElement("canvas");

          canvas.width = Math.max(
            1,
            Math.round(image.width * scale)
          );

          canvas.height = Math.max(
            1,
            Math.round(image.height * scale)
          );

          const context = canvas.getContext("2d");

          if (!context) {
            reject(
              new Error("Could not process the selected photo.")
            );
            return;
          }

          context.drawImage(
            image,
            0,
            0,
            canvas.width,
            canvas.height
          );

          canvas.toBlob(
            (blob) => {
              if (!blob || blob.type !== "image/jpeg" || blob.size <= 0) {
                reject(
                  new Error("Could not compress the selected photo.")
                );
                return;
              }

              resolve(blob);
            },
            "image/jpeg",
            0.65
          );
        } catch (error) {
          reject(error);
        }
      };

      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);

        reject(
          new Error("The selected photo could not be processed.")
        );
      };

      image.src = objectUrl;
    });
  }

  // ==========================================
  // 2. Validate location coordinates
  // ==========================================

  function validateCoordinates(latitude, longitude) {
    if (
      latitude === "" ||
      longitude === "" ||
      latitude === null ||
      longitude === null
    ) {
      return "Please select the issue location on the map or use GPS.";
    }

    const lat = Number(latitude);
    const lng = Number(longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return "Invalid location. Please select the location again.";
    }

    if (
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return "Location coordinates are outside the valid range.";
    }

    return null;
  }

  // ==========================================
  // 3. Handle report form submission
  // ==========================================

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (submitting || submitButton?.disabled) return;

    syncPhotoSelection();
    if (suggestion && !isSuggestionCurrent()) {
      clearSuggestion();
      setAiMessage("The previous AI suggestion is no longer valid. Please review the selected category.");
      message.textContent = "Please review your category and submit again.";
      return;
    }

    const categoryInput =
      document.getElementById("issueCategory");

    const descriptionInput =
      document.getElementById("issueDescription");

    const latitudeInput =
      document.getElementById("latitude");

    const longitudeInput =
      document.getElementById("longitude");

    const category = categoryInput.value.trim();
    const description = descriptionInput.value.trim();

    // Capture only a suggestion for the exact current description.
    // The final submitted category is always the citizen's selection.
    const aiClassification = isSuggestionCurrent() ? { ...suggestion } : null;

    const userSelectedCategory =
      aiClassification?.accepted &&
      category === aiClassification.category
        ? aiClassification.beforeApply || category
        : category;

    const photo = getSelectedPhoto();

    const latitude = latitudeInput?.value ?? "";
    const longitude = longitudeInput?.value ?? "";

    // ==========================================
    // 4. Validate form inputs
    // ==========================================

    if (!allowedCategories.includes(category)) {
      message.textContent =
        "Please select an issue category.";
      return;
    }

    if (!description) {
      message.textContent =
        "Please enter an issue description.";
      return;
    }

    if (description.length > 2000) {
      message.textContent = "Description must not exceed 2000 characters.";
      return;
    }

    if (!photo) {
      message.textContent =
        "Please select an issue photo.";
      return;
    }

    const coordinateError =
      validateCoordinates(latitude, longitude);

    if (coordinateError) {
      message.textContent = coordinateError;
      return;
    }

    if (
      typeof photo.type !== "string" ||
      !photo.type.startsWith("image/")
    ) {
      message.textContent =
        "Please select a valid image file.";
      return;
    }

    // ==========================================
    // 5. Check Supabase connection
    // ==========================================

    const supabase =
      window.rippleMapGetSupabaseClient?.();

    if (!supabase) {
      message.textContent =
        "Supabase is not configured. Please check the configuration.";
      return;
    }

    // ==========================================
    // 6. Check Cloudflare Turnstile token
    // ==========================================

    const captchaToken = form.querySelector(
      '[name="cf-turnstile-response"]'
    )?.value;

    if (!captchaToken) {
      message.textContent =
        "Please complete the security verification.";
      return;
    }

    // Submit immediately using the confirmed selection; an in-flight AI
    // request must not replace it or prevent manual reporting.
    submitting = true;
    requestVersion++;
    if (aiPending) {
      setAiMessage("Submitting using your selected category.");
    }
    updateAiControls();

    const categoryWasDisabled = categoryInput.disabled;
    const descriptionWasDisabled = descriptionInput.disabled;
    categoryInput.disabled = true;
    descriptionInput.disabled = true;

    // Prevent replacing/removing the selected photo while a report is being prepared.
    const lockedPhotoControls = [
      photoInput, photoConsent,
      ...["openCameraButton", "choosePhotoButton", "capturePhotoButton", "removePhoto"]
        .map(id => document.getElementById(id))
    ].filter(Boolean).map(element => ({
      element, disabled: element.disabled
    }));
    for (const control of lockedPhotoControls) control.element.disabled = true;

    if (submitButton) {
      submitButton.disabled = true;
    }

    let submissionSuccessful = false;

    message.textContent =
      "Preparing your report...";

    try {
      // ==========================================
      // 8. Compress selected photo
      // ==========================================

      message.textContent =
        "Compressing your photo...";

      const photoData = aiClassification?.analysisMode === IMAGE_MODE
        ? aiClassification.compressedPhoto
        : await compressPhoto(photo);

      // For v2, never recompress the analyzed Blob: even a small byte change
      // invalidates its signed proof. Abort if the camera changed the photo.
      if (getSelectedPhoto() !== photo) {
        syncPhotoSelection();
        throw new Error("The selected photo changed. Please review your report and try again.");
      }
      if (aiClassification?.analysisMode === IMAGE_MODE &&
          (photoConsent?.checked !== true || aiClassification.sourcePhoto !== photo)) {
        clearSuggestion();
        throw new Error("Photo analysis is no longer valid. Please review your category.");
      }

      if (photoData.size > 5 * 1024 * 1024) {
        throw new Error(
          "The compressed photo exceeds the 5 MB limit."
        );
      }

      // Read the latest CAPTCHA token before submission.

      const latestCaptchaToken = form.querySelector(
        '[name="cf-turnstile-response"]'
      )?.value;

      if (!latestCaptchaToken) {
        throw new Error(
          "Security verification expired. Please verify again."
        );
      }

      // ==========================================
      // 9. Create FormData
      // ==========================================

      const formData = new FormData();

      formData.append("category", category);

      formData.append(
        "userSelectedCategory",
        userSelectedCategory
      );

      formData.append(
        "description",
        description
      );

      formData.append(
        "latitude",
        String(latitude)
      );

      formData.append(
        "longitude",
        String(longitude)
      );

      formData.append(
        "photo",
        photoData,
        "report.jpg"
      );

      formData.append(
        "cf-turnstile-response",
        latestCaptchaToken
      );

      // Send the server-issued proof only, never browser-supplied AI fields.
      // The final category remains under the citizen's control.
      if (aiClassification?.aiProof) {
        formData.append("aiProof", aiClassification.aiProof);
      }

      // ==========================================
      // 10. Invoke Supabase Edge Function
      // ==========================================

      message.textContent =
        "Securely submitting your report...";

      const { data, error } =
        await supabase.functions.invoke(
          "submit-report",
          {
            body: formData
          }
        );

      // ==========================================
      // 11. Handle Edge Function errors
      // ==========================================

      if (error) {
        let errorMessage =
          error.message ||
          "Could not submit the report.";

        if (
          error.context &&
          typeof error.context.json === "function"
        ) {
          try {
            const errorDetails =
              await error.context.json();

            if (errorDetails?.message) {
              errorMessage = errorDetails.message;
            }
          } catch {
            // Use the original error message.
          }
        }

        throw new Error(errorMessage);
      }

      // The server has accepted the report.

      submissionSuccessful = true;

      console.log(
        "Report submitted successfully:",
        data
      );

      // ==========================================
      // 12. Reset report form
      // ==========================================

      try {
        form.reset();

        if (window.turnstile) {
          window.turnstile.reset();
        }

        const previewContainer =
          document.getElementById(
            "photoPreviewContainer"
          );

        const preview =
          document.getElementById("photoPreview");

        const photoFileName =
          document.getElementById("photoFileName");

        const photoMessage =
          document.getElementById("photoMessage");

        if (preview) {
          if (preview.src.startsWith("blob:")) {
            URL.revokeObjectURL(preview.src);
          }

          preview.removeAttribute("src");
        }

        if (previewContainer) {
          previewContainer.hidden = true;
        }

        if (photoFileName) {
          photoFileName.textContent = "";
        }

        if (photoMessage) {
          photoMessage.textContent = "";
        }

        if (latitudeInput) {
          latitudeInput.value = "";
        }

        if (longitudeInput) {
          longitudeInput.value = "";
        }

        if (aiMessage) aiMessage.textContent = "";
        if (photoAiMessage) photoAiMessage.textContent = "";

        const locationStatus =
          document.getElementById(
            "reportLocationStatus"
          );

        if (locationStatus) {
          locationStatus.textContent =
            "No location selected yet.";
        }

        window.rippleMapSelectedLocation = null;

        // Remove previous map selection.

        if (window.rippleMapInstance) {
          window.rippleMapInstance.closePopup();

          if (
            typeof window.rippleMapClearSelectedLocation ===
            "function"
          ) {
            window.rippleMapClearSelectedLocation();
          }
        }
      } catch (cleanupError) {
        console.warn(
          "Report saved, but form cleanup failed:",
          cleanupError
        );
      }

      // ==========================================
      // 13. Success message and redirection
      // ==========================================

      message.textContent =
        "Report submitted successfully! Redirecting to the dashboard...";

      window.setTimeout(() => {
        window.location.href = "index.html";
      }, 1200);

    } catch (error) {
      // ==========================================
      // 14. Handle submission failure
      // ==========================================

      console.error(
        "Report submission failed:",
        error
      );

      message.textContent =
        error.message ||
        "Could not submit the report. Please try again.";

      // Obtain a fresh CAPTCHA token for retry.

      if (window.turnstile) {
        try {
          window.turnstile.reset();
        } catch (captchaError) {
          console.warn(
            "CAPTCHA reset failed:",
            captchaError
          );
        }
      }

    } finally {
      // Re-enable editing only if submission failed.
      if (!submissionSuccessful) {
        submitting = false;
        categoryInput.disabled = categoryWasDisabled;
        descriptionInput.disabled = descriptionWasDisabled;
        if (submitButton) submitButton.disabled = false;
        for (const control of lockedPhotoControls) control.element.disabled = control.disabled;

        if (!suggestion) {
          if (aiMessage?.textContent === "Submitting using your selected category.") {
            setAiMessage(defaultAiMessage, TEXT_MODE);
          }
          if (photoAiMessage?.textContent === "Submitting using your selected category.") {
            setAiMessage(defaultPhotoAiMessage, IMAGE_MODE);
          }
        }
        updateAiControls();
      }
    }
  });
});

document.addEventListener("DOMContentLoaded", () => {
  const photoInput = document.getElementById("issuePhoto");
  const previewContainer = document.getElementById("photoPreviewContainer");
  const preview = document.getElementById("photoPreview");
  const fileName = document.getElementById("photoFileName");
  const photoMessage = document.getElementById("photoMessage");
  const removeButton = document.getElementById("removePhoto");
  const openCameraButton = document.getElementById("openCameraButton");
  const choosePhotoButton = document.getElementById("choosePhotoButton");
  const cameraPanel = document.getElementById("cameraPanel");
  const cameraVideo = document.getElementById("cameraVideo");
  const captureButton = document.getElementById("capturePhotoButton");
  const closeCameraButton = document.getElementById("closeCameraButton");

  if (!photoInput || !previewContainer || !preview || !fileName || !photoMessage || !removeButton) return;

  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  let currentPreviewUrl = null;
  let cameraStream = null;

  function stopCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      cameraStream = null;
    }
    if (cameraVideo) cameraVideo.srcObject = null;
    if (cameraPanel) cameraPanel.hidden = true;
  }

  function clearPreview() {
    if (currentPreviewUrl) {
      URL.revokeObjectURL(currentPreviewUrl);
      currentPreviewUrl = null;
    }
    preview.removeAttribute("src");
    previewContainer.hidden = true;
    fileName.textContent = "";
  }

  function showFile(file) {
    clearPreview();
    if (!file) {
      photoMessage.textContent = "No photo selected.";
      return;
    }
    if (!file.type.startsWith("image/")) {
      photoInput.value = "";
      photoMessage.textContent = "Please select a valid image file.";
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      photoInput.value = "";
      photoMessage.textContent = "Image is too large. Please select an image under 5 MB.";
      return;
    }
    currentPreviewUrl = URL.createObjectURL(file);
    preview.src = currentPreviewUrl;
    fileName.textContent = `${file.name} · ${(file.size / 1024).toFixed(1)} KB`;
    previewContainer.hidden = false;
    photoMessage.textContent = "Photo selected successfully.";
  }

  photoInput.addEventListener("change", () => showFile(photoInput.files?.[0]));
  choosePhotoButton?.addEventListener("click", () => photoInput.click());

  openCameraButton?.addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      photoMessage.textContent = "Camera access is unavailable in this browser or page. Use Choose Photo instead; camera access requires HTTPS or localhost.";
      return;
    }
    try {
      stopCamera();
      cameraStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      cameraVideo.srcObject = cameraStream;
      cameraPanel.hidden = false;
      await cameraVideo.play();
      photoMessage.textContent = "Camera is ready. Capture the issue when it is in frame.";
    } catch (error) {
      console.error("Could not open camera:", error);
      photoMessage.textContent = error.name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access in your browser, or use Choose Photo."
        : "Could not open the camera. Check that it is connected, not in use by another app, and that this page uses HTTPS or localhost.";
    }
  });

  captureButton?.addEventListener("click", () => {
    if (!cameraStream || !cameraVideo.videoWidth || !cameraVideo.videoHeight) {
      photoMessage.textContent = "Camera is not ready yet. Please wait a moment and try again.";
      return;
    }
    const canvas = document.createElement("canvas");
    const maxWidth = 1600;
    const scale = Math.min(1, maxWidth / cameraVideo.videoWidth);
    canvas.width = Math.round(cameraVideo.videoWidth * scale);
    canvas.height = Math.round(cameraVideo.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) {
      photoMessage.textContent = "Could not capture the photo. Please use Choose Photo instead.";
      return;
    }
    context.drawImage(cameraVideo, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) {
        photoMessage.textContent = "Could not create the photo. Please try again.";
        return;
      }
      const file = new File([blob], `ripplemap-${Date.now()}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
      try {
        const transfer = new DataTransfer();
        transfer.items.add(file);
        photoInput.files = transfer.files;
        photoInput.dispatchEvent(new Event("change", { bubbles: true }));
        stopCamera();
      } catch (error) {
        console.error("Could not attach captured photo:", error);
        photoMessage.textContent = "Photo captured but could not attach it to the form. Please use Choose Photo.";
      }
    }, "image/jpeg", 0.88);
  });

  closeCameraButton?.addEventListener("click", stopCamera);
  removeButton.addEventListener("click", () => {
    photoInput.value = "";
    clearPreview();
    photoMessage.textContent = "Photo removed. Capture or choose another image.";
  });
  window.addEventListener("pagehide", stopCamera);
  window.rippleMapGetSelectedPhoto = () => photoInput.files?.[0] ?? null;
});

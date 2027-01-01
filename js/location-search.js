/**
 * RippleMap AI — optional, explicit location search through Supabase.
 * No provider key in the browser. Searching does not select an issue location.
 */
document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("reportForm");
  const input = document.getElementById("locationSearchInput");
  const button = document.getElementById("locationSearchButton");
  const resultsList = document.getElementById("locationSearchResults");
  const status = document.getElementById("locationSearchStatus");
  const mapElement = document.getElementById("reportMap");
  const locationStatus = document.getElementById("reportLocationStatus");
  const latitude = document.getElementById("latitude");
  const longitude = document.getElementById("longitude");
  const gpsButton = document.getElementById("getCurrentLocation");
  if (!form || !input || !button || !resultsList || !status ||
      !mapElement || !locationStatus || !latitude || !longitude) return;

  const MAX_QUERY_LENGTH = 120;
  const MAX_RESULTS = 5;
  let busy = false;
  let generation = 0;

  function clearResults() {
    resultsList.replaceChildren();
    resultsList.hidden = true;
  }

  function updateStatus(message) {
    status.textContent = message;
  }

  function zoomForType(type) {
    switch (type) {
      case "country": return 5;
      case "state": return 8;
      case "county": case "district": return 11;
      case "city": return 13;
      case "suburb": case "postcode": return 15;
      case "street": case "amenity": case "building": return 16;
      default: return 14;
    }
  }

  function validPlace(place) {
    return place && typeof place.label === "string" &&
      place.label.trim().length > 0 && place.label.length <= 300 &&
      typeof place.latitude === "number" && Number.isFinite(place.latitude) &&
      place.latitude >= -90 && place.latitude <= 90 &&
      typeof place.longitude === "number" && Number.isFinite(place.longitude) &&
      place.longitude >= -180 && place.longitude <= 180;
  }

  function choosePlace(place) {
    const submitButton = form.querySelector('button[type="submit"]');
    if (submitButton?.disabled) {
      updateStatus("Wait until the report submission finishes.");
      return;
    }
    if (gpsButton?.disabled) {
      updateStatus("Wait until the GPS request finishes, then choose a search result.");
      return;
    }

    const map = window.rippleMapInstance;
    if (!map || typeof map.setView !== "function" ||
        typeof window.rippleMapClearSelectedLocation !== "function") {
      updateStatus("The map is not ready. Try again or use GPS.");
      return;
    }

    try {
      // Move the viewport without calling rippleMapSelectLocation:
      // a geocoded area centre is NOT the location of a reported issue.
      latitude.value = "";
      longitude.value = "";
      window.rippleMapSelectedLocation = null;
      locationStatus.textContent = "No issue location selected. Click the map to choose one.";
      window.rippleMapClearSelectedLocation();

      map.setView(
        [place.latitude, place.longitude],
        zoomForType(place.type),
        { animate: false }
      );

      locationStatus.textContent =
        `Area found: ${place.label}. Now click the exact issue location on the map.`;
      clearResults();
      updateStatus("Map moved to the selected area. Choose the exact issue location below.");
      mapElement.focus({ preventScroll: true });
      mapElement.scrollIntoView({ block: "nearest", behavior: "auto" });
    } catch {
      updateStatus("Could not move the map. Select a location manually.");
    }
  }

  function showResults(places) {
    clearResults();

    if (!places.length) {
      updateStatus("No matching places found. Add a district or state name, or use GPS.");
      return;
    }

    const fragment = document.createDocumentFragment();

    for (const place of places) {
      const item = document.createElement("li");
      const resultButton = document.createElement("button");
      resultButton.type = "button";
      resultButton.className = "location-result-button";
      resultButton.textContent = place.label;
      resultButton.addEventListener("click", () => choosePlace(place));
      item.appendChild(resultButton);
      fragment.appendChild(item);
    }

    resultsList.appendChild(fragment);
    resultsList.hidden = false;
    updateStatus(`${places.length} matching ${places.length === 1 ? "place" : "places"}. Select the correct area.`);
  }

  async function search() {
    if (busy) return;

    const submitButton = form.querySelector('button[type="submit"]');
    if (submitButton?.disabled) {
      updateStatus("Wait until the report submission finishes.");
      return;
    }

    const raw = input.value;
    const query = raw.trim().replace(/\s+/gu, " ");
    clearResults();

    if (/[\u0000-\u001f\u007f]/u.test(raw) ||
        query.length < 3 || query.length > MAX_QUERY_LENGTH) {
      updateStatus("Enter a place name with 3–120 characters.");
      return;
    }

    const client = window.rippleMapGetSupabaseClient?.();
    if (!client) {
      updateStatus("Place search is not configured. Use GPS or the map.");
      return;
    }

    const requestGeneration = ++generation;
    busy = true;
    button.disabled = true;
    button.textContent = "Searching…";
    updateStatus("Searching for matching places…");

    try {
      const { data, error } = await client.functions.invoke(
        "search-places",
        { body: { query } }
      );

      // Discard a response if the query was edited or the form reset.
      if (requestGeneration !== generation) return;

      if (error) {
        const httpStatus = error.context?.status;
        updateStatus(
          httpStatus === 429
            ? "Search limit reached. Try again later or use GPS and the map."
            : "Place search is temporarily unavailable. Use GPS or the map."
        );
        return;
      }

      if (!data || !Array.isArray(data.results)) {
        updateStatus("Invalid search response. Use GPS or the map.");
        return;
      }

      showResults(data.results.filter(validPlace).slice(0, MAX_RESULTS));
    } catch {
      if (requestGeneration === generation) {
        updateStatus("Could not search for this place. Use GPS or the map.");
      }
    } finally {
      busy = false;
      button.disabled = false;
      button.textContent = "Search";
    }
  }

  button.addEventListener("click", search);

  // Search is inside the report form, so Enter must not submit a report.
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      search();
    }
  });

  input.addEventListener("input", () => {
    generation++;
    clearResults();
    updateStatus("");
  });

  form.addEventListener("reset", () => {
    generation++;
    clearResults();
    updateStatus("");
  });
});

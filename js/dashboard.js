document.addEventListener("DOMContentLoaded", () => {
  // ==========================================
  // 1. DOM ELEMENTS
  // ==========================================
  const container = document.getElementById("savedReports");
  const searchInput = document.getElementById("reportSearch");
  const statusFilter = document.getElementById("reportStatusFilter");
  const categoryFilter = document.getElementById("reportCategoryFilter");
  const clearButton = document.getElementById("clearReportFilters");
  const resultCount = document.getElementById("reportResultCount");
  const sortSelect = document.getElementById("reportSortOrder");
  const refreshButton = document.getElementById("refreshDashboard");
  const lastUpdated = document.getElementById("dashboardLastUpdated");
  const recurringContainer = document.getElementById("recurringList");
  const pagination = document.getElementById("reportPagination");
  const previousPageButton = document.getElementById("previousReportPage");
  const nextPageButton = document.getElementById("nextReportPage");
  const pageStatus = document.getElementById("reportPageStatus");

  // ==========================================
  // 2. LOAD SAVED REPORTS
  // ==========================================
  if (typeof getSupabaseReports !== "function") {
    if (container) {
      container.textContent =
        "Could not load reports. Check that storage.js is included.";
    }
    return;
  }

  const REPORTS_PER_PAGE = 12;
  let reports = [];
  let filteredReports = [];
  let currentPage = 1;
  let isRefreshing = false;
  const AUTO_REFRESH_INTERVAL_MS = 30000;
  let lastRefreshFinishedAt = -Infinity;

  // ==========================================
  // 3. POPULATE CATEGORY FILTER
  // ==========================================
  function updateCategoryOptions() {
    if (!categoryFilter) return;

    const previousCategory = categoryFilter.value;

    const categories = [
      ...new Set(
        reports
          .map(report => String(report.category || "").trim())
          .filter(Boolean)
      )
    ].sort((a, b) => a.localeCompare(b));

    categoryFilter.replaceChildren();

    const allOption = document.createElement("option");
    allOption.value = "all";
    allOption.textContent = "All categories";
    categoryFilter.appendChild(allOption);

    categories.forEach(category => {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      categoryFilter.appendChild(option);
    });

    categoryFilter.value =
      previousCategory === "all" ||
      categories.includes(previousCategory)
        ? previousCategory
        : "all";

    if (categoryFilter.value !== previousCategory) currentPage = 1;
  }

  // ==========================================
  // 4. DISPLAY AND FILTER REPORTS
  // ==========================================
  function renderReports() {
    if (!container) return;

    const query = (searchInput?.value || "").trim().toLowerCase();
    const selectedStatus = statusFilter?.value || "all";
    const selectedCategory = categoryFilter?.value || "all";
    const sortOrder = sortSelect?.value || "newest";

    filteredReports = reports.filter(report => {
      const category = String(report.category || "");
      const description = String(report.description || "");
      const status = String(report.status || "Reported");
      const reportId = String(report.id || "");

      const matchesSearch =
        category.toLowerCase().includes(query) ||
        description.toLowerCase().includes(query) ||
        reportId.toLowerCase().includes(query);

      const matchesStatus =
        selectedStatus === "all" || status === selectedStatus;

      const matchesCategory =
        selectedCategory === "all" || category === selectedCategory;

      return matchesSearch && matchesStatus && matchesCategory;
    });

    // Sort without changing the original reports array.
    filteredReports.sort((a, b) => {
      if (sortOrder === "recurring") {
        const aRecurring = a.isRecurring === true ? 1 : 0;
        const bRecurring = b.isRecurring === true ? 1 : 0;

        if (aRecurring !== bRecurring) {
          return bRecurring - aRecurring;
        }
      }

      const timeA = new Date(a.createdAt).getTime();
      const timeB = new Date(b.createdAt).getTime();

      const dateA = Number.isFinite(timeA) ? timeA : 0;
      const dateB = Number.isFinite(timeB) ? timeB : 0;

      if (sortOrder === "oldest") {
        return dateA - dateB;
      }

      return dateB - dateA;
    });

    renderReportPage();
  }

  // Only report-card pagination uses the filtered subset.
  // Map, statistics, recurrence and hotspots still receive all reports.
  function renderReportPage() {
    if (!container) return;

    const matchingCount = filteredReports.length;
    const totalPages = Math.max(1, Math.ceil(matchingCount / REPORTS_PER_PAGE));
    currentPage = Math.min(totalPages, Math.max(1, currentPage));

    const start = (currentPage - 1) * REPORTS_PER_PAGE;
    const pageReports = filteredReports.slice(start, start + REPORTS_PER_PAGE);

    if (pagination) {
      const showPagination = totalPages > 1;
      pagination.hidden = !showPagination;
      // Existing CSS may set display:flex on this control container.
      pagination.style.display = showPagination ? "" : "none";
    }
    if (previousPageButton) previousPageButton.disabled = currentPage <= 1;
    if (nextPageButton) nextPageButton.disabled = currentPage >= totalPages;
    if (pageStatus) pageStatus.textContent = `Page ${currentPage} of ${totalPages}`;

    if (resultCount) {
      if (matchingCount === 0) {
        resultCount.textContent = `Showing 0 of ${reports.length} reports`;
      } else {
        const range = `Showing ${start + 1}–${start + pageReports.length}`;
        resultCount.textContent = matchingCount === reports.length
          ? `${range} of ${reports.length} reports`
          : `${range} of ${matchingCount} matching reports (${reports.length} total)`;
      }
    }

    if (matchingCount === 0) {
      const empty = document.createElement("div");
      empty.className = "report-empty";

      const heading = document.createElement("h3");
      heading.textContent =
        reports.length === 0 ? "No reports yet" : "No matching reports";

      const message = document.createElement("p");
      message.textContent =
        reports.length === 0
          ? "Submit your first civic issue to see it here."
          : "Try another search or clear your filters.";

      empty.append(heading, message);

      if (reports.length === 0) {
        const link = document.createElement("a");
        link.href = "report.html";
        link.textContent = "Report an Issue";
        empty.appendChild(link);
      }

      container.replaceChildren(empty);
      return;
    }

    // Build the page off-DOM before replacing the visible cards.
    const fragment = document.createDocumentFragment();

    pageReports.forEach(report => {
      const card = document.createElement("article");
      card.className = "report-card";

      if (report.photo) {
        const image = document.createElement("img");
        image.src = report.photo;
        image.alt = `Photo of reported ${report.category || "issue"}`;
        image.loading = "lazy";
        card.appendChild(image);
      }

      const content = document.createElement("div");
      content.className = "report-card-content";

      const heading = document.createElement("h3");
      heading.textContent = report.category || "Civic issue";

      const description = document.createElement("p");
      description.textContent =
        report.description || "No description provided.";

      const status = document.createElement("span");
      status.className = "report-status";
      status.textContent = report.status || "Reported";
      status.dataset.status = status.textContent;

      const date = new Date(report.createdAt);
      const formattedDate = Number.isNaN(date.getTime())
        ? "Date unavailable"
        : date.toLocaleString();

      const id = document.createElement("p");
      id.className = "report-meta";
      id.textContent = `Report ID: ${report.id || "Unavailable"}`;

      const submitted = document.createElement("p");
      submitted.className = "report-meta";
      submitted.textContent = `Submitted: ${formattedDate}`;

      const lat = Number(report.latitude);
      const lng = Number(report.longitude);

      const coordinates = document.createElement("p");
      coordinates.className = "report-meta";
      coordinates.textContent =
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
          ? `Coordinates: ${lat.toFixed(6)}, ${lng.toFixed(6)}`
          : "Coordinates unavailable";

      content.append(
        heading,
        description,
        status,
        id,
        submitted,
        coordinates
      );

      card.appendChild(content);
      fragment.appendChild(card);
    });

    container.replaceChildren(fragment);
  }

  // ==========================================
  // 5. DISPLAY RECURRING ISSUES
  // ==========================================
  function renderRecurringIssues() {
    if (!recurringContainer) return;

    recurringContainer.replaceChildren();

    const recurringReports = reports.filter(
      report => report.isRecurring === true
    );

    if (recurringReports.length === 0) {
      const emptyMessage = document.createElement("p");
      emptyMessage.className = "empty-state";
      emptyMessage.textContent =
        "No recurring issues detected yet. New reports will be checked against previous reports.";

      recurringContainer.appendChild(emptyMessage);
      return;
    }

    recurringReports.forEach(report => {
      const card = document.createElement("article");
      card.className = "recurring-card";

      const heading = document.createElement("h3");
      heading.textContent = report.category || "Civic issue";

      const badge = document.createElement("span");
      badge.className = "recurring-badge";
      badge.textContent = "Potential recurrence";

      const description = document.createElement("p");
      description.textContent =
        report.description || "No description provided.";

      const count = document.createElement("p");
      count.textContent =
        `Matching previous reports: ${report.recurrenceCount ?? 0}`;

      card.append(heading, badge, description, count);

      const matches = Array.isArray(report.previousMatches)
        ? report.previousMatches
        : [];

      matches.forEach(match => {
        const details = document.createElement("p");
        details.className = "recurring-details";

        const distance = Number(match.distanceMeters);
        const distanceText = Number.isFinite(distance)
          ? `${distance} metres away`
          : "Distance unavailable";

        details.textContent =
          `Previous report: ${match.id || "Unknown"} | ` +
          `Status: ${match.status || "Unavailable"} | ${distanceText}`;

        card.appendChild(details);
      });

      const lat = Number(report.latitude);
      const lng = Number(report.longitude);

      const location = document.createElement("p");
      location.className = "recurring-details";
      location.textContent =
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
          ? `Coordinates: ${lat.toFixed(6)}, ${lng.toFixed(6)}`
          : "Coordinates unavailable";

      card.appendChild(location);
      recurringContainer.appendChild(card);
    });
  }

  // ==========================================
  // 6. REFRESH DASHBOARD DATA
  // ==========================================
 
async function refreshDashboardData() {
  if (isRefreshing) return;

  isRefreshing = true;

  if (refreshButton) {
    refreshButton.disabled = true;
  }

  if (lastUpdated) {
    lastUpdated.textContent = "Refreshing dashboard...";
  }

  try {
    // Retrieve the latest reports from Supabase.
    reports = await getSupabaseReports();
    const hotspots = window.RippleMapHotspots.detectHotspots(reports);

    // Update existing dashboard components.
    updateCategoryOptions();
    renderReports();
    renderRecurringIssues();

    // Share the latest reports with other components.
    window.dispatchEvent(
      new CustomEvent("ripplemap:reports-updated", {
        detail: { reports, hotspots }
      })
    );

    if (lastUpdated) {
      lastUpdated.textContent =
        `Last updated: ${new Date().toLocaleTimeString()}`;
    }

    console.log(
      "Dashboard reports loaded from Supabase:",
      reports.length
    );

  } catch (error) {
    console.error("Dashboard refresh failed:", error);

    if (lastUpdated) {
      lastUpdated.textContent =
        "Refresh failed. Please try again.";
    }

} finally {
  lastRefreshFinishedAt = performance.now();
  isRefreshing = false;

    if (refreshButton) {
      refreshButton.disabled = false;
    }
  }
}


  // ==========================================
  // 7. SEARCH, FILTER, SORT AND RESET
  // ==========================================
  function resetReportPage() {
    currentPage = 1;
    renderReports();
  }

  searchInput?.addEventListener("input", resetReportPage);
  statusFilter?.addEventListener("change", resetReportPage);
  categoryFilter?.addEventListener("change", resetReportPage);
  sortSelect?.addEventListener("change", resetReportPage);

  previousPageButton?.addEventListener("click", () => {
    if (currentPage <= 1) return;
    currentPage--;
    renderReportPage();
  });

  nextPageButton?.addEventListener("click", () => {
    if (currentPage * REPORTS_PER_PAGE >= filteredReports.length) return;
    currentPage++;
    renderReportPage();
  });

  clearButton?.addEventListener("click", () => {
    if (searchInput) searchInput.value = "";
    if (statusFilter) statusFilter.value = "all";
    if (categoryFilter) categoryFilter.value = "all";
    if (sortSelect) sortSelect.value = "newest";

    resetReportPage();
  });

  refreshButton?.addEventListener("click", refreshDashboardData);

  // Refresh after returning from another tab or window.
function refreshDashboardIfStale() {
  if (document.hidden || isRefreshing) return;

  const elapsed = performance.now() - lastRefreshFinishedAt;

  if (elapsed < AUTO_REFRESH_INTERVAL_MS) return;

  refreshDashboardData();
}

window.addEventListener("focus", refreshDashboardIfStale);

document.addEventListener(
  "visibilitychange",
  refreshDashboardIfStale
);

  // ==========================================
  // 8. INITIAL DASHBOARD RENDER
  // ==========================================
  // Load reports from Supabase when the dashboard opens.
refreshDashboardData();

  
});

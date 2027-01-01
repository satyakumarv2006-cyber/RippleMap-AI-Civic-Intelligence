
document.addEventListener("DOMContentLoaded", () => {
  const client = window.rippleMapGetSupabaseClient?.();

  const loginPanel = document.getElementById("adminLoginPanel");
  const loginForm = document.getElementById("adminLoginForm");
  const loginButton = document.getElementById("adminLoginButton");
  const loginMessage = document.getElementById("adminLoginMessage");
  const dashboard = document.getElementById("adminDashboard");
  const signedInAs = document.getElementById("adminSignedInAs");
  const logoutButton = document.getElementById("adminLogoutButton");
  const reportsContainer = document.getElementById("adminReports");
  const adminMessage = document.getElementById("adminMessage");

  const validStatuses = [
    "Reported",
    "Under Investigation",
    "Resolved"
  ];

  if (
    !client ||
    !loginPanel ||
    !loginForm ||
    !dashboard ||
    !reportsContainer
  ) {
    if (loginMessage) {
      loginMessage.textContent =
        "Supabase is not configured. Check the project URL, publishable key, and script loading order.";
    }
    return;
  }

  let currentUser = null;
  let busy = false;

  
function showLogin(message = "") {
  currentUser = null;
  dashboard.hidden = true;
  loginPanel.hidden = false;
  loginMessage.textContent = message;
  signedInAs.textContent = "";

  // Remove previously displayed reports and private images.
  reportsContainer.replaceChildren();
}


  function showDashboard(user) {
    currentUser = user;
    loginPanel.hidden = true;
    dashboard.hidden = false;
    signedInAs.textContent = `Signed in as ${user.email || "Administrator"}`;
  }

  function setLoginMessage(message) {
    loginMessage.textContent = message;
  }

  function setAdminMessage(message) {
    if (adminMessage) adminMessage.textContent = message;
  }

  function toAppReport(row) {
    return {
      id: row.id,
      category: row.category,
      userSelectedCategory: row.user_selected_category,
      description: row.description,
      photoPath: row.photo_path,
      latitude: row.latitude,
      longitude: row.longitude,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      aiCategory: row.ai_category,
      aiConfidence: row.ai_confidence,
      aiModel: row.ai_model,
      isRecurring: row.is_recurring,
      recurrenceCount: row.recurrence_count,
      previousMatches: row.previous_matches || []
    };
  }


async function renderReportPhoto(report, photoContainer) {
  if (!currentUser || !photoContainer.isConnected) {
    return;
  }

  if (!report.photoPath) {
    photoContainer.textContent =
      "No photo available for this report.";
    return;
  }

  const requestedBy = currentUser.id;

  photoContainer.textContent = "Loading report photo...";

  try {
    // Generate temporary access to the private image.
    const { data, error } = await client.storage
      .from("ripplemap-report-photos")
      .createSignedUrl(report.photoPath, 300);

    if (error) throw error;

    if (!data?.signedUrl) {
      throw new Error("Signed URL was not generated.");
    }

    // Do not render if the administrator has signed out
    // or the report card has been removed.
    if (
      currentUser?.id !== requestedBy ||
      !photoContainer.isConnected
    ) {
      return;
    }

    const image = document.createElement("img");

    image.className = "admin-report-photo";
    image.alt = `Photo of ${report.category || "civic issue"}`;

    image.decoding = "async";

    image.addEventListener("error", () => {
      photoContainer.textContent =
        "Could not display the report photo.";
    });

    image.src = data.signedUrl;

    photoContainer.replaceChildren(image);

  } catch (error) {
    console.error(
      `Photo retrieval failed for report ${report.id}:`,
      error
    );

    if (
      currentUser?.id === requestedBy &&
      photoContainer.isConnected
    ) {
      photoContainer.textContent =
        "Report photo unavailable.";
    }
  }
}


  async function verifyAdmin(user) {
    const { data, error } = await client
      .from("admin_users")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      console.error("Admin membership check failed:", error);
      throw new Error(
        "Could not verify administrator access. Please try again."
      );
    }

    return Boolean(data && data.user_id === user.id);
  }

  function updateCounts(reports) {
    document.getElementById("adminTotalReports").textContent =
      reports.length;

    document.getElementById("adminReportedCount").textContent =
      reports.filter(r => r.status === "Reported").length;

    document.getElementById("adminInvestigatingCount").textContent =
      reports.filter(r => r.status === "Under Investigation").length;

    document.getElementById("adminResolvedCount").textContent =
      reports.filter(r => r.status === "Resolved").length;
  }

  async function loadReports() {
    reportsContainer.replaceChildren();

    const loading = document.createElement("p");
    loading.className = "empty-state";
    loading.textContent = "Loading shared reports...";
    reportsContainer.appendChild(loading);

    const { data, error } = await client
      .from("reports")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Could not load reports:", error);
      reportsContainer.replaceChildren();
      updateCounts([]);

      const errorText = document.createElement("p");
      errorText.className = "empty-state";
      errorText.textContent =
        "Could not load reports from Supabase. Check your connection and database permissions.";
      reportsContainer.appendChild(errorText);
      setAdminMessage("Report loading failed.");
      return;
    }

    const reports = (data || []).map(toAppReport);
    updateCounts(reports);
    reportsContainer.replaceChildren();

    if (reports.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "No shared reports have been submitted yet.";
      reportsContainer.appendChild(empty);
      setAdminMessage("Reports loaded successfully.");
      return;
    }

    reports.forEach((report, index) => {
      const card = document.createElement("article");
      card.className = "admin-report-card";

      const details = document.createElement("div");
      details.className = "admin-report-details";

      const heading = document.createElement("h3");
      heading.textContent = report.category || "Civic issue";

      const headingRow = document.createElement("div");
      headingRow.className = "admin-report-heading";

      const statusBadge = document.createElement("span");
      statusBadge.className = "admin-report-status";
      statusBadge.textContent = validStatuses.includes(report.status)
        ? report.status
        : "Unknown status";
      statusBadge.dataset.status = statusBadge.textContent;
      headingRow.append(heading, statusBadge);

      const description = document.createElement("p");
      description.className = "admin-report-description";
      description.textContent =
        report.description || "No description provided.";

      const id = document.createElement("p");
      id.className = "report-meta";
      id.textContent = `Report ID: ${report.id}`;

      const date = document.createElement("p");
      date.className = "report-meta";
      const createdAt = new Date(report.createdAt);
      date.textContent = `Submitted: ${
        Number.isNaN(createdAt.getTime())
          ? "Date unavailable"
          : createdAt.toLocaleString()
      }`;

      const coordinates = document.createElement("p");
      coordinates.className = "report-meta";
      coordinates.textContent =
        `Coordinates: ${Number(report.latitude).toFixed(6)}, ` +
        `${Number(report.longitude).toFixed(6)}`;

      const updated = document.createElement("p");
      updated.className = "report-meta";
      const updatedAt = new Date(report.updatedAt);
      updated.textContent = `Last updated: ${
        Number.isNaN(updatedAt.getTime())
          ? "Not available"
          : updatedAt.toLocaleString()
      }`;

      details.append(headingRow, description, id, date, coordinates, updated);

      const controls = document.createElement("div");
      controls.className = "admin-report-controls";

      const statusLabel = document.createElement("label");
      statusLabel.textContent = "Report status";

      const statusSelect = document.createElement("select");
      statusSelect.className = "admin-status-select";
      statusSelect.id = `admin-report-status-${index}`;
      statusLabel.htmlFor = statusSelect.id;
      statusSelect.setAttribute("aria-label", `Status for ${report.id}`);

      validStatuses.forEach(status => {
        const option = document.createElement("option");
        option.value = status;
        option.textContent = status;
        statusSelect.appendChild(option);
      });

      statusSelect.value = validStatuses.includes(report.status)
        ? report.status
        : "Reported";

      const saveButton = document.createElement("button");
      saveButton.type = "button";
      saveButton.className = "primary-button admin-save-button";
      saveButton.textContent = "Save Status";

      saveButton.addEventListener("click", async () => {
        if (busy) return;

        const selectedStatus = statusSelect.value;
        if (!validStatuses.includes(selectedStatus)) {
          setAdminMessage("Please select a valid status.");
          return;
        }

        busy = true;
        saveButton.disabled = true;

        try {
          const { data, error } = await client
            .from("reports")
            .update({
              status: selectedStatus,
              updated_at: new Date().toISOString()
            })
            .eq("id", report.id)
            .select("id")
            .maybeSingle();

          if (error) throw error;
          if (!data) {
            throw new Error(
              "The report was not updated. Check your administrator permissions."
            );
          }

          setAdminMessage(
            `Report ${report.id} updated to "${selectedStatus}".`
          );
          await loadReports();
        } catch (error) {
          console.error("Status update failed:", error);
          setAdminMessage(error.message || "Could not update report status.");
        } finally {
          busy = false;
          saveButton.disabled = false;
        }
      });

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "admin-delete-button";
      deleteButton.textContent = "Delete Report";

      
deleteButton.addEventListener("click", async () => {
  if (busy) return;

  if (!window.confirm(
    `Permanently delete report ${report.id} and its associated photo, if unused? This cannot be undone.`
  )) return;

  busy = true;
  deleteButton.disabled = true;

  let reportDeleted = false;
  let finalMessage = "";

  try {
    // 1. Delete the report and retrieve its actual photo path.
    const { data, error } = await client
      .from("reports")
      .delete()
      .eq("id", report.id)
      .select("id, photo_path")
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      throw new Error(
        "The report was not deleted. Check your administrator permissions."
      );
    }

    reportDeleted = true;

    finalMessage =
      `Report ${data.id} deleted successfully.`;

    // 2. Clean up the associated private photo.
    if (data.photo_path) {
      try {
        // Check whether another report uses this photo.
        const {
          count,
          error: referenceError
        } = await client
          .from("reports")
          .select("id", {
            count: "exact",
            head: true
          })
          .eq("photo_path", data.photo_path);

        if (referenceError) throw referenceError;

        if (count === 0) {
          const {
            data: removedFiles,
            error: photoError
          } = await client.storage
            .from("ripplemap-report-photos")
            .remove([data.photo_path]);

          if (photoError) throw photoError;

          if (!removedFiles?.length) {
            finalMessage =
              `Report ${data.id} deleted, but photo removal could not be confirmed.`;
          } else {
            finalMessage =
              `Report ${data.id} and its photo deleted successfully.`;
          }

        } else if (count > 0) {
          finalMessage =
            `Report ${data.id} deleted. Photo preserved because another report uses it.`;

        } else {
          throw new Error(
            "Could not verify photo references."
          );
        }

      } catch (photoCleanupError) {
        console.error(
          "Photo cleanup failed:",
          photoCleanupError
        );

        finalMessage =
          `Report ${data.id} deleted, but photo cleanup failed. Administrator action is required.`;
      }
    }

    // 3. Refresh the report list.
    await loadReports();

    // Display the final result after the refresh.
    setAdminMessage(finalMessage);

  } catch (error) {
    console.error(
      "Report deletion operation failed:",
      error
    );

    if (reportDeleted) {
      setAdminMessage(
        finalMessage +
        " Dashboard refresh failed. Please refresh the page."
      );
    } else {
      setAdminMessage(
        error.message ||
        "Could not confirm report deletion."
      );
    }

  } finally {
    busy = false;
    deleteButton.disabled = false;
  }
});


      
// Create the report photo container.
const photoContainer = document.createElement("div");
photoContainer.className = "admin-report-photo-container";

// Present the evidence beside the report details on larger screens.

controls.append(
  statusLabel,
  statusSelect,
  saveButton,
  deleteButton
);

card.append(photoContainer, details, controls);
reportsContainer.appendChild(card);

// Retrieve and display the private report image.
renderReportPhoto(report, photoContainer);

    });

    setAdminMessage(`${reports.length} shared report(s) loaded.`);
  }

  async function acceptAuthenticatedUser(user) {
    if (!user) {
      showLogin();
      return;
    }

    try {
      setLoginMessage("Verifying administrator permissions...");
      loginButton.disabled = true;

      const isAdmin = await verifyAdmin(user);

      if (!isAdmin) {
        await client.auth.signOut();
        showLogin("This account is not authorized to access the admin dashboard.");
        return;
      }

      showDashboard(user);
      await loadReports();
    } catch (error) {
      console.error("Admin authorization failed:", error);
      showLogin(error.message || "Could not verify administrator access.");
    } finally {
      loginButton.disabled = false;
    }
  }

  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;

    const email = document.getElementById("adminEmail").value.trim();
    const password = document.getElementById("adminPassword").value;

    busy = true;
    loginButton.disabled = true;
    setLoginMessage("Signing in...");

    try {
      const { data, error } = await client.auth.signInWithPassword({
        email,
        password
      });

      if (error) throw error;

      document.getElementById("adminPassword").value = "";

      await acceptAuthenticatedUser(data.user);
    } catch (error) {
      console.error("Admin login failed:", error);
      showLogin("Sign-in failed. Check your credentials and try again.");
    } finally {
      busy = false;
      loginButton.disabled = false;
    }
  });

  logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;

    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
      showLogin("You have signed out.");
    } catch (error) {
      console.error("Sign-out failed:", error);
      setAdminMessage("Sign-out failed. Please try again.");
    } finally {
      logoutButton.disabled = false;
    }
  });

  client.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session) {
      showLogin();
    }
  });

  async function initialize() {
    showLogin();

    const { data, error } = await client.auth.getSession();

    if (error) {
      showLogin("Could not check your session. Please sign in again.");
      return;
    }

    if (data.session?.user) {
      await acceptAuthenticatedUser(data.session.user);
    }
  }

  initialize();
});

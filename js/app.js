
document.addEventListener("DOMContentLoaded", () => {

  const totalElement = document.getElementById("totalIssues");
  const recurringElement = document.getElementById("recurringIssues");
  const investigatingElement =
    document.getElementById("investigatingIssues");
  const resolvedElement = document.getElementById("resolvedIssues");

  // Display a loading indicator until Supabase data arrives.
  [
    totalElement,
    recurringElement,
    investigatingElement,
    resolvedElement
  ].forEach(element => {
    if (element) {
      element.textContent = "—";
    }
  });

  function updateDashboardStatistics(reports) {

    if (!Array.isArray(reports)) return;

    const totalIssues = reports.length;

    const recurringIssues = reports.filter(
      report => report.isRecurring === true
    ).length;

    const investigatingIssues = reports.filter(
      report => report.status === "Under Investigation"
    ).length;

    const resolvedIssues = reports.filter(
      report => report.status === "Resolved"
    ).length;

    if (totalElement) {
      totalElement.textContent = totalIssues;
    }

    if (recurringElement) {
      recurringElement.textContent = recurringIssues;
    }

    if (investigatingElement) {
      investigatingElement.textContent = investigatingIssues;
    }

    if (resolvedElement) {
      resolvedElement.textContent = resolvedIssues;
    }
  }

  // Receive synchronized Supabase reports from dashboard.js.
  window.addEventListener("ripplemap:reports-updated", event => {

    if (Array.isArray(event.detail?.reports)) {
      updateDashboardStatistics(event.detail.reports);
    }

  });

  console.log(
    "RippleMap AI synchronized dashboard statistics initialized."
  );

});

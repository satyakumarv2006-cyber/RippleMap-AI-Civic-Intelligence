/**
 * RippleMap AI — Phase 11.3.2: Hotspot intelligence
 *
 * A hotspot requires at least 3 distinct reports within 200 m of its
 * anchor. Each report belongs to at most one hotspot. Priority reflects
 * report concentration, not actual issue severity.
 */
window.RippleMapHotspots = (() => {
  const HOTSPOT_RADIUS_METERS = 200;
  const MIN_REPORTS = 3;
  const EARTH_RADIUS_METERS = 6371000;

  // Index Earth-centred Cartesian positions in metre-sized cells.
  // The tiny padding only affects candidate selection, not final distances.
  const CELL_SIZE = HOTSPOT_RADIUS_METERS + 0.000001;
  const toRadians = degrees => degrees * Math.PI / 180;

  function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
    const dLat = toRadians(lat2 - lat1);
    const dLng = toRadians(lng2 - lng1);

    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) ** 2;

    const safeA = Math.min(1, Math.max(0, a));

    return 2 * EARTH_RADIUS_METERS *
      Math.atan2(Math.sqrt(safeA), Math.sqrt(1 - safeA));
  }

  function readCoordinate(value, min, max) {
    if (
      typeof value !== "number" &&
      (typeof value !== "string" || !value.trim())
    ) {
      return null;
    }

    const number = Number(value);
    return Number.isFinite(number) && number >= min && number <= max
      ? number
      : null;
  }

  function compareText(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function cellKey(x, y, z) {
    return `${x},${y},${z}`;
  }

  function getCell(latitude, longitude) {
    const lat = toRadians(latitude);
    const lng = toRadians(longitude);

    const x = EARTH_RADIUS_METERS * Math.cos(lat) * Math.cos(lng);
    const y = EARTH_RADIUS_METERS * Math.cos(lat) * Math.sin(lng);
    const z = EARTH_RADIUS_METERS * Math.sin(lat);

    return [
      Math.floor(x / CELL_SIZE),
      Math.floor(y / CELL_SIZE),
      Math.floor(z / CELL_SIZE)
    ];
  }

  function preparePoints(reports) {
    const points = [];

    for (const report of reports) {
      if (
        !report ||
        typeof report !== "object" ||
        typeof report.id !== "string" ||
        !report.id.trim()
      ) {
        continue;
      }

      const latitude = readCoordinate(report.latitude, -90, 90);
      const longitude = readCoordinate(report.longitude, -180, 180);

      if (latitude === null || longitude === null) continue;

      const parsedTime = typeof report.createdAt === "string"
        ? Date.parse(report.createdAt)
        : NaN;

      const category =
        typeof report.category === "string" && report.category.trim()
          ? report.category.trim()
          : "Other";

      points.push({
        id: report.id,
        category,
        latitude,
        longitude,
        time: Number.isFinite(parsedTime) ? parsedTime : -Infinity,
        cell: getCell(latitude, longitude),
        assigned: false
      });
    }

    // Preserve the dashboard's newest-first approach, with stable ID
    // ordering for reports with equal or missing timestamps.
    points.sort((a, b) =>
      (a.time === b.time ? 0 : a.time > b.time ? -1 : 1) ||
      compareText(a.id, b.id) ||
      a.latitude - b.latitude ||
      a.longitude - b.longitude ||
      compareText(a.category, b.category)
    );

    const seen = new Set();
    return points.filter(point => {
      if (seen.has(point.id)) return false;
      seen.add(point.id);
      return true;
    });
  }

  function buildGrid(points) {
    const grid = new Map();

    points.forEach((point, index) => {
      point.order = index;
      point.key = cellKey(...point.cell);

      if (!grid.has(point.key)) grid.set(point.key, new Set());
      grid.get(point.key).add(point);
    });

    return grid;
  }

  function findNearby(anchor, grid) {
    const [x, y, z] = anchor.cell;
    const nearby = [];

    // Geodesic distance <= 200 m implies chord distance <= 200 m,
    // so eligible reports are in the anchor's cell or an adjacent cell.
    // This also handles the poles and the international date line.
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = grid.get(cellKey(x + dx, y + dy, z + dz));
          if (!bucket) continue;

          for (const point of bucket) {
            if (
              calculateDistanceMeters(
                anchor.latitude, anchor.longitude,
                point.latitude, point.longitude
              ) <= HOTSPOT_RADIUS_METERS
            ) {
              nearby.push(point);
            }
          }
        }
      }
    }

    return nearby;
  }

  function detectHotspots(reports) {
    if (!Array.isArray(reports)) return [];

    const points = preparePoints(reports);
    if (points.length < MIN_REPORTS) return [];

    const grid = buildGrid(points);
    const hotspots = [];

    for (const anchor of points) {
      if (anchor.assigned) continue;

      // Only unassigned reports remain in the index.
      const nearby = findNearby(anchor, grid);
      if (nearby.length < MIN_REPORTS) continue;

      nearby.sort((a, b) => a.order - b.order);

      for (const point of nearby) {
        point.assigned = true;
        const bucket = grid.get(point.key);
        bucket.delete(point);
        if (bucket.size === 0) grid.delete(point.key);
      }

      const reportCount = nearby.length;
      const priority = reportCount >= 8 ? "High" :
        reportCount >= 5 ? "Medium" : "Low";

      hotspots.push({
        id: `hotspot-${hotspots.length + 1}`,
        // Use the anchor rather than an average: every assigned report
        // is guaranteed to be within the displayed 200 m radius.
        latitude: anchor.latitude,
        longitude: anchor.longitude,
        radiusMeters: HOTSPOT_RADIUS_METERS,
        reportCount,
        priority,
        categories: [...new Set(nearby.map(point => point.category))],
        reportIds: nearby.map(point => point.id)
      });
    }

    return hotspots;
  }

  return {
    calculateDistanceMeters,
    detectHotspots,
    HOTSPOT_RADIUS_METERS,
    MIN_REPORTS
  };
})();

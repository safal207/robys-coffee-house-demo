// Local dates for Roby's Coffee House in Gazipaşa (UTC+03:00).
(() => {
  const seasons = [
    { name: "halloween", startsAt: Date.parse("2026-10-15T00:00:00+03:00"), endsAt: Date.parse("2026-11-01T00:00:00+03:00") },
    { name: "new-year", startsAt: Date.parse("2026-12-01T00:00:00+03:00"), endsAt: Date.parse("2027-01-08T00:00:00+03:00") }
  ];
  let boundaryTimer: number | undefined;

  function synchronizeSeason() {
    window.clearTimeout(boundaryTimer);
    const now = Date.now();
    const season = seasons.find(({ endsAt }) => now < endsAt);
    const active = season && now >= season.startsAt;
    if (active) {
      document.documentElement.dataset.robysSeason = season.name;
    } else {
      delete document.documentElement.dataset.robysSeason;
    }
    const nextBoundary = season ? (active ? season.endsAt : season.startsAt) : null;
    if (nextBoundary !== null) {
      boundaryTimer = window.setTimeout(synchronizeSeason, Math.min(nextBoundary - now, 2_147_483_647));
    }
  }

  synchronizeSeason();
  window.addEventListener("pageshow", synchronizeSeason);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) synchronizeSeason();
  });
})();

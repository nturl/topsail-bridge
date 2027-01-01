// Mapbox's depart_at predictions lean on typical traffic, so on a jammed
// Saturday they snap back to an ordinary drive within minutes of a live reading
// that says otherwise, and the site would tell people to wait 15 minutes for a
// jam that lasts hours. The log shows how long an unusual reading really lasts:
// about half of it is left an hour later. So carry the gap between the live
// reading and Mapbox's prediction for the same moment forward, halving hourly.
//
// Checked against the 2026 log with a typical-week prediction as the stand-in
// (Mapbox's own past predictions weren't kept): on summer drives already
// running slow, the average miss half an hour out falls from 4.1 to 2.0 minutes,
// and an hour out from 3.5 to 2.3. Small gaps are noise; leave those alone.
export const HALF_LIFE_MIN = 60;
export const MIN_GAP = 3;

export function anchorToLive(
  live: number | null,
  predicted: { offsetMin: number; minutes: number | null }[],
  freeFlow: number | null,
): (number | null)[] {
  const raw = predicted.map((p) => p.minutes);
  // The first mark is at most 15 minutes away: Mapbox's idea of "about now".
  const first = predicted[0];
  if (live == null || first?.minutes == null || first.offsetMin > 15) return raw;
  const gap = live - first.minutes;
  if (Math.abs(gap) < MIN_GAP) return raw;
  return predicted.map((p) => {
    if (p.minutes == null) return null;
    const moved = p.minutes + gap * 0.5 ** (p.offsetMin / HALF_LIFE_MIN);
    // Never promise better than a clear run (unless Mapbox itself did).
    return Math.max(moved, Math.min(p.minutes, freeFlow ?? p.minutes));
  });
}

/** Best-effort, per-server-instance brake so a runaway loop cannot burn through someone's AI credit. */
const buckets = new Map<string, number[]>();

export function rateLimited(bucket: string, userId: string, max: number, windowMs = 300_000) {
  const now = Date.now();
  const key = `${bucket}:${userId}`;
  if (buckets.size > 1000) for (const [k, hits] of buckets) if (!hits.some(t => now - t < windowMs)) buckets.delete(k);
  const hits = (buckets.get(key) ?? []).filter(t => now - t < windowMs);
  if (hits.length >= max) {
    buckets.set(key, hits);
    return true;
  }
  hits.push(now);
  buckets.set(key, hits);
  return false;
}

export function rangeToMs(range) {
  if (range === '7d') return 7 * 24 * 60 * 60 * 1000
  if (range === '30d') return 30 * 24 * 60 * 60 * 1000
  return 24 * 60 * 60 * 1000
}

export function percentile(sortedValues, pct) {
  if (!sortedValues.length) return 0
  const idx = Math.min(sortedValues.length - 1, Math.max(0, Math.ceil((pct / 100) * sortedValues.length) - 1))
  return sortedValues[idx]
}

export function detectLatencyAnomaly(recentChronologicalLatencies) {
  if (recentChronologicalLatencies.length < 6) {
    return { detected: false, baselineMs: 0, latestMs: 0, zScore: 0 }
  }
  const latestMs = recentChronologicalLatencies[recentChronologicalLatencies.length - 1]
  const baseline = recentChronologicalLatencies.slice(0, -1)
  const mean = baseline.reduce((sum, n) => sum + n, 0) / baseline.length
  const variance = baseline.reduce((sum, n) => sum + (n - mean) ** 2, 0) / baseline.length
  const stdDev = Math.sqrt(variance)
  if (stdDev < 5) {
    const spike = latestMs > Math.max(100, mean * 2.5)
    return {
      detected: spike,
      baselineMs: Math.round(mean),
      latestMs: Math.round(latestMs),
      zScore: spike ? 3 : 0
    }
  }
  const zScore = (latestMs - mean) / stdDev
  return {
    detected: zScore >= 2.5 && latestMs > mean + 50,
    baselineMs: Math.round(mean),
    latestMs: Math.round(latestMs),
    zScore: Number(zScore.toFixed(2))
  }
}

export function computeMonitorStats(results, range = '24h', nowMs = Date.now()) {
  const cutoff = nowMs - rangeToMs(range)
  const inRange = results
    .filter((r) => new Date(r.checkedAt).getTime() >= cutoff)
    .sort((a, b) => new Date(a.checkedAt).getTime() - new Date(b.checkedAt).getTime())

  const checks = inRange.length
  if (checks === 0) {
    return {
      range,
      uptimePct: 100,
      avgLatencyMs: 0,
      p95LatencyMs: 0,
      checks: 0,
      failures: 0,
      anomaly: { detected: false, baselineMs: 0, latestMs: 0, zScore: 0 }
    }
  }

  const failures = inRange.filter((r) => !r.ok).length
  const uptimePct = Number((((checks - failures) / checks) * 100).toFixed(2))
  const latencies = inRange.map((r) => Number(r.latencyMs) || 0)
  const sorted = [...latencies].sort((a, b) => a - b)
  const avgLatencyMs = Math.round(latencies.reduce((s, v) => s + v, 0) / checks)
  const p95LatencyMs = Math.round(percentile(sorted, 95))
  const anomaly = detectLatencyAnomaly(latencies.slice(-30))

  return {
    range,
    uptimePct,
    avgLatencyMs,
    p95LatencyMs,
    checks,
    failures,
    anomaly
  }
}

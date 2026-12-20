/**
 * Agent run log used by the admin "Agent Performance" view (E3-US3).
 *
 * Every agent request appends one entry — which agent ran, how long it took, whether it failed and how
 * much it did — to `.workspaces/.agent-metrics.json` (newest 2,000 entries are kept). The admin API turns
 * the log into per-agent request counts, utilisation, response times and error rates.
 */
import fs from 'fs';
import path from 'path';

const FILE = path.resolve(process.cwd(), '.workspaces', '.agent-metrics.json');
const MAX_RUNS = 2000;

function load() {
  try {
    const json = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return Array.isArray(json.runs) ? json.runs : [];
  } catch {
    return [];
  }
}

/** run: { agent, provider, ok, durationMs, tools, files, keySource } */
export function recordAgentRun(run) {
  try {
    const runs = load();
    runs.push({ at: new Date().toISOString(), ...run });
    while (runs.length > MAX_RUNS) runs.shift();
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify({ runs }));
  } catch (err) {
    console.warn('[agentMetrics] could not record run:', err.message);
  }
}

export function getAgentMetrics(recentLimit = 40) {
  const runs = load();
  const byAgent = new Map();
  for (const r of runs) {
    const a = byAgent.get(r.agent) || { agent: r.agent, requests: 0, failures: 0, totalMs: 0, maxMs: 0, lastUsed: '' };
    a.requests += 1;
    if (!r.ok) a.failures += 1;
    a.totalMs += r.durationMs || 0;
    a.maxMs = Math.max(a.maxMs, r.durationMs || 0);
    if (!a.lastUsed || r.at > a.lastUsed) a.lastUsed = r.at;
    byAgent.set(r.agent, a);
  }
  const total = runs.length;
  const totalMs = runs.reduce((n, r) => n + (r.durationMs || 0), 0);
  const failures = runs.filter(r => !r.ok).length;
  return {
    totals: { requests: total, failures, avgMs: total ? Math.round(totalMs / total) : 0, errorRate: total ? failures / total : 0 },
    agents: [...byAgent.values()]
      .map(a => ({ agent: a.agent, requests: a.requests, failures: a.failures, avgMs: Math.round(a.totalMs / a.requests), maxMs: a.maxMs, errorRate: a.failures / a.requests, utilization: total ? a.requests / total : 0, lastUsed: a.lastUsed }))
      .sort((x, y) => y.requests - x.requests),
    recent: runs.slice(-recentLimit).reverse()
  };
}

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './auth/api';

export type Level = 'ok' | 'warning' | 'critical';

export type SystemReport = {
  generatedAt: string;
  meters: { id: string; label: string; provider: string; used: number; max: number; unit: string; pct: number; level: Level; help: string }[];
  tables: { name: string; mb: number }[];
  totals: { orgs: number; users: number } | null;
  server: { uptimeSeconds: number; dbMs: number };
  integrations: { id: string; label: string; connected: number; problems: { org: string; problem: string; detail: string }[] }[];
  dates: { id: string; label: string; date: string; daysLeft: number }[];
  alerts: { id: string; level: Exclude<Level, 'ok'>; title: string; detail: string; action: string }[];
};

export const LEVEL_COLOR: Record<Level, string> = {
  ok: 'var(--tone-green, #15803d)',
  warning: 'var(--tone-amber, #b45309)',
  critical: 'var(--tone-red, #b91c1c)',
};

const REFRESH_MS = 5 * 60_000;

/** Informe del estado del sistema; se vuelve a pedir cada cinco minutos. */
export function useSystemReport(enabled: boolean) {
  const [report, setReport] = useState<SystemReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      const r = await apiFetch(`/api/sistema?${fresh ? 'nuevo=1&' : ''}t=${Date.now()}`);
      const data = await r.json().catch(() => null);
      if (!r.ok || !data) throw new Error(data?.error || 'No se pudo revisar el sistema.');
      setReport(data as SystemReport);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo revisar el sistema.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void load();
    const t = window.setInterval(() => void load(), REFRESH_MS);
    return () => window.clearInterval(t);
  }, [enabled, load]);

  return { report, error, loading, reload: () => load(true) };
}

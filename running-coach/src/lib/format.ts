export function fmtDuration(sec: number | null | undefined, opts: { short?: boolean } = {}): string {
  if (sec == null || !isFinite(sec)) return '—';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (opts.short) {
    if (h > 0) return `${h} h ${String(m).padStart(2, '0')}`;
    return `${m} min`;
  }
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function fmtMin(min: number): string {
  const m = Math.round(min);
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
  }
  return `${m} min`;
}

/** secondes par km → "5:32" */
export function fmtPace(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !isFinite(secPerKm) || secPerKm <= 0) return '—';
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function fmtKm(km: number | null | undefined, digits = 1): string {
  if (km == null || !isFinite(km)) return '—';
  return km.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** "45:30", "1:02:10", "45" (min) → secondes */
export function parseDuration(input: string): number | null {
  const t = input.trim().replace(/\s/g, '').replace(/h/i, ':').replace(/'|min/gi, ':').replace(/"|s$/gi, '');
  if (!t) return null;
  const parts = t.split(':').filter((p) => p !== '').map(Number);
  if (parts.some((p) => isNaN(p))) return null;
  if (parts.length === 1) return parts[0] * 60;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

/** "5:30" → 330 s/km */
export function parsePace(input: string): number | null {
  const t = input.trim().replace(/'/g, ':').replace(/"/g, '');
  if (!t) return null;
  const p = t.split(':').map(Number);
  if (p.some((x) => isNaN(x))) return null;
  if (p.length === 1) return p[0] * 60;
  return p[0] * 60 + (p[1] ?? 0);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function round5(min: number): number {
  return Math.max(5, Math.round(min / 5) * 5);
}

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, ' ');
}

// Graphiques SVG légers (pas de dépendance). Aucune valeur inventée : les semaines sans données restent vides.
import { fmtDayMonth } from '../lib/dates';
import { fmtPace } from '../lib/format';
import type { WeekSummary } from '../engine/load';

export function WeeklyBars({ weeks, height = 150 }: { weeks: WeekSummary[]; height?: number }) {
  const W = 320;
  const H = height;
  const pad = { l: 26, r: 4, t: 10, b: 22 };
  const max = Math.max(30, ...weeks.map((w) => Math.max(w.runMin, w.plannedMin)));
  const step = (W - pad.l - pad.r) / weeks.length;
  const bw = Math.min(22, step * 0.55);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [0, Math.round(max / 2), Math.round(max)];
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Minutes de course par semaine, prévu et réalisé">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" className="axis">
              {t}
            </text>
          </g>
        ))}
        {weeks.map((w, i) => {
          const cx = pad.l + step * i + step / 2;
          return (
            <g key={w.start}>
              {w.plannedMin > 0 && <rect x={cx - bw / 2} y={y(w.plannedMin)} width={bw} height={Math.max(0, H - pad.b - y(w.plannedMin))} rx={5} fill="none" stroke="var(--line-strong)" strokeDasharray="3 3" />}
              {w.runMin > 0 && <rect x={cx - bw / 2} y={y(w.runMin)} width={bw} height={Math.max(2, H - pad.b - y(w.runMin))} rx={5} fill="var(--accent)" />}
              <text x={cx} y={H - 6} textAnchor="middle" className="axis">
                {fmtDayMonth(w.start).replace('.', '')}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="legend">
        <span>
          <i className="dot" style={{ background: 'var(--accent)' }} /> Réalisé (min)
        </span>
        <span>
          <i className="dot" style={{ border: '1px dashed var(--muted)' }} /> Prévu
        </span>
      </div>
    </div>
  );
}

export function LineChart({
  points,
  height = 140,
  invert = false,
  format = (v: number) => String(Math.round(v)),
  color = 'var(--long)',
  label,
}: {
  points: { x: string; y: number }[];
  height?: number;
  invert?: boolean; // allure : plus bas = mieux
  format?: (v: number) => string;
  color?: string;
  label: string;
}) {
  const W = 320;
  const H = height;
  const pad = { l: 38, r: 10, t: 12, b: 22 };
  if (points.length < 2) return null;
  const ys = points.map((p) => p.y);
  let lo = Math.min(...ys);
  let hi = Math.max(...ys);
  const m = (hi - lo) * 0.15 || hi * 0.05 || 1;
  lo -= m;
  hi += m;
  const x = (i: number) => pad.l + ((W - pad.l - pad.r) * i) / (points.length - 1);
  const y = (v: number) => {
    const t = (v - lo) / (hi - lo);
    return pad.t + (H - pad.t - pad.b) * (invert ? t : 1 - t);
  };
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  const area = `${d} L${x(points.length - 1)},${H - pad.b} L${x(0)},${H - pad.b} Z`;
  const gid = `g${label.replace(/\W/g, '')}`;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.25" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[lo + m, (lo + hi) / 2, hi - m].map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" className="axis">
              {format(t)}
            </text>
          </g>
        ))}
        <path d={area} fill={`url(#${gid})`} />
        <path d={d} fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.y)} r={3.2} fill="var(--surface)" stroke={color} strokeWidth={2} />
        ))}
        <text x={x(0)} y={H - 6} className="axis" textAnchor="start">
          {fmtDayMonth(points[0].x)}
        </text>
        <text x={x(points.length - 1)} y={H - 6} className="axis" textAnchor="end">
          {fmtDayMonth(points[points.length - 1].x)}
        </text>
      </svg>
    </div>
  );
}

export const paceFormat = (v: number) => fmtPace(v);

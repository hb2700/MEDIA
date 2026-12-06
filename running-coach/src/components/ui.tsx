import { useEffect, useState, type ReactNode } from 'react';
import type { SessionType } from '../lib/types';
import { IBack } from './Icons';

// ─── Routeur minimal (hash) : fonctionne hors connexion et en mode « écran d'accueil » ───

export function useRoute(): string[] {
  const parse = () => (window.location.hash.replace(/^#\/?/, '') || 'home').split('/').filter(Boolean);
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => {
      setRoute(parse());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function go(path: string) {
  window.location.hash = path.startsWith('#') ? path : '#/' + path.replace(/^\//, '');
}

export function back(fallback = 'home') {
  if (window.history.length > 1) window.history.back();
  else go(fallback);
}

// ─── Composants ───

export function TopBar({ title, onBack, right, eyebrow }: { title?: string; onBack?: (() => void) | boolean; right?: ReactNode; eyebrow?: string }) {
  return (
    <div className="topbar">
      {onBack && (
        <button className="icon-btn" aria-label="Retour" onClick={() => (typeof onBack === 'function' ? onBack() : back())}>
          <IBack size={20} />
        </button>
      )}
      <div className="grow">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        {title && <div style={{ fontWeight: 700, fontSize: 17 }}>{title}</div>}
      </div>
      {right}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function NumberInput({
  value,
  onChange,
  unit,
  placeholder,
  step = 1,
  min,
  max,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  unit?: string;
  placeholder?: string;
  step?: number;
  min?: number;
  max?: number;
}) {
  const [txt, setTxt] = useState(value == null ? '' : String(value).replace('.', ','));
  useEffect(() => {
    const parsed = txt.trim() === '' ? null : Number(txt.replace(',', '.'));
    if (parsed !== value) setTxt(value == null ? '' : String(value).replace('.', ','));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className="input-unit">
      <input
        className="input num"
        inputMode={step < 1 ? 'decimal' : 'numeric'}
        placeholder={placeholder}
        value={txt}
        onChange={(e) => {
          const t = e.target.value.replace(/[^0-9.,]/g, '');
          setTxt(t);
          if (t.trim() === '') return onChange(null);
          const n = Number(t.replace(',', '.'));
          if (!isNaN(n)) onChange(max != null ? Math.min(max, n) : min != null && n < min ? n : n);
        }}
      />
      {unit && <span className="unit">{unit}</span>}
    </div>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

export function Choices<T extends string>({ value, options, onChange }: { value: T; options: { v: T; t: string; d?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="choice-grid">
      {options.map((o) => (
        <button key={o.v} type="button" className={`choice ${o.v === value ? 'on' : ''}`} onClick={() => onChange(o.v)}>
          <div className="t">{o.t}</div>
          {o.d && <div className="d">{o.d}</div>}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <label className="switch" aria-label={label}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

export function rpeColor(v: number): string {
  if (v <= 3) return 'var(--easy)';
  if (v <= 5) return '#c6e04a';
  if (v <= 7) return 'var(--warn)';
  return 'var(--danger)';
}

export function Scale({ value, onChange, colorFn = rpeColor }: { value: number | null; onChange: (v: number) => void; colorFn?: (v: number) => string }) {
  return (
    <div className="scale">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
        <button key={n} type="button" className={value === n ? 'on' : ''} style={value === n ? { background: colorFn(n) } : undefined} onClick={() => onChange(n)}>
          {n}
        </button>
      ))}
    </div>
  );
}

export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
  if (!open) return null;
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true">
        <div className="grabber" />
        {children}
      </div>
    </>
  );
}

export const TYPE_COLOR: Record<SessionType, string> = {
  easy: 'var(--easy)',
  runwalk: 'var(--easy)',
  recovery: 'var(--recovery)',
  long: 'var(--long)',
  intervals: 'var(--quality)',
  tempo: 'var(--quality)',
  fartlek: 'var(--quality)',
  strength: 'var(--strength)',
  test: 'var(--accent)',
  shakeout: 'var(--easy)',
  race: 'var(--accent)',
};

export function Ring({ value, size = 96, stroke = 9, label, sub }: { value: number; size?: number; stroke?: number; label: ReactNode; sub?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--surface-3)" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--accent)" strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} style={{ transition: 'stroke-dashoffset 0.8s ease' }} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
        <div>
          <div className="num" style={{ fontWeight: 750, fontSize: size * 0.26, lineHeight: 1 }}>
            {label}
          </div>
          {sub && <div className="tiny muted">{sub}</div>}
        </div>
      </div>
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
      <h3>{title}</h3>
      {text && <p className="muted small" style={{ marginTop: 6 }}>{text}</p>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import type { PlannedSession } from '../lib/types';
import { addDays, DAY_LONG, DAY_SHORT, diffDays, fmtDayMonth, parseISODate, today } from '../lib/dates';
import { fmtKm, fmtMin } from '../lib/format';
import { SESSION_LABEL } from '../engine/workouts';
import { Empty, go, TYPE_COLOR } from '../components/ui';
import { IBack, IChevron } from '../components/Icons';

const PHASE_LABEL: Record<string, string> = { test: 'Calibrage', base: 'Base', build: 'Développement', peak: 'Pic', deload: 'Allégée', taper: 'Affûtage', race: 'Course' };

export function StatusIcon({ s }: { s: PlannedSession }) {
  if (s.status === 'done') return <span className="status-icon done">✓</span>;
  if (s.status === 'missed') return <span className="status-icon missed" title="Manquée">–</span>;
  if (s.status === 'skipped') return <span className="status-icon skipped" title="Reportée">↷</span>;
  return <span className="status-icon" />;
}

const STATUS_TEXT: Record<string, string> = { todo: 'À faire', done: 'Terminé', missed: 'Manquée', skipped: 'Reportée' };

export function SessionCard({ s }: { s: PlannedSession }) {
  const faded = s.status === 'missed' || s.status === 'skipped';
  return (
    <div className="card tap tight" style={{ opacity: faded ? 0.55 : 1 }} onClick={() => go(`session/${s.id}`)}>
      <div className="session-row">
        <div className="type-bar" style={{ background: TYPE_COLOR[s.type] }} />
        <div className="grow">
          <div className="row between">
            <span style={{ fontWeight: 680, textDecoration: faded ? 'line-through' : undefined }}>{s.title}</span>
            <StatusIcon s={s} />
          </div>
          <div className="small muted row wrap" style={{ gap: 10, marginTop: 2 }}>
            <span>{SESSION_LABEL[s.type]}</span>
            <span>{fmtMin(s.workout.totalMin)}</span>
            {s.workout.distanceKm ? <span>~{fmtKm(s.workout.distanceKm)} km</span> : null}
            <span>{STATUS_TEXT[s.status]}</span>
            {s.key && s.status === 'todo' && <span style={{ color: 'var(--accent-text)' }}>clé</span>}
          </div>
          {s.note && <div className="tiny muted" style={{ marginTop: 4 }}>{s.note}</div>}
        </div>
      </div>
    </div>
  );
}

export default function Program() {
  const { data, regenerate } = useStore();
  const plan = data.plan;
  const ref = today();
  const curIdx = useMemo(() => {
    if (!plan) return 0;
    const i = plan.weeks.findIndex((w) => diffDays(ref, w.start) >= 0 && diffDays(ref, w.start) < 7);
    return i < 0 ? (ref < plan.weeks[0]?.start ? 0 : plan.weeks.length - 1) : i;
  }, [plan, ref]);
  const [wi, setWi] = useState(curIdx);
  const [sel, setSel] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  if (!plan) return <div className="screen"><Empty title="Pas de programme" text="Complète ton profil pour générer ton programme." action={<button className="btn primary" onClick={() => go('onboarding')}>Commencer</button>} /></div>;

  const week = plan.weeks[Math.min(wi, plan.weeks.length - 1)];
  const days = Array.from({ length: 7 }, (_, i) => addDays(week.start, i));
  const weekSessions = plan.sessions.filter((s) => s.date >= week.start && s.date <= addDays(week.start, 6));
  const shown = sel ? weekSessions.filter((s) => s.date === sel) : weekSessions;
  const runMin = weekSessions.filter((s) => s.type !== 'strength' && s.status !== 'skipped' && !s.movedTo).reduce((m, s) => m + s.workout.totalMin, 0);
  const doneCount = weekSessions.filter((s) => s.status === 'done').length;

  return (
    <div className="screen">
      <div className="eyebrow" style={{ marginTop: 8 }}>Programme</div>
      <h1 className="title">
        Semaine {week.index + 1}
        <span className="muted" style={{ fontWeight: 600 }}> / {plan.weeks.length}</span>
      </h1>

      <div className="row between" style={{ marginBottom: 12 }}>
        <button className="icon-btn" aria-label="Semaine précédente" disabled={wi === 0} onClick={() => { setWi(Math.max(0, wi - 1)); setSel(null); }} style={{ opacity: wi === 0 ? 0.3 : 1 }}>
          <IBack size={18} />
        </button>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontWeight: 650 }}>
            {fmtDayMonth(week.start)} – {fmtDayMonth(addDays(week.start, 6))}
          </div>
          <div className="small muted">
            {PHASE_LABEL[week.phase]} · {fmtMin(runMin)} prévues
          </div>
        </div>
        <button className="icon-btn" aria-label="Semaine suivante" disabled={wi >= plan.weeks.length - 1} onClick={() => { setWi(Math.min(plan.weeks.length - 1, wi + 1)); setSel(null); }} style={{ opacity: wi >= plan.weeks.length - 1 ? 0.3 : 1 }}>
          <IChevron size={18} />
        </button>
      </div>

      <div className="week-strip">
        {days.map((d, i) => {
          const ss = weekSessions.filter((s) => s.date === d && !s.movedTo);
          return (
            <button key={d} className={`day ${d === ref ? 'today' : ''} ${sel === d ? 'sel' : ''}`} onClick={() => setSel(sel === d ? null : d)} style={{ font: 'inherit', color: 'inherit' }}>
              <span className="dn">{DAY_SHORT[i]}</span>
              <span className="dd">{parseISODate(d).getDate()}</span>
              <span className="pips">
                {ss.map((s) => (
                  <i key={s.id} className="dot" style={{ background: s.status === 'done' ? 'var(--ok)' : TYPE_COLOR[s.type], opacity: s.status === 'missed' || s.status === 'skipped' ? 0.35 : 1, outline: s.status === 'done' ? '2px solid color-mix(in srgb, var(--ok) 30%, transparent)' : undefined }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      <div className="card tight" style={{ marginTop: 12 }}>
        <p className="small text-2">{week.note}</p>
        {weekSessions.length > 0 && (
          <div className="small muted" style={{ marginTop: 4 }}>
            {doneCount}/{weekSessions.filter((s) => !s.movedTo).length} séances terminées
          </div>
        )}
      </div>

      <h2 className="section">
        {sel ? `${DAY_LONG[(parseISODate(sel).getDay() + 6) % 7]} ${fmtDayMonth(sel)}` : 'Séances de la semaine'}
        {sel && <button onClick={() => setSel(null)}>Toute la semaine</button>}
      </h2>
      <div className="stack">
        {sel && shown.length === 0 && (
          <div className="card tight small muted">
            Repos. {plan.sessions.some((s) => s.date > sel && s.status === 'todo') ? 'La récupération fait partie de l’entraînement : c’est là que le corps progresse.' : ''}
          </div>
        )}
        {(sel ? shown : weekSessions)
          .filter((s) => !s.movedTo || s.status === 'done')
          .map((s) => (
            <div key={s.id}>
              {!sel && (
                <div className="tiny muted" style={{ margin: '0 4px 6px', fontWeight: 600 }}>
                  {DAY_LONG[(parseISODate(s.date).getDay() + 6) % 7]} {fmtDayMonth(s.date)}
                  {s.date === ref ? ' · aujourd’hui' : ''}
                </div>
              )}
              <SessionCard s={s} />
            </div>
          ))}
        {!sel && weekSessions.length === 0 && <div className="card tight small muted">Aucune séance cette semaine.</div>}
      </div>

      <h2 className="section">
        Vue d’ensemble
        <button onClick={() => setShowAll(!showAll)}>{showAll ? 'Masquer' : 'Afficher'}</button>
      </h2>
      {showAll && (
        <div className="list">
          {plan.weeks.map((w) => {
            const ss = plan.sessions.filter((s) => s.date >= w.start && s.date <= addDays(w.start, 6) && !s.movedTo);
            return (
              <button key={w.index} className="list-item" onClick={() => { setWi(w.index); setSel(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                <div className="num" style={{ width: 26, fontWeight: 700, color: w.index === curIdx ? 'var(--accent-text)' : undefined }}>S{w.index + 1}</div>
                <div className="grow">
                  <div className="small" style={{ fontWeight: 600 }}>
                    {PHASE_LABEL[w.phase]} · {fmtMin(w.targetMin)}
                  </div>
                  <div className="row" style={{ gap: 4, marginTop: 4 }}>
                    {ss.map((s) => (
                      <i key={s.id} className="dot" style={{ background: s.status === 'done' ? 'var(--ok)' : TYPE_COLOR[s.type] }} />
                    ))}
                  </div>
                </div>
                <span className="tiny muted">{w.longRunMin ? `long ${w.longRunMin}′` : ''}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="legend" style={{ marginTop: 14 }}>
        {[
          ['Endurance', 'var(--easy)'],
          ['Sortie longue', 'var(--long)'],
          ['Qualité', 'var(--quality)'],
          ['Récup', 'var(--recovery)'],
          ['Renfo', 'var(--strength)'],
        ].map(([l, c]) => (
          <span key={l}>
            <i className="dot" style={{ background: c }} />
            {l}
          </span>
        ))}
      </div>

      {plan.changes.length > 0 && (
        <>
          <h2 className="section">Derniers ajustements</h2>
          <div className="card stack-sm">
            {plan.changes
              .slice(-4)
              .reverse()
              .map((c, i) => (
                <div key={i} className="small">
                  <span className="muted">{fmtDayMonth(c.date.slice(0, 10))} · </span>
                  {c.reason}
                </div>
              ))}
          </div>
        </>
      )}
      <button className="btn ghost" style={{ marginTop: 16 }} onClick={() => regenerate('Recalcul manuel')}>
        Recalculer le programme
      </button>
      <p className="tiny muted" style={{ textAlign: 'center', marginTop: 8 }}>
        Les séances réalisées et celles que tu as déplacées sont conservées.
      </p>
    </div>
  );
}

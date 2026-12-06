import { Fragment, useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import type { Goal } from '../lib/types';
import { addDays, diffDays, fmtLongDate, fmtRelativeDay, today, uid } from '../lib/dates';
import { fmtDuration, fmtKm, fmtPace } from '../lib/format';
import { raceDebrief, raceStrategy, readiness } from '../engine/race';
import { weeklySummaries } from '../engine/load';
import { LineChart } from '../components/Charts';
import { Empty, Field, go, Ring, TopBar } from '../components/ui';
import { TimeInput } from './forms';
import { SessionCard } from './Program';

export default function Race() {
  const { data, activeGoal, recordRaceResult, startNewGoal } = useStore();
  const [tab, setTab] = useState<'prep' | 'day' | 'result'>(activeGoal && diffDays(activeGoal.raceDate, today()) <= 0 ? 'result' : 'prep');
  const [time, setTime] = useState<number | null>(activeGoal?.result?.timeSec ?? null);
  const [feeling, setFeeling] = useState(activeGoal?.result?.feeling ?? '');
  const [comment, setComment] = useState(activeGoal?.result?.comment ?? '');
  const ref = today();
  const p = data.profile;
  const ready = useMemo(() => (p && activeGoal ? readiness(p, activeGoal, data.plan, data.activities, ref) : null), [p, activeGoal, data.plan, data.activities, ref]);
  const strat = useMemo(() => (p && activeGoal ? raceStrategy(p, activeGoal, data.plan, data.activities, ref) : null), [p, activeGoal, data.plan, data.activities, ref]);
  const weeks = useMemo(() => weeklySummaries(data.activities, data.plan, 8, ref), [data.activities, data.plan, ref]);
  if (!activeGoal || !p || !strat) return <div className="screen"><TopBar onBack /><Empty title="Aucun objectif actif" /></div>;

  const daysLeft = diffDays(activeGoal.raceDate, ref);
  const keyLeft = data.plan?.sessions.filter((s) => s.date >= ref && s.status === 'todo' && s.key && s.type !== 'race') ?? [];
  const longPts = weeks.filter((w) => w.longestMin > 0).map((w) => ({ x: w.start, y: w.longestMin }));
  const kmPts = weeks.filter((w) => w.runKm > 0).map((w) => ({ x: w.start, y: w.runKm }));
  const taperStart = data.plan?.weeks.find((w) => w.phase === 'taper')?.start;
  const debrief = activeGoal.result ? raceDebrief(p, activeGoal, activeGoal.result.timeSec, data.activities, activeGoal.raceDate) : null;

  const newGoal = async (name: string, distanceKm: number, type: Goal['type'], weeksAhead: number) => {
    const g: Goal = { id: uid('g_'), name, distanceKm, type, raceDate: addDays(ref, weeksAhead * 7), targetTimeSec: null, secondary: [], status: 'active', createdAt: new Date().toISOString() };
    await startNewGoal(g);
    go('profile/goal');
  };

  return (
    <div className="screen no-nav">
      <TopBar onBack eyebrow="Préparation course" />
      <h1 className="title">{activeGoal.name}</h1>
      <p className="text-2" style={{ marginTop: -10, marginBottom: 16 }}>
        {fmtLongDate(activeGoal.raceDate)} · {activeGoal.distanceKm} km {daysLeft > 0 ? `· J-${daysLeft}` : ''}
      </p>

      <div className="segmented" style={{ marginBottom: 14 }}>
        {(
          [
            ['prep', 'Préparation'],
            ['day', 'Jour J'],
            ['result', 'Résultat'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      {tab === 'prep' && (
        <>
          <div className="card hero row" style={{ gap: 18 }}>
            {ready?.score != null ? <Ring value={ready.score / 100} label={ready.score} sub="/100" /> : <Ring value={0} label="—" />}
            <div className="grow">
              <div className="eyebrow">Niveau de préparation</div>
              <div style={{ fontSize: 22, fontWeight: 720 }}>{ready?.label}</div>
              {strat.targetSec && <div className="small text-2">Estimation actuelle : {fmtDuration(strat.targetSec)}</div>}
            </div>
          </div>
          {ready && ready.components.length > 0 && (
            <div className="card kv" style={{ marginTop: 10 }}>
              {ready.components.map((c) => (
                <Fragment key={c.label}>
                  <span className="k">{c.label}</span>
                  <span className="v" style={{ color: c.ok === false ? 'var(--warn)' : c.ok ? 'var(--ok)' : undefined }}>
                    {c.value}
                  </span>
                </Fragment>
              ))}
            </div>
          )}

          <h2 className="section">Points à travailler</h2>
          <div className="card stack-sm">
            {ready?.focus.map((f) => (
              <div key={f} className="bullet small">
                <span className="ic tiny" style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>→</span>
                <span>{f}</span>
              </div>
            ))}
          </div>

          <h2 className="section">Séances importantes restantes</h2>
          <div className="stack">
            {keyLeft.length ? keyLeft.slice(0, 6).map((s) => (
              <div key={s.id}>
                <div className="tiny muted" style={{ margin: '0 4px 6px', fontWeight: 600 }}>{fmtRelativeDay(s.date)}</div>
                <SessionCard s={s} />
              </div>
            )) : <div className="card small muted">Plus de séance clé : place à la fraîcheur.</div>}
          </div>
          {taperStart && (
            <p className="small muted" style={{ margin: '12px 4px' }}>
              Affûtage à partir du {fmtLongDate(taperStart)} : volume réduit d’environ 25 % puis 50 % la semaine de course, pour arriver frais.
            </p>
          )}

          <h2 className="section">Évolution</h2>
          <div className="card stack">
            <div>
              <div className="small" style={{ fontWeight: 650 }}>Plus longue sortie (min)</div>
              {longPts.length >= 2 ? <LineChart points={longPts} label="Plus longue sortie" format={(v) => `${Math.round(v)}′`} color="var(--long)" /> : <p className="small muted">Données insuffisantes pour l’instant.</p>}
            </div>
            <div>
              <div className="small" style={{ fontWeight: 650 }}>Kilomètres par semaine</div>
              {kmPts.length >= 2 ? <LineChart points={kmPts} label="Km par semaine" format={(v) => fmtKm(v, 0)} color="var(--accent)" /> : <p className="small muted">Données insuffisantes pour l’instant.</p>}
            </div>
          </div>
        </>
      )}

      {tab === 'day' && (
        <>
          <div className="card hero stack">
            <div className="eyebrow">Stratégie</div>
            {strat.targetPace ? (
              <div className="row" style={{ gap: 20 }}>
                <div className="stat">
                  <div className="v num">{fmtPace(strat.targetPace)}</div>
                  <div className="l">allure cible /km</div>
                </div>
                <div className="stat">
                  <div className="v num">{fmtDuration(strat.targetSec)}</div>
                  <div className="l">chrono visé</div>
                </div>
              </div>
            ) : (
              <p className="small text-2">Fais le test de départ ou quelques séances avec distance pour que je calcule une allure cible.</p>
            )}
            {strat.runWalk && (
              <div className="badge accent" style={{ alignSelf: 'flex-start' }}>
                Course/marche : {strat.runWalk.run}′ / {strat.runWalk.walk}′
              </div>
            )}
            <div style={{ padding: '10px 12px', borderRadius: 12, background: 'color-mix(in srgb, var(--danger) 12%, transparent)', fontWeight: 650 }}>
              Ne pars pas trop vite. Les 2 premiers km doivent te sembler trop faciles.
            </div>
          </div>

          <h2 className="section">Allure</h2>
          <div className="card stack-sm">
            {strat.pacing.map((t) => (
              <p key={t} className="small">{t}</p>
            ))}
          </div>

          {strat.targetPace && (
            <>
              <h2 className="section">Kilomètre par kilomètre</h2>
              <div className="card tight">
                <table className="splits">
                  <thead>
                    <tr>
                      <th>Km</th>
                      <th>Allure</th>
                      <th>Cumul</th>
                      <th>Consigne</th>
                    </tr>
                  </thead>
                  <tbody>
                    {strat.splits.map((s) => (
                      <tr key={s.km}>
                        <td>{s.km}</td>
                        <td>{fmtPace(s.pace)}</td>
                        <td>{fmtDuration(s.cumulative)}</td>
                        <td className="muted" style={{ fontSize: 12 }}>{s.cue}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {(
            [
              ['Échauffement', strat.warmup],
              ['Hydratation & alimentation', strat.hydration],
              ['Gérer ton effort', strat.effort],
              ['Check-list', strat.checklist],
            ] as const
          ).map(([t, items]) => (
            <div key={t}>
              <h2 className="section">{t}</h2>
              <div className="card stack-sm">
                {items.map((x) => (
                  <div key={x} className="bullet small">
                    <span className="ic tiny" style={{ background: 'var(--surface-2)' }}>•</span>
                    <span>{x}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </>
      )}

      {tab === 'result' && (
        <>
          {daysLeft > 0 && !activeGoal.result && <div className="card small muted">La course est dans {daysLeft} jours. Reviens ici après pour enregistrer ton résultat et obtenir ton bilan.</div>}
          {(daysLeft <= 0 || activeGoal.result) && (
            <div className="card stack">
              <Field label="Temps officiel">
                <TimeInput value={time} onChange={setTime} placeholder="h:mm:ss" />
              </Field>
              <Field label="Comment t’es-tu senti ?">
                <input className="input" value={feeling} onChange={(e) => setFeeling(e.target.value)} placeholder="Départ trop rapide, bonne fin…" />
              </Field>
              <Field label="Commentaire">
                <textarea className="input" value={comment} onChange={(e) => setComment(e.target.value)} />
              </Field>
              <button className="btn primary" disabled={!time} onClick={() => time && recordRaceResult(time, feeling, comment)}>
                Enregistrer mon résultat
              </button>
            </div>
          )}
          {debrief && (
            <>
              <h2 className="section">Bilan</h2>
              <div className="card hero stack-sm">
                <div className="big-num" style={{ fontSize: 44 }}>{fmtDuration(activeGoal.result!.timeSec)}</div>
                {debrief.lines.map((l) => (
                  <p key={l} className="small">{l}</p>
                ))}
              </div>
              <h2 className="section">Et maintenant ?</h2>
              <div className="stack">
                {debrief.nextGoals.map((g) => (
                  <div key={g.name} className="card tap" onClick={() => confirm(`Créer l’objectif « ${g.name} » dans ${g.weeks} semaines ? Tu pourras ajuster la date ensuite.`) && newGoal(g.name, g.distanceKm, g.type, g.weeks)}>
                    <div style={{ fontWeight: 680 }}>{g.name}</div>
                    <div className="small muted">{g.why}</div>
                    <div className="tiny muted" style={{ marginTop: 4 }}>{g.weeks} semaines · {g.distanceKm} km</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

import { useState } from 'react';
import { useStore } from '../lib/store';
import type { Step } from '../lib/types';
import { addDays, DAY_SHORT, diffDays, fmtDayMonth, fmtRelativeDay, mondayOf, parseISODate, today, weekday } from '../lib/dates';
import { fmtKm, fmtMin } from '../lib/format';
import { isHard, SESSION_LABEL } from '../engine/workouts';
import { Empty, go, Sheet, TopBar, TYPE_COLOR } from '../components/ui';
import { IClock, IHeart, IMove, IRoute, IBolt } from '../components/Icons';

const INT_COLOR: Record<string, string> = {
  walk: 'var(--surface-3)',
  very_easy: 'color-mix(in srgb, var(--easy) 55%, var(--surface-3))',
  easy: 'var(--easy)',
  steady: '#c6e04a',
  threshold: 'var(--warn)',
  race: 'var(--quality)',
  interval: 'var(--danger)',
  strides: 'var(--quality)',
  strength: 'var(--strength)',
};

function dur(sec?: number) {
  if (!sec) return '';
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m} min ${String(s).padStart(2, '0')}` : `${m} min`;
}

function StepView({ st }: { st: Step }) {
  if (st.kind === 'repeat' && st.work && st.recovery) {
    return (
      <div className="repeat-box">
        <div className="row between">
          <b>{st.label}</b>
          <span className="badge num">{st.count}×</span>
        </div>
        <div className="stack-sm" style={{ marginTop: 10 }}>
          {Array.from({ length: st.count ?? 1 }, (_, i) => (
            <div key={i} className="row small" style={{ gap: 8 }}>
              <span className="num muted" style={{ width: 20 }}>{i + 1}.</span>
              <span className="dot" style={{ background: INT_COLOR[st.work!.intensity ?? 'easy'] }} />
              <span className="num" style={{ fontWeight: 650 }}>{dur(st.work!.durationSec)}</span>
              <span className="muted">{st.work!.label.toLowerCase()}</span>
              <span className="muted">→</span>
              <span className="num">{dur(st.recovery!.durationSec)}</span>
              <span className="muted">{st.recovery!.intensity === 'walk' ? 'récup (marche)' : 'récup (trot)'}</span>
            </div>
          ))}
        </div>
        <div className="small text-2" style={{ marginTop: 10, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
          <b>Effort :</b> {st.work.detail}
          <br />
          <b>Récupération :</b> {st.recovery.detail}
        </div>
      </div>
    );
  }
  return (
    <div className="step">
      <div className="bar" style={{ background: INT_COLOR[st.intensity ?? 'easy'] }} />
      <div className="grow">
        <div className="row between">
          <b>{st.label}</b>
          <span className="dur small">{dur(st.durationSec)}</span>
        </div>
        {st.detail && <div className="small text-2" style={{ marginTop: 2 }}>{st.detail}</div>}
      </div>
    </div>
  );
}

function stepSec(st: Step): number {
  if (st.kind === 'repeat') return (st.count ?? 1) * ((st.work?.durationSec ?? 0) + (st.recovery?.durationSec ?? 0));
  return st.durationSec ?? 0;
}

function flatten(steps: Step[]): { sec: number; intensity: string }[] {
  const out: { sec: number; intensity: string }[] = [];
  for (const s of steps) {
    if (s.kind === 'repeat') for (let i = 0; i < (s.count ?? 1); i++) out.push({ sec: s.work!.durationSec ?? 0, intensity: s.work!.intensity ?? 'easy' }, { sec: s.recovery!.durationSec ?? 0, intensity: s.recovery!.intensity ?? 'walk' });
    else out.push({ sec: s.durationSec ?? 0, intensity: s.intensity ?? 'easy' });
  }
  return out;
}

export default function SessionDetail({ id }: { id: string }) {
  const { data, move, postpone, makeEasy, showToast } = useStore();
  const s = data.plan?.sessions.find((x) => x.id === id);
  const [moveOpen, setMoveOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!s) return <div className="screen no-nav"><TopBar onBack /><Empty title="Séance introuvable" text="Le programme a peut-être été recalculé." action={<button className="btn" onClick={() => go('program')}>Programme</button>} /></div>;
  const w = s.workout;
  const ref = today();
  const activity = s.activityId ? data.activities.find((a) => a.id === s.activityId) : null;
  const all = [...w.warmup, ...w.main, ...w.cooldown];
  const flat = flatten(all);
  const total = flat.reduce((a, b) => a + b.sec, 0) || 1;
  const canAct = s.status === 'todo';
  const moveDays = Array.from({ length: 14 }, (_, i) => addDays(mondayOf(s.date), i)).filter((d) => d >= ref && d < (data.plan?.raceDate ?? '9999') && d !== s.date);

  return (
    <div className="screen no-nav">
      <TopBar onBack eyebrow={fmtRelativeDay(s.date)} />
      <div className="row" style={{ gap: 8, marginTop: 4 }}>
        <span className="badge" style={{ color: TYPE_COLOR[s.type] }}>
          <i className="dot" style={{ background: TYPE_COLOR[s.type] }} />
          {SESSION_LABEL[s.type]}
        </span>
        {s.key && <span className="badge accent">Séance clé</span>}
        {s.status === 'done' && <span className="badge ok">Terminée</span>}
        {s.status === 'missed' && <span className="badge warn">Manquée</span>}
        {s.status === 'skipped' && <span className="badge">Reportée</span>}
      </div>
      <h1 className="title" style={{ marginTop: 10 }}>{s.title}</h1>

      <div className="grid-3">
        <div className="card tight stat">
          <IClock size={18} className="muted" />
          <div className="v num" style={{ fontSize: 22 }}>{fmtMin(w.totalMin)}</div>
          <div className="l">durée totale</div>
        </div>
        <div className="card tight stat">
          <IRoute size={18} className="muted" />
          <div className="v num" style={{ fontSize: 22 }}>{w.distanceKm ? `~${fmtKm(w.distanceKm)}` : '—'}</div>
          <div className="l">km estimés</div>
        </div>
        <div className="card tight stat">
          <IBolt size={18} className="muted" />
          <div className="v num" style={{ fontSize: 22 }}>
            {w.rpe[0]}-{w.rpe[1]}
          </div>
          <div className="l">effort /10</div>
        </div>
      </div>

      {flat.length > 1 && (
        <div className="intensity-strip" style={{ marginTop: 14 }} aria-hidden>
          {flat.map((f, i) => (
            <div key={i} style={{ flex: f.sec / total, background: INT_COLOR[f.intensity] }} />
          ))}
        </div>
      )}

      <h2 className="section">Objectif</h2>
      <div className="card stack-sm">
        <p>{w.objective}</p>
        <div className="small text-2">
          <b>Intensité :</b> {w.intensityLabel}
        </div>
        {w.paceHint && (
          <div className="small text-2">
            <b>Allure :</b> {w.paceHint}
          </div>
        )}
        {w.hrHint && (
          <div className="small text-2 row" style={{ gap: 6 }}>
            <IHeart size={15} style={{ color: 'var(--hr)' }} /> <span>{w.hrHint}</span>
          </div>
        )}
      </div>

      {w.warmup.length > 0 && (
        <>
          <h2 className="section">
            Échauffement <span className="tiny muted num">{dur(w.warmup.reduce((a, b) => a + stepSec(b), 0))}</span>
          </h2>
          <div className="card tight steps">{w.warmup.map((st, i) => <StepView key={i} st={st} />)}</div>
        </>
      )}

      {w.main.length > 0 && (
        <>
          <h2 className="section">
            Corps de séance <span className="tiny muted num">{dur(w.main.reduce((a, b) => a + stepSec(b), 0))}</span>
          </h2>
          <div className="card tight steps">{w.main.map((st, i) => <StepView key={i} st={st} />)}</div>
        </>
      )}

      {w.exercises && (
        <>
          <h2 className="section">Exercices</h2>
          <div className="list">
            {w.exercises.map((e) => (
              <div key={e.name} className="list-item" style={{ cursor: 'default', alignItems: 'flex-start' }}>
                <div className="grow">
                  <div style={{ fontWeight: 650 }}>{e.name}</div>
                  <div className="small muted">{e.cue}</div>
                </div>
                <span className="badge num">{e.dose}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {w.cooldown.length > 0 && (
        <>
          <h2 className="section">
            Retour au calme <span className="tiny muted num">{dur(w.cooldown.reduce((a, b) => a + stepSec(b), 0))}</span>
          </h2>
          <div className="card tight steps">{w.cooldown.map((st, i) => <StepView key={i} st={st} />)}</div>
        </>
      )}

      <h2 className="section">Conseils</h2>
      <div className="card stack-sm">
        {w.tips.map((t) => (
          <div key={t} className="bullet small">
            <span className="ic tiny" style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>•</span>
            <span>{t}</span>
          </div>
        ))}
        {s.note && <div className="small muted">Note : {s.note}</div>}
      </div>

      {msg && <div className="card warn small" style={{ marginTop: 12 }}>{msg}</div>}

      <div className="footer-actions" style={{ flexDirection: 'column' }}>
        {activity ? (
          <button className="btn" onClick={() => go(`activity/${activity.id}`)}>Voir mon compte rendu</button>
        ) : (
          (s.status === 'todo' || s.status === 'missed') && diffDays(s.date, ref) <= 0 && (
            <button className="btn primary" onClick={() => go(`log/${s.id}`)}>J’ai fait cette séance</button>
          )
        )}
        {canAct && diffDays(s.date, ref) > 0 && (
          <button className="btn primary" onClick={() => go(`log/${s.id}`)}>Faite en avance ? Compte rendu</button>
        )}
        {canAct && s.type !== 'race' && (
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm grow" onClick={() => setMoveOpen(true)}>
              <IMove size={16} /> Déplacer
            </button>
            <button
              className="btn sm grow"
              onClick={async () => {
                const m = await postpone(s.id);
                setMsg(m);
              }}
            >
              Reporter
            </button>
            {isHard(s.type) && s.type !== 'long' && (
              <button className="btn sm grow" onClick={() => makeEasy(s.id)}>
                Alléger
              </button>
            )}
          </div>
        )}
      </div>

      <Sheet open={moveOpen} onClose={() => setMoveOpen(false)}>
        <h3>Déplacer la séance</h3>
        <p className="small muted" style={{ margin: '4px 0 14px' }}>
          Si une séance est déjà prévue ce jour-là, les deux sont échangées. Je te préviens si deux séances difficiles se suivent.
        </p>
        <div className="grid-3">
          {moveDays.map((d) => {
            const other = data.plan?.sessions.find((x) => x.date === d && x.status === 'todo' && x.type !== 'strength');
            return (
              <button
                key={d}
                className="choice"
                onClick={async () => {
                  const warnings = await move(s.id, d);
                  setMoveOpen(false);
                  if (warnings.length) setMsg(warnings.join(' '));
                  else showToast(`Séance déplacée au ${DAY_SHORT[weekday(d)].toLowerCase()} ${parseISODate(d).getDate()}`);
                }}
              >
                <div className="t">
                  {DAY_SHORT[weekday(d)]} {parseISODate(d).getDate()}
                </div>
                <div className="d">{other ? `⇄ ${SESSION_LABEL[other.type]}` : fmtDayMonth(d)}</div>
              </button>
            );
          })}
        </div>
      </Sheet>
    </div>
  );
}

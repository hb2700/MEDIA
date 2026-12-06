import { useMemo } from 'react';
import { useStore } from '../lib/store';
import { diffDays, fmtLongDate, fmtRelativeDay, today } from '../lib/dates';
import { fmtDuration, fmtKm, fmtMin } from '../lib/format';
import { loadStatus, weeklySummaries } from '../engine/load';
import { readiness } from '../engine/race';
import { SESSION_LABEL } from '../engine/workouts';
import { WeeklyBars } from '../components/Charts';
import { go, Ring, TYPE_COLOR } from '../components/ui';
import { IAlert, IChevron, IClock, IRoute } from '../components/Icons';

const FEEL_LABEL: Record<string, string> = { excellent: 'Excellentes', bon: 'Bonnes', moyen: 'Moyennes', difficile: 'Difficiles', tres_difficile: 'Très difficiles' };

export default function Home() {
  const { data, activeGoal, clearAlert } = useStore();
  const ref = today();
  const plan = data.plan;
  const sessions = plan?.sessions ?? [];
  const next = sessions.filter((s) => s.date >= ref && s.status === 'todo' && s.type !== 'strength').sort((a, b) => a.date.localeCompare(b.date))[0];
  const todayDone = sessions.find((s) => s.date === ref && s.status === 'done' && s.type !== 'strength');
  const todayStrength = sessions.find((s) => s.date === ref && s.type === 'strength' && s.status === 'todo');
  const runs = data.activities.filter((a) => a.sport === 'run');
  const needFeedback = data.activities.filter((a) => a.rpe == null && a.sport === 'run' && diffDays(ref, a.date) <= 7);
  const weeks = useMemo(() => weeklySummaries(data.activities, plan, 6, ref), [data.activities, plan, ref]);
  const load = useMemo(() => loadStatus(data.activities, ref), [data.activities, ref]);
  const ready = useMemo(() => (data.profile && activeGoal ? readiness(data.profile, activeGoal, plan, data.activities, ref) : null), [data.profile, activeGoal, plan, data.activities, ref]);
  const lastFeedback = data.activities.filter((a) => a.fatigue != null || a.feeling).sort((a, b) => b.date.localeCompare(a.date))[0];
  const daysLeft = activeGoal ? diffDays(activeGoal.raceDate, ref) : null;
  const curWeek = plan?.weeks.find((w) => diffDays(ref, w.start) >= 0 && diffDays(ref, w.start) < 7);
  const totalKm = runs.reduce((s, a) => s + (a.distanceKm ?? 0), 0);
  const totalSec = runs.reduce((s, a) => s + a.durationSec, 0);
  const decision = data.coach.decisions[0];
  const hello = new Date().getHours() < 18 ? 'Bonjour' : 'Bonsoir';

  return (
    <div className="screen">
      <div className="eyebrow" style={{ marginTop: 8 }}>{fmtLongDate(ref)}</div>
      <h1 className="title">
        {hello}
        {data.profile?.firstName ? ` ${data.profile.firstName}` : ''}
      </h1>

      {data.coach.alert && (
        <div className="card alert stack" style={{ marginBottom: 12 }}>
          <div className="row">
            <IAlert size={22} style={{ color: 'var(--danger)' }} />
            <div style={{ fontWeight: 700 }}>Course suspendue : douleur signalée</div>
          </div>
          <p className="small text-2">
            {data.coach.alert.location ? `Zone : ${data.coach.alert.location}. ` : ''}Pas d'effort de course tant que la douleur est présente. Si elle persiste plusieurs jours, augmente, ou te fait boiter : consulte un médecin ou un kinésithérapeute.
          </p>
          <button className="btn sm" onClick={() => clearAlert()}>
            Plus de douleur : reprendre progressivement
          </button>
        </div>
      )}

      {activeGoal && (
        <div className="card hero tap" onClick={() => go('race')}>
          <div className="row between" style={{ alignItems: 'flex-start' }}>
            <div className="grow">
              <div className="eyebrow">Objectif</div>
              <div style={{ fontSize: 21, fontWeight: 720, letterSpacing: '-0.02em', marginTop: 2 }}>{activeGoal.name}</div>
              <div className="small text-2">
                {fmtLongDate(activeGoal.raceDate)} · {activeGoal.distanceKm} km
              </div>
              {activeGoal.targetTimeSec && <div className="small muted">Chrono visé : {fmtDuration(activeGoal.targetTimeSec)}</div>}
            </div>
            {ready?.score != null ? <Ring value={ready.score / 100} size={74} stroke={7} label={ready.score} sub="prépa" /> : null}
          </div>
          <div className="row" style={{ marginTop: 16, alignItems: 'flex-end', gap: 14 }}>
            {daysLeft != null && daysLeft >= 0 ? (
              <>
                <div className="big-num">J-{daysLeft}</div>
                <div className="small muted" style={{ paddingBottom: 6 }}>
                  {curWeek ? `Semaine ${curWeek.index + 1}/${plan!.weeks.length} · ${curWeek.note}` : ''}
                </div>
              </>
            ) : (
              <div className="small text-2">{activeGoal.result ? `Résultat : ${fmtDuration(activeGoal.result.timeSec)}` : 'La course est passée : enregistre ton résultat.'}</div>
            )}
          </div>
        </div>
      )}

      {needFeedback.length > 0 && (
        <div className="card warn tap row" style={{ marginTop: 12 }} onClick={() => go(`activity/${needFeedback[0].id}`)}>
          <div className="grow">
            <div style={{ fontWeight: 650 }}>Ressenti à compléter</div>
            <div className="small text-2">
              {needFeedback.length} séance{needFeedback.length > 1 ? 's' : ''} importée{needFeedback.length > 1 ? 's' : ''} sans ressenti : j'en ai besoin pour adapter ton programme.
            </div>
          </div>
          <IChevron size={18} />
        </div>
      )}

      <h2 className="section">{todayDone ? 'Aujourd’hui' : 'Prochaine séance'}</h2>
      {todayDone && (
        <div className="card row" style={{ marginBottom: 10 }}>
          <span className="status-icon done">✓</span>
          <div className="grow">
            <div style={{ fontWeight: 650 }}>{todayDone.title} réalisée</div>
            <div className="small muted">Bien joué. Récupération : hydratation, sommeil.</div>
          </div>
        </div>
      )}
      {next ? (
        <div className="card tap" onClick={() => go(`session/${next.id}`)}>
          <div className="session-row">
            <div className="type-bar" style={{ background: TYPE_COLOR[next.type] }} />
            <div className="grow stack-sm">
              <div className="row between">
                <span className="eyebrow" style={{ color: 'var(--text-2)' }}>
                  {fmtRelativeDay(next.date)}
                </span>
                <span className="badge" style={{ color: TYPE_COLOR[next.type] }}>
                  {SESSION_LABEL[next.type]}
                </span>
              </div>
              <div style={{ fontSize: 20, fontWeight: 720, letterSpacing: '-0.02em' }}>{next.title}</div>
              <div className="row small text-2" style={{ gap: 14 }}>
                <span className="row" style={{ gap: 5 }}>
                  <IClock size={16} /> {fmtMin(next.workout.totalMin)}
                </span>
                {next.workout.distanceKm ? (
                  <span className="row" style={{ gap: 5 }}>
                    <IRoute size={16} /> ~{fmtKm(next.workout.distanceKm)} km
                  </span>
                ) : null}
                <span>RPE {next.workout.rpe[0]}-{next.workout.rpe[1]}/10</span>
              </div>
              <p className="small muted">{next.workout.objective}</p>
              <button className="btn primary sm" style={{ marginTop: 6, alignSelf: 'flex-start' }}>
                Voir ma séance
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="card muted small">Aucune séance à venir.</div>
      )}
      {todayStrength && (
        <div className="card tap row tight" style={{ marginTop: 10 }} onClick={() => go(`session/${todayStrength.id}`)}>
          <span className="dot" style={{ background: 'var(--strength)' }} />
          <div className="grow small">
            <b>Renforcement</b> aujourd’hui · {fmtMin(todayStrength.workout.totalMin)}
          </div>
          <IChevron size={16} />
        </div>
      )}

      <h2 className="section">Ma progression</h2>
      <div className="grid-3">
        <div className="card tight stat">
          <div className="v num">{sessions.filter((s) => s.status === 'done').length}</div>
          <div className="l">séances réalisées</div>
        </div>
        <div className="card tight stat">
          <div className="v num">
            {runs.length ? fmtKm(totalKm, 0) : '—'}
            <small>km</small>
          </div>
          <div className="l">parcourus</div>
        </div>
        <div className="card tight stat">
          <div className="v num">{runs.length ? fmtDuration(totalSec, { short: true }).replace(' min', '') : '—'}</div>
          <div className="l">{totalSec >= 3600 ? 'heures de course' : 'min de course'}</div>
        </div>
      </div>
      <div className="card" style={{ marginTop: 10 }}>
        <div className="row between" style={{ marginBottom: 8 }}>
          <div style={{ fontWeight: 650 }}>Volume hebdomadaire</div>
          <button className="chip-btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => go('progress')}>
            Détails
          </button>
        </div>
        <WeeklyBars weeks={weeks} />
      </div>

      <h2 className="section">État de forme</h2>
      <div className="card stack">
        <div className="kv">
          <span className="k">Fatigue déclarée</span>
          <span className="v">{lastFeedback?.fatigue != null ? `${lastFeedback.fatigue}/10 (${fmtRelativeDay(lastFeedback.date).toLowerCase()})` : '—'}</span>
          <span className="k">Dernières sensations</span>
          <span className="v">{lastFeedback?.feeling ? FEEL_LABEL[lastFeedback.feeling] : '—'}</span>
          <span className="k">Charge 7 jours</span>
          <span className="v">{load.acute ? `${load.acute} UA` : '—'}</span>
          <span className="k">Tendance de charge</span>
          <span className="v" style={{ color: load.level === 'very_high' ? 'var(--danger)' : load.level === 'high' ? 'var(--warn)' : undefined }}>
            {load.ratio != null ? `${load.label} (${load.ratio})` : load.label}
          </span>
        </div>
        {decision && (
          <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <div className="eyebrow" style={{ marginBottom: 4 }}>Le coach</div>
            <p className="small">{decision.message}</p>
          </div>
        )}
        {!decision && <p className="small muted">Fais ta première séance et ton compte rendu : je commencerai à analyser ta forme.</p>}
        <p className="tiny muted">Charge = durée × effort ressenti (UA). Tendance = 7 derniers jours vs moyenne des 4 dernières semaines.</p>
      </div>
    </div>
  );
}

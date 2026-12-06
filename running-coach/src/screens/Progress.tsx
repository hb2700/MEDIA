import { useMemo } from 'react';
import { useStore } from '../lib/store';
import type { Activity } from '../lib/types';
import { fmtDayMonth, fmtRelativeDay, today } from '../lib/dates';
import { fmtDuration, fmtKm, fmtPace } from '../lib/format';
import { weeklySummaries } from '../engine/load';
import { estimateFitness } from '../engine/fitness';
import { LineChart, paceFormat, WeeklyBars } from '../components/Charts';
import { Empty, go, TopBar } from '../components/ui';
import { IChevron, IPlus, IUpload } from '../components/Icons';


export function ActivityRow({ a }: { a: Activity }) {
  return (
    <button className="list-item" onClick={() => go(`activity/${a.id}`)}>
      <div className="grow">
        <div className="row" style={{ gap: 8 }}>
          <span style={{ fontWeight: 650 }}>{a.isRace ? '🏁 ' : ''}{a.title}</span>
          {a.rpe == null && a.sport === 'run' && <span className="badge warn">ressenti ?</span>}
          {a.pain && a.pain.level >= 3 && <span className="badge danger">douleur</span>}
        </div>
        <div className="small muted num">
          {fmtRelativeDay(a.date)} · {fmtDuration(a.durationSec, { short: true })}
          {a.distanceKm ? ` · ${fmtKm(a.distanceKm, 2)} km · ${fmtPace(a.durationSec / a.distanceKm)} /km` : ''}
          {a.avgHr ? ` · ${a.avgHr} bpm` : ''}
        </div>
      </div>
      {a.rpe != null && <span className="badge num">{a.rpe}/10</span>}
      <IChevron size={16} className="muted" />
    </button>
  );
}

export default function Progress() {
  const { data } = useStore();
  const ref = today();
  const weeks = useMemo(() => weeklySummaries(data.activities, data.plan, 8, ref), [data.activities, data.plan, ref]);
  const runs = data.activities.filter((a) => a.sport === 'run').sort((a, b) => b.startTime.localeCompare(a.startTime));
  const all = data.activities.slice().sort((a, b) => b.startTime.localeCompare(a.startTime));
  const f = data.profile ? estimateFitness(data.profile, data.activities, ref) : null;
  const pacePts = weeks.filter((w) => w.avgEasyPace).map((w) => ({ x: w.start, y: w.avgEasyPace! }));
  const longPts = weeks.filter((w) => w.longestMin > 0).map((w) => ({ x: w.start, y: w.longestMin }));
  const totalKm = runs.reduce((s, a) => s + (a.distanceKm ?? 0), 0);
  const totalSec = runs.reduce((s, a) => s + a.durationSec, 0);
  const avgPace = runs.filter((a) => a.distanceKm).length ? runs.filter((a) => a.distanceKm).reduce((s, a) => s + a.durationSec, 0) / runs.filter((a) => a.distanceKm).reduce((s, a) => s + a.distanceKm!, 0) : null;
  const plannedPast = data.plan?.sessions.filter((s) => s.date < ref && s.type !== 'strength' && !s.movedTo) ?? [];
  const adherence = plannedPast.length ? plannedPast.filter((s) => s.status === 'done').length / plannedPast.length : null;

  return (
    <div className="screen">
      <TopBar
        eyebrow="Progression"
        right={
          <div className="row" style={{ gap: 8 }}>
            <button className="icon-btn" aria-label="Importer" onClick={() => go('import')}>
              <IUpload size={18} />
            </button>
            <button className="icon-btn" aria-label="Ajouter une séance" onClick={() => go('log')}>
              <IPlus size={18} />
            </button>
          </div>
        }
      />
      <h1 className="title">Tes statistiques</h1>

      {runs.length === 0 ? (
        <Empty
          title="Aucune séance enregistrée"
          text="Fais ton compte rendu après chaque séance, ou importe tes activités Garmin (FIT, GPX, TCX, CSV)."
          action={
            <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
              <button className="btn sm primary" onClick={() => go('log')}>Saisir une séance</button>
              <button className="btn sm" onClick={() => go('import')}>Importer</button>
            </div>
          }
        />
      ) : (
        <>
          <div className="grid-2">
            <div className="card tight stat">
              <div className="v num">
                {fmtKm(totalKm, 1)}
                <small>km</small>
              </div>
              <div className="l">{runs.length} sorties</div>
            </div>
            <div className="card tight stat">
              <div className="v num">{fmtDuration(totalSec, { short: true })}</div>
              <div className="l">temps de course</div>
            </div>
            <div className="card tight stat">
              <div className="v num">
                {avgPace ? fmtPace(avgPace) : '—'}
                <small>/km</small>
              </div>
              <div className="l">allure moyenne</div>
            </div>
            <div className="card tight stat">
              <div className="v num">{adherence != null ? `${Math.round(adherence * 100)} %` : '—'}</div>
              <div className="l">assiduité au programme</div>
            </div>
          </div>

          <h2 className="section">Volume par semaine</h2>
          <div className="card">
            <WeeklyBars weeks={weeks} />
          </div>

          <h2 className="section">Endurance</h2>
          <div className="card">
            <div className="row between" style={{ marginBottom: 6 }}>
              <div style={{ fontWeight: 650 }}>Plus longue sortie / semaine</div>
              {f && <span className="badge">continu : {f.continuousMin} min</span>}
            </div>
            {longPts.length >= 2 ? <LineChart points={longPts} label="Plus longue sortie" format={(v) => `${Math.round(v)}′`} color="var(--long)" /> : <p className="small muted">Il faut au moins 2 semaines de données pour tracer la tendance.</p>}
          </div>

          <h2 className="section">Allure en endurance</h2>
          <div className="card">
            <p className="small muted" style={{ marginBottom: 6 }}>
              Moyenne des sorties faciles (effort ≤ 5/10). Plus bas = plus rapide pour le même effort.
            </p>
            {pacePts.length >= 2 ? <LineChart points={pacePts} label="Allure en endurance" invert format={paceFormat} color="var(--easy)" /> : <p className="small muted">Pas encore assez de sorties faciles avec distance sur des semaines différentes.</p>}
          </div>
        </>
      )}

      {all.length > 0 && (
        <>
          <h2 className="section">
            Historique
            <button onClick={() => go('log')}>+ Ajouter</button>
          </h2>
          <div className="list">
            {all.map((a) => (
              <ActivityRow key={a.id} a={a} />
            ))}
          </div>
          <p className="tiny muted" style={{ textAlign: 'center', marginTop: 10 }}>
            Depuis le {fmtDayMonth(all[all.length - 1].date)}
          </p>
        </>
      )}
    </div>
  );
}

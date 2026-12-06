import { useStore } from '../lib/store';
import { fmtLongDate } from '../lib/dates';
import { fmtDuration, fmtKm, fmtPace } from '../lib/format';
import { Empty, go, TopBar } from '../components/ui';
import { ITrash } from '../components/Icons';

const FEEL: Record<string, string> = { excellent: 'Excellentes', bon: 'Bonnes', moyen: 'Moyennes', difficile: 'Difficiles', tres_difficile: 'Très difficiles' };
const SRC: Record<string, string> = { manual: 'Saisie manuelle', fit: 'Fichier FIT', gpx: 'Fichier GPX', tcx: 'Fichier TCX', csv: 'Fichier CSV', garmin: 'Garmin Connect' };

export default function ActivityDetail({ id, fresh }: { id: string; fresh: boolean }) {
  const { data, deleteActivity } = useStore();
  const a = data.activities.find((x) => x.id === id);
  if (!a) return <div className="screen no-nav"><TopBar onBack /><Empty title="Séance introuvable" /></div>;
  const planned = a.plannedSessionId ? data.plan?.sessions.find((s) => s.id === a.plannedSessionId) : null;
  const pace = a.distanceKm ? a.durationSec / a.distanceKm : null;

  return (
    <div className="screen no-nav">
      <TopBar
        onBack={() => (fresh ? go('home') : history.back())}
        eyebrow={fmtLongDate(a.date)}
        right={
          <button
            className="icon-btn"
            aria-label="Supprimer"
            onClick={async () => {
              if (confirm('Supprimer cette séance ? Le programme sera recalculé.')) {
                await deleteActivity(a.id);
                go('progress');
              }
            }}
          >
            <ITrash size={18} />
          </button>
        }
      />
      <h1 className="title">{a.title}</h1>

      <div className="grid-3">
        <div className="card tight stat">
          <div className="v num" style={{ fontSize: 22 }}>{a.distanceKm ? fmtKm(a.distanceKm, 2) : '—'}</div>
          <div className="l">km</div>
        </div>
        <div className="card tight stat">
          <div className="v num" style={{ fontSize: 22 }}>{fmtDuration(a.durationSec)}</div>
          <div className="l">durée</div>
        </div>
        <div className="card tight stat">
          <div className="v num" style={{ fontSize: 22 }}>{pace ? fmtPace(pace) : '—'}</div>
          <div className="l">/km</div>
        </div>
      </div>

      {a.analysis && a.analysis.length > 0 && (
        <>
          <h2 className="section">Analyse du coach</h2>
          <div className="card hero stack-sm">
            {a.analysis.map((l, i) => (
              <p key={i} className={i === a.analysis!.length - 1 ? '' : 'small text-2'} style={i === a.analysis!.length - 1 ? { fontWeight: 600, marginTop: 6 } : undefined}>
                {l}
              </p>
            ))}
          </div>
        </>
      )}

      {a.rpe == null && (
        <div className="card warn" style={{ marginTop: 12 }}>
          <p className="small">Sans ton ressenti, je ne peux pas juger si la séance a été facile ou difficile pour toi.</p>
          <button className="btn sm primary" style={{ marginTop: 10 }} onClick={() => go(`log/edit/${a.id}`)}>
            Compléter mon ressenti
          </button>
        </div>
      )}

      <h2 className="section">Détails</h2>
      <div className="card kv">
        <span className="k">Source</span>
        <span className="v">{SRC[a.source]}</span>
        {planned && (
          <>
            <span className="k">Séance prévue</span>
            <span className="v">{planned.title}</span>
          </>
        )}
        <span className="k">FC moyenne / max</span>
        <span className="v">{a.avgHr || a.maxHr ? `${a.avgHr ?? '—'} / ${a.maxHr ?? '—'} bpm` : '—'}</span>
        {a.elevationGain ? (
          <>
            <span className="k">Dénivelé +</span>
            <span className="v">{Math.round(a.elevationGain)} m</span>
          </>
        ) : null}
        <span className="k">Difficulté</span>
        <span className="v">{a.rpe != null ? `${a.rpe}/10` : '—'}</span>
        <span className="k">Fatigue</span>
        <span className="v">{a.fatigue != null ? `${a.fatigue}/10` : '—'}</span>
        <span className="k">Sensations</span>
        <span className="v">{a.feeling ? FEEL[a.feeling] : '—'}</span>
        <span className="k">Marche imprévue</span>
        <span className="v">{a.walkBreaks == null ? '—' : a.walkBreaks ? 'oui' : 'non'}</span>
        <span className="k">Douleur</span>
        <span className="v" style={a.pain && a.pain.level >= 3 ? { color: 'var(--danger)' } : undefined}>
          {a.pain ? `${a.pain.level}/10${a.pain.location ? ` · ${a.pain.location}` : ''}` : 'aucune'}
        </span>
      </div>
      {a.comment && (
        <div className="card small text-2" style={{ marginTop: 10 }}>
          « {a.comment} »
        </div>
      )}

      <div className="footer-actions">
        <button className="btn" onClick={() => go(`log/edit/${a.id}`)}>
          Modifier
        </button>
        {fresh && (
          <button className="btn primary" onClick={() => go('home')}>
            Terminé
          </button>
        )}
      </div>
    </div>
  );
}

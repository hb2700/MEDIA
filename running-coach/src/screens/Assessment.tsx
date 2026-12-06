import { useMemo } from 'react';
import { useStore } from '../lib/store';
import { assessProfile } from '../engine/assessment';
import { fmtDuration, fmtPace } from '../lib/format';
import { fmtRelativeDay } from '../lib/dates';
import { go, Ring, TopBar } from '../components/ui';

export default function Assessment() {
  const { data, activeGoal } = useStore();
  const a = useMemo(() => (data.profile ? assessProfile(data.profile, activeGoal, data.availability, data.activities) : null), [data.profile, activeGoal, data.availability, data.activities]);
  if (!a || !data.profile) return null;
  const test = data.plan?.sessions.find((s) => s.type === 'test' && s.status === 'todo');
  const f = a.fitness;

  return (
    <div className="screen no-nav">
      <TopBar onBack={() => go('home')} eyebrow="Évaluation initiale" />
      <h1 className="title">Ton bilan</h1>

      <div className="card hero row" style={{ gap: 18 }}>
        <Ring value={a.enduranceScore / 100} label={a.enduranceScore} sub="endurance" />
        <div className="grow">
          <div className="eyebrow">Niveau estimé</div>
          <div style={{ fontSize: 26, fontWeight: 750, letterSpacing: '-0.02em' }}>{a.levelLabel}</div>
          <div className="small text-2">Endurance : {a.enduranceLabel.toLowerCase()}</div>
          {f.vdot && (
            <div className="tiny muted" style={{ marginTop: 4 }}>
              Indice VDOT ≈ {f.vdot.toFixed(1)} (fiabilité {f.vdotConfidence})
            </div>
          )}
        </div>
      </div>

      {a.needsTest && (
        <div className="card warn" style={{ marginTop: 12 }}>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow">
              <div style={{ fontWeight: 700 }}>Test de départ conseillé</div>
              <p className="small text-2" style={{ marginTop: 4 }}>
                {a.testReason} Ce n'est pas un test maximal : 20 min à allure de conversation.
              </p>
              {test && (
                <button className="btn sm primary" style={{ marginTop: 12 }} onClick={() => go(`session/${test.id}`)}>
                  Voir le test · {fmtRelativeDay(test.date).toLowerCase()}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <h2 className="section">Potentiel à court terme</h2>
      <div className="card stack">
        <p>{a.prediction.text}</p>
        {a.prediction.now && (
          <div className="grid-2">
            <div className="stat">
              <div className="v num">{fmtDuration(a.prediction.now[0])}</div>
              <div className="l">estimation actuelle (10 km)</div>
            </div>
            {a.prediction.atRace && (
              <div className="stat">
                <div className="v num" style={{ color: 'var(--accent-text)' }}>
                  {fmtDuration(a.prediction.atRace[0])}–{fmtDuration(a.prediction.atRace[1]).replace(/^0?/, '')}
                </div>
                <div className="l">fourchette réaliste le jour J</div>
              </div>
            )}
          </div>
        )}
        {a.goalCheck && (
          <div className={`small ${a.goalCheck.realistic === false ? '' : 'text-2'}`} style={a.goalCheck.realistic === false ? { color: 'var(--warn)' } : undefined}>
            {a.goalCheck.text}
          </div>
        )}
        {f.paces && (
          <div className="kv small">
            <span className="k">Allure facile</span>
            <span className="v">
              {fmtPace(f.paces.easy[0])}–{fmtPace(f.paces.easy[1])} /km
            </span>
            <span className="k">Allure seuil</span>
            <span className="v">{fmtPace(f.paces.threshold)} /km</span>
            <span className="k">Course continue</span>
            <span className="v">{f.continuousMin} min</span>
          </div>
        )}
      </div>

      <h2 className="section">Points forts</h2>
      <div className="card stack-sm">
        {a.strengths.map((s) => (
          <div key={s} className="bullet">
            <span className="ic" style={{ background: 'color-mix(in srgb, var(--ok) 18%, transparent)', color: 'var(--ok)' }}>
              +
            </span>
            <span>{s}</span>
          </div>
        ))}
      </div>

      <h2 className="section">À travailler</h2>
      <div className="card stack-sm">
        {a.improvements.map((s) => (
          <div key={s} className="bullet">
            <span className="ic" style={{ background: 'color-mix(in srgb, var(--warn) 18%, transparent)', color: 'var(--warn)' }}>
              →
            </span>
            <span>{s}</span>
          </div>
        ))}
      </div>

      <h2 className="section">Recommandations du coach</h2>
      <div className="card stack-sm">
        {a.recommendations.map((s, i) => (
          <div key={s} className="bullet">
            <span className="ic num tiny" style={{ background: 'var(--surface-2)' }}>
              {i + 1}
            </span>
            <span>{s}</span>
          </div>
        ))}
      </div>
      {a.missing.length > 0 && <p className="tiny muted" style={{ margin: '12px 4px' }}>Données manquantes : {a.missing.join(', ')}. Tu peux les compléter dans ton profil.</p>}

      <div className="footer-actions">
        <button className="btn primary" onClick={() => go('program')}>
          Voir mon programme
        </button>
      </div>
    </div>
  );
}

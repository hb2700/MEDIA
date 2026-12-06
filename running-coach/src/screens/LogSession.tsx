import { useState } from 'react';
import { useStore } from '../lib/store';
import type { Activity, Completion, Feeling, PainKind, Sport } from '../lib/types';
import { today, uid } from '../lib/dates';
import { fmtPace } from '../lib/format';
import { Field, go, NumberInput, Scale, Segmented, TopBar } from '../components/ui';
import { TimeInput } from './forms';

const FEELINGS: { v: Feeling; l: string }[] = [
  { v: 'excellent', l: 'Excellentes' },
  { v: 'bon', l: 'Bonnes' },
  { v: 'moyen', l: 'Moyennes' },
  { v: 'difficile', l: 'Difficiles' },
  { v: 'tres_difficile', l: 'Très dures' },
];

const fatigueColor = (v: number) => (v <= 3 ? 'var(--easy)' : v <= 6 ? 'var(--warn)' : 'var(--danger)');

/** Compte rendu : création (depuis une séance prévue ou libre) ou édition d'une activité existante. */
export default function LogSession({ sessionId, activityId }: { sessionId?: string; activityId?: string }) {
  const { data, logActivity, updateActivity } = useStore();
  const planned = sessionId ? data.plan?.sessions.find((s) => s.id === sessionId) ?? null : null;
  const existing = activityId ? data.activities.find((a) => a.id === activityId) ?? null : null;
  const isStrength = planned?.type === 'strength' || existing?.sport === 'strength';

  const [a, setA] = useState<Activity>(
    existing ?? {
      id: uid('a_'),
      source: 'manual',
      startTime: new Date().toISOString(),
      date: planned && planned.date <= today() ? planned.date : today(),
      sport: isStrength ? 'strength' : 'run',
      title: planned?.title ?? 'Course',
      distanceKm: null,
      durationSec: (planned?.workout.totalMin ?? 0) * 60,
      avgHr: null,
      maxHr: null,
      rpe: null,
      fatigue: null,
      feeling: null,
      pain: { level: 0, location: '', kind: 'aucune' },
      comment: '',
      walkBreaks: planned?.type === 'runwalk' ? true : null,
      completion: 'full',
      plannedSessionId: planned?.id ?? null,
      isTest: planned?.type === 'test',
      createdAt: new Date().toISOString(),
    },
  );
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Activity>) => setA({ ...a, ...p });
  const pain = a.pain ?? { level: 0, location: '', kind: 'aucune' as PainKind };
  const pace = a.distanceKm && a.durationSec ? a.durationSec / a.distanceKm : null;
  const valid = a.durationSec > 0 && a.rpe != null && a.fatigue != null;
  const fromFile = existing && existing.source !== 'manual';

  const save = async () => {
    setBusy(true);
    const clean: Activity = {
      ...a,
      startTime: a.startTime.slice(0, 10) === a.date ? a.startTime : new Date(a.date + 'T12:00:00').toISOString(),
      pain: pain.kind === 'aucune' || pain.level === 0 ? null : pain,
    };
    const saved = existing ? await updateActivity(clean) : await logActivity(clean);
    go(`activity/${saved.id}?new=1`);
  };

  return (
    <div className="screen no-nav">
      <TopBar onBack eyebrow={existing ? 'Modifier' : 'Compte rendu'} />
      <h1 className="title">{planned?.title ?? existing?.title ?? 'Nouvelle séance'}</h1>
      {fromFile && <p className="small muted" style={{ marginTop: -10, marginBottom: 14 }}>Données importées ({existing!.source.toUpperCase()}). Ajoute ton ressenti : c’est lui qui guide l’adaptation.</p>}

      <div className="stack">
        {!planned && !existing && (
          <Field label="Activité">
            <Segmented<Sport>
              value={a.sport}
              onChange={(v) => set({ sport: v, title: v === 'run' ? 'Course' : v === 'walk' ? 'Marche' : v === 'strength' ? 'Renforcement' : v === 'bike' ? 'Vélo' : 'Autre' })}
              options={[
                { v: 'run', l: 'Course' },
                { v: 'walk', l: 'Marche' },
                { v: 'strength', l: 'Renfo' },
                { v: 'bike', l: 'Vélo' },
                { v: 'other', l: 'Autre' },
              ]}
            />
          </Field>
        )}
        <div className="grid-2">
          <Field label="Date">
            <input className="input" type="date" max={today()} value={a.date} onChange={(e) => e.target.value && set({ date: e.target.value })} />
          </Field>
          <Field label="Durée totale">
            <TimeInput value={a.durationSec || null} onChange={(v) => set({ durationSec: v ?? 0 })} placeholder="45:00" />
          </Field>
        </div>
        {a.sport !== 'strength' && (
          <>
            <div className="grid-2">
              <Field label="Distance">
                <NumberInput value={a.distanceKm} onChange={(v) => set({ distanceKm: v })} unit="km" step={0.01} placeholder="—" />
              </Field>
              <Field label="Allure moyenne">
                <div className="input num" style={{ display: 'flex', alignItems: 'center', color: pace ? undefined : 'var(--muted)' }}>{pace ? `${fmtPace(pace)} /km` : 'calculée'}</div>
              </Field>
            </div>
            <div className="grid-2">
              <Field label="FC moyenne" hint="si disponible">
                <NumberInput value={a.avgHr} onChange={(v) => set({ avgHr: v })} unit="bpm" placeholder="—" />
              </Field>
              <Field label="FC max" hint="si disponible">
                <NumberInput value={a.maxHr} onChange={(v) => set({ maxHr: v })} unit="bpm" placeholder="—" />
              </Field>
            </div>
          </>
        )}

        {planned && (
          <Field label="As-tu fait la séance comme prévu ?">
            <Segmented<Completion>
              value={a.completion ?? 'full'}
              onChange={(v) => set({ completion: v })}
              options={[
                { v: 'full', l: 'Entièrement' },
                { v: 'partial', l: 'En partie' },
                { v: 'no', l: 'Abandon' },
              ]}
            />
          </Field>
        )}
        {a.sport === 'run' && (
          <Field label="As-tu dû marcher (hors pauses prévues) ?">
            <Segmented<string>
              value={a.walkBreaks == null ? '' : a.walkBreaks ? 'y' : 'n'}
              onChange={(v) => set({ walkBreaks: v === '' ? null : v === 'y' })}
              options={[
                { v: 'n', l: 'Non' },
                { v: 'y', l: 'Oui' },
                { v: '', l: '—' },
              ]}
            />
          </Field>
        )}

        <Field label={`Difficulté ressentie${a.rpe ? ` : ${a.rpe}/10` : ''}`} hint="1 = très facile · 5 = modéré · 8 = très dur · 10 = maximal">
          <Scale value={a.rpe} onChange={(v) => set({ rpe: v })} />
        </Field>
        <Field label={`Niveau de fatigue${a.fatigue ? ` : ${a.fatigue}/10` : ''}`} hint="Ta fatigue générale aujourd’hui (1 = en pleine forme, 10 = épuisé)">
          <Scale value={a.fatigue} onChange={(v) => set({ fatigue: v })} colorFn={fatigueColor} />
        </Field>
        <Field label="Sensations générales">
          <div className="row wrap" style={{ gap: 8 }}>
            {FEELINGS.map((f) => (
              <button key={f.v} type="button" className="chip-btn" style={a.feeling === f.v ? { background: 'var(--accent)', color: 'var(--accent-ink)', borderColor: 'transparent' } : undefined} onClick={() => set({ feeling: a.feeling === f.v ? null : f.v })}>
                {f.l}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Douleurs">
          <Segmented<PainKind>
            value={pain.kind}
            onChange={(v) => set({ pain: { ...pain, kind: v, level: v === 'aucune' ? 0 : Math.max(pain.level, v === 'gene' ? 2 : v === 'douleur' ? 4 : 6) } })}
            options={[
              { v: 'aucune', l: 'Aucune' },
              { v: 'gene', l: 'Gêne' },
              { v: 'douleur', l: 'Douleur' },
              { v: 'aigue', l: 'Vive' },
            ]}
          />
        </Field>
        {pain.kind !== 'aucune' && (
          <div className="card stack" style={{ borderColor: 'color-mix(in srgb, var(--danger) 35%, transparent)' }}>
            <Field label={`Intensité de la douleur : ${pain.level}/10`}>
              <Scale value={pain.level || null} onChange={(v) => set({ pain: { ...pain, level: v } })} colorFn={fatigueColor} />
            </Field>
            <Field label="Où ?">
              <input className="input" value={pain.location} onChange={(e) => set({ pain: { ...pain, location: e.target.value } })} placeholder="genou droit, mollet gauche, tendon d’Achille…" />
            </Field>
            <p className="tiny muted">Une douleur vive, importante ou qui revient suspend automatiquement les séances de course et je t’orienterai vers un avis médical.</p>
          </div>
        )}

        <Field label="Commentaire (facultatif)">
          <textarea className="input" value={a.comment} onChange={(e) => set({ comment: e.target.value })} placeholder="Météo, parcours, ce qui a été facile ou dur…" />
        </Field>
      </div>

      <div className="footer-actions">
        <button className="btn primary" disabled={!valid || busy} onClick={save}>
          {busy ? 'Analyse…' : !valid ? 'Durée, difficulté et fatigue requises' : 'Enregistrer et analyser'}
        </button>
      </div>
    </div>
  );
}

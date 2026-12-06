// Formulaires partagés entre le questionnaire initial et l'édition du profil.
import { useState } from 'react';
import type { Availability, Goal, GoalType, Profile, RunningSince, SelfLevel, Sex } from '../lib/types';
import { DAY_SHORT } from '../lib/dates';
import { fmtDuration, fmtPace, parseDuration, parsePace } from '../lib/format';
import { Choices, Field, NumberInput, Segmented, Switch } from '../components/ui';

export function TimeInput({ value, onChange, placeholder, kind = 'duration' }: { value: number | null; onChange: (v: number | null) => void; placeholder: string; kind?: 'duration' | 'pace' }) {
  const fmt = (v: number | null) => (v == null ? '' : kind === 'pace' ? fmtPace(v) : fmtDuration(v));
  const [txt, setTxt] = useState(fmt(value));
  const [err, setErr] = useState(false);
  return (
    <div className="input-unit">
      <input
        className="input num"
        inputMode="numeric"
        placeholder={placeholder}
        value={txt}
        style={err ? { borderColor: 'var(--danger)' } : undefined}
        onChange={(e) => {
          let t = e.target.value.replace(/[^0-9:]/g, '');
          // saisie rapide : "2830" → "28:30"
          if (/^\d{3,4}$/.test(t) && kind === 'duration') t = t.slice(0, -2) + ':' + t.slice(-2);
          if (/^\d{3}$/.test(t) && kind === 'pace') t = t.slice(0, 1) + ':' + t.slice(1);
          setTxt(t);
          if (!t) {
            setErr(false);
            return onChange(null);
          }
          const v = kind === 'pace' ? parsePace(t) : parseDuration(t);
          setErr(v == null);
          if (v != null) onChange(v);
        }}
      />
      <span className="unit">{kind === 'pace' ? '/km' : 'mm:ss'}</span>
    </div>
  );
}

export function PersonalForm({ p, set }: { p: Profile; set: (p: Profile) => void }) {
  return (
    <div className="stack">
      <Field label="Prénom (facultatif)">
        <input className="input" value={p.firstName} onChange={(e) => set({ ...p, firstName: e.target.value })} placeholder="Comment t'appeler ?" autoComplete="given-name" />
      </Field>
      <div className="grid-3">
        <Field label="Âge">
          <NumberInput value={p.age} onChange={(v) => set({ ...p, age: v })} unit="ans" placeholder="30" />
        </Field>
        <Field label="Taille">
          <NumberInput value={p.heightCm} onChange={(v) => set({ ...p, heightCm: v })} unit="cm" placeholder="175" />
        </Field>
        <Field label="Poids">
          <NumberInput value={p.weightKg} onChange={(v) => set({ ...p, weightKg: v })} unit="kg" step={0.1} placeholder="70" />
        </Field>
      </div>
      <Field label="Sexe (facultatif)">
        <Segmented<Sex>
          value={p.sex}
          onChange={(v) => set({ ...p, sex: v })}
          options={[
            { v: '', l: '—' },
            { v: 'homme', l: 'Homme' },
            { v: 'femme', l: 'Femme' },
            { v: 'autre', l: 'Autre' },
          ]}
        />
      </Field>
      <Field label="Blessures ou contraintes physiques" hint="Ex. : ancienne entorse cheville droite, genou sensible en descente… Laisse vide si rien.">
        <textarea className="input" value={p.constraints} onChange={(e) => set({ ...p, constraints: e.target.value })} placeholder="Aucune" />
      </Field>
    </div>
  );
}

const CONT_OPTIONS: { v: string; t: string; d: string; min: number | null }[] = [
  { v: 'u', t: 'Je ne sais pas', d: 'un test doux le dira', min: null },
  { v: '5', t: 'Moins de 10 min', d: 'je dois marcher souvent', min: 6 },
  { v: '15', t: '10 à 20 min', d: '', min: 15 },
  { v: '25', t: '20 à 30 min', d: '', min: 25 },
  { v: '40', t: '30 à 45 min', d: '', min: 38 },
  { v: '55', t: '45 min à 1 h', d: '', min: 52 },
  { v: '70', t: 'Plus d’1 h', d: '', min: 70 },
];

function contKey(min: number | null): string {
  if (min == null) return 'u';
  const best = CONT_OPTIONS.filter((o) => o.min != null).reduce((a, b) => (Math.abs(b.min! - min) < Math.abs(a.min! - min) ? b : a));
  return best.v;
}

export function LevelForm({ p, set }: { p: Profile; set: (p: Profile) => void }) {
  return (
    <div className="stack">
      <Field label="Ton niveau actuel en course à pied">
        <Choices<SelfLevel>
          value={p.selfLevel}
          onChange={(v) => set({ ...p, selfLevel: v })}
          options={[
            { v: 'debutant', t: 'Débutant', d: 'je commence ou reprends' },
            { v: 'intermediaire', t: 'Intermédiaire', d: 'je cours régulièrement' },
            { v: 'confirme', t: 'Confirmé', d: 'compétitions, entraînement structuré' },
          ]}
        />
      </Field>
      <Field label="Depuis combien de temps cours-tu ?">
        <Choices<RunningSince>
          value={p.runningSince}
          onChange={(v) => set({ ...p, runningSince: v })}
          options={[
            { v: 'jamais', t: 'Je débute' },
            { v: 'moins3mois', t: 'Moins de 3 mois' },
            { v: '3a12mois', t: '3 à 12 mois' },
            { v: '1a3ans', t: '1 à 3 ans' },
            { v: 'plus3ans', t: 'Plus de 3 ans' },
          ]}
        />
      </Field>
      <Field label="Séances de course actuellement par semaine">
        <Segmented<number>
          value={p.currentSessionsPerWeek}
          onChange={(v) => set({ ...p, currentSessionsPerWeek: v })}
          options={[0, 1, 2, 3, 4, 5].map((n) => ({ v: n, l: n === 5 ? '5+' : String(n) }))}
        />
      </Field>
      <Field label="Combien de temps peux-tu courir sans marcher ?">
        <Choices<string>
          value={contKey(p.continuousRunMin)}
          onChange={(v) => set({ ...p, continuousRunMin: CONT_OPTIONS.find((o) => o.v === v)!.min })}
          options={CONT_OPTIONS.map(({ v, t, d }) => ({ v, t, d }))}
        />
      </Field>
      <div className="grid-2">
        <Field label="Distance max récente">
          <NumberInput value={p.longestRecentKm} onChange={(v) => set({ ...p, longestRecentKm: v })} unit="km" step={0.1} placeholder="—" />
        </Field>
        <Field label="Allure moyenne">
          <TimeInput kind="pace" value={p.avgPaceSecPerKm} onChange={(v) => set({ ...p, avgPaceSecPerKm: v })} placeholder="6:30" />
        </Field>
      </div>
      <div className="grid-2">
        <Field label="Meilleur 5 km récent" hint="facultatif">
          <TimeInput value={p.best5kSec} onChange={(v) => set({ ...p, best5kSec: v })} placeholder="28:30" />
        </Field>
        <Field label="Meilleur 10 km récent" hint="facultatif">
          <TimeInput value={p.best10kSec} onChange={(v) => set({ ...p, best10kSec: v })} placeholder="59:00" />
        </Field>
      </div>
    </div>
  );
}

export function HeartForm({ p, set }: { p: Profile; set: (p: Profile) => void }) {
  return (
    <div className="stack">
      <div className="grid-2">
        <Field label="FC au repos" hint="le matin au réveil">
          <NumberInput value={p.hrRest} onChange={(v) => set({ ...p, hrRest: v })} unit="bpm" placeholder="—" />
        </Field>
        <Field label="FC maximale" hint="si tu la connais">
          <NumberInput value={p.hrMax} onChange={(v) => set({ ...p, hrMax: v })} unit="bpm" placeholder="—" />
        </Field>
      </div>
      <p className="small muted">
        Ta montre Garmin les affiche souvent (Connect → Statistiques de santé). Sans FC max mesurée, j'utiliserai une estimation basée sur ton âge, peu précise : les séances seront surtout guidées par les sensations.
      </p>
    </div>
  );
}

const SECONDARY = ['Courir sans marcher', 'Ne pas me blesser', 'Prendre du plaisir', 'Améliorer mon endurance', 'Perdre du poids', 'Être régulier'];

export function GoalForm({ g, set }: { g: Goal; set: (g: Goal) => void }) {
  return (
    <div className="stack">
      <Field label="Nom de l'objectif">
        <input className="input" value={g.name} onChange={(e) => set({ ...g, name: e.target.value })} />
      </Field>
      <Field label="Objectif principal">
        <Choices<GoalType>
          value={g.type}
          onChange={(v) => set({ ...g, type: v })}
          options={[
            { v: 'finish', t: 'Terminer', d: 'en bon état' },
            { v: 'time', t: 'Chrono précis', d: 'un temps cible' },
            { v: 'pr', t: 'Record', d: 'battre mon meilleur temps' },
          ]}
        />
      </Field>
      <div className="grid-2">
        <Field label="Date de la course">
          <input className="input" type="date" value={g.raceDate} onChange={(e) => e.target.value && set({ ...g, raceDate: e.target.value })} />
        </Field>
        <Field label="Distance">
          <NumberInput value={g.distanceKm} onChange={(v) => set({ ...g, distanceKm: v ?? 10 })} unit="km" step={0.1} />
        </Field>
      </div>
      <Field label="Chrono visé (facultatif)" hint="Je te dirai honnêtement s'il est réaliste.">
        <TimeInput value={g.targetTimeSec} onChange={(v) => set({ ...g, targetTimeSec: v })} placeholder="h:mm:ss ou mm:ss" />
      </Field>
      <Field label="Objectifs secondaires">
        <div className="row wrap" style={{ gap: 8 }}>
          {SECONDARY.map((s) => {
            const on = g.secondary.includes(s);
            return (
              <button key={s} type="button" className="chip-btn" style={on ? { background: 'var(--accent)', color: 'var(--accent-ink)', borderColor: 'transparent' } : undefined} onClick={() => set({ ...g, secondary: on ? g.secondary.filter((x) => x !== s) : [...g.secondary, s] })}>
                {s}
              </button>
            );
          })}
        </div>
      </Field>
    </div>
  );
}

export function AvailabilityForm({ av, set }: { av: Availability; set: (a: Availability) => void }) {
  const toggleDay = (d: number) => {
    const days = av.days.includes(d) ? av.days.filter((x) => x !== d) : [...av.days, d].sort();
    set({ ...av, days, longRunDay: av.longRunDay != null && !days.includes(av.longRunDay) ? null : av.longRunDay });
  };
  const tooFew = av.days.length < av.sessionsPerWeek;
  return (
    <div className="stack">
      <Field label="Séances de course par semaine">
        <Segmented<2 | 3 | 4>
          value={av.sessionsPerWeek}
          onChange={(v) => set({ ...av, sessionsPerWeek: v })}
          options={[
            { v: 2, l: '2 séances' },
            { v: 3, l: '3 séances' },
            { v: 4, l: '4 séances' },
          ]}
        />
      </Field>
      <Field label="Jours où tu peux courir" hint={tooFew ? <span style={{ color: 'var(--warn)' }}>Choisis au moins {av.sessionsPerWeek} jours (idéalement non consécutifs).</span> : 'Sélectionne plus de jours que de séances pour me laisser de la souplesse.'}>
        <div className="days">
          {DAY_SHORT.map((d, i) => (
            <button key={d} type="button" className={av.days.includes(i) ? 'on' : ''} onClick={() => toggleDay(i)}>
              {d}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Jour préféré pour la sortie longue">
        <div className="days">
          {DAY_SHORT.map((d, i) => (
            <button key={d} type="button" disabled={!av.days.includes(i)} style={!av.days.includes(i) ? { opacity: 0.3 } : undefined} className={av.longRunDay === i ? 'on' : ''} onClick={() => set({ ...av, longRunDay: av.longRunDay === i ? null : i })}>
              {d}
            </button>
          ))}
        </div>
      </Field>
      <div className="grid-2">
        <Field label="Durée max en semaine">
          <NumberInput value={av.maxSessionMin} onChange={(v) => set({ ...av, maxSessionMin: Math.max(20, v ?? 60) })} unit="min" />
        </Field>
        <Field label="Sortie longue max">
          <NumberInput value={av.maxLongRunMin} onChange={(v) => set({ ...av, maxLongRunMin: Math.max(30, v ?? 90) })} unit="min" />
        </Field>
      </div>
      <div className="card tight row between">
        <div>
          <div style={{ fontWeight: 650 }}>Renforcement musculaire</div>
          <div className="small muted">15-25 min à la maison, sans matériel</div>
        </div>
        <Switch checked={av.includeStrength} onChange={(v) => set({ ...av, includeStrength: v })} label="Renforcement" />
      </div>
    </div>
  );
}

export function emptyProfile(): Profile {
  const now = new Date().toISOString();
  return {
    firstName: '',
    age: null,
    heightCm: null,
    weightKg: null,
    sex: '',
    constraints: '',
    selfLevel: 'debutant',
    runningSince: 'moins3mois',
    currentSessionsPerWeek: 1,
    longestRecentKm: null,
    best5kSec: null,
    best10kSec: null,
    avgPaceSecPerKm: null,
    continuousRunMin: null,
    hrRest: null,
    hrMax: null,
    createdAt: now,
    updatedAt: now,
  };
}

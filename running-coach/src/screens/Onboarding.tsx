import { useState } from 'react';
import type { Availability, Goal } from '../lib/types';
import { useStore } from '../lib/store';
import { diffDays, today, uid } from '../lib/dates';
import { go } from '../components/ui';
import { IBack } from '../components/Icons';
import { AvailabilityForm, emptyProfile, GoalForm, HeartForm, LevelForm, PersonalForm } from './forms';

const STEPS = ['Bienvenue', 'Toi', 'Ton niveau', 'Cardio', 'Objectif', 'Disponibilités'];

export default function Onboarding() {
  const { completeOnboarding, data } = useStore();
  const [step, setStep] = useState(0);
  const [profile, setProfile] = useState(data.profile ?? emptyProfile());
  const [goal, setGoal] = useState<Goal>({
    id: uid('g_'),
    name: '10 km de janvier',
    type: 'finish',
    distanceKm: 10,
    raceDate: '2027-01-17',
    targetTimeSec: null,
    secondary: ['Ne pas me blesser'],
    status: 'active',
    createdAt: new Date().toISOString(),
  });
  const [av, setAv] = useState<Availability>(data.availability);
  const [busy, setBusy] = useState(false);

  const canNext = (() => {
    if (step === 1) return profile.age != null && profile.age >= 10 && profile.age <= 99;
    if (step === 4) return diffDays(goal.raceDate, today()) >= 7 && goal.distanceKm > 0;
    if (step === 5) return av.days.length >= av.sessionsPerWeek;
    return true;
  })();

  const finish = async () => {
    setBusy(true);
    await completeOnboarding(profile, goal, av);
    go('assessment');
  };

  return (
    <div className="screen no-nav">
      <div className="topbar">
        {step > 0 ? (
          <button className="icon-btn" aria-label="Retour" onClick={() => setStep(step - 1)}>
            <IBack size={20} />
          </button>
        ) : (
          <div style={{ width: 40 }} />
        )}
        <div className="grow" />
        <span className="tiny muted">{step > 0 ? `${step}/${STEPS.length - 1}` : ''}</span>
      </div>
      {step > 0 && (
        <div className="onb-progress">
          {STEPS.slice(1).map((_, i) => (
            <div key={i} className={i < step ? 'on' : ''} />
          ))}
        </div>
      )}

      {step === 0 && (
        <div style={{ paddingTop: '10vh' }}>
          <div className="eyebrow" style={{ color: 'var(--accent-text)' }}>Running Coach</div>
          <h1 className="title" style={{ fontSize: 40 }}>
            Ton coach running,
            <br />
            calibré sur toi.
          </h1>
          <p className="text-2" style={{ fontSize: 17 }}>
            Quelques questions pour comprendre ton niveau et ton objectif. Je construis ensuite un programme progressif, je l’ajuste après chaque séance et je te dis précisément quoi faire.
          </p>
          <div className="stack" style={{ marginTop: 28 }}>
            {[
              ['Priorité santé', 'arriver au départ en forme, sans blessure ni surcharge'],
              ['Honnête', 'des objectifs réalistes, pas de promesses intenables'],
              ['Privé', 'tes données restent sur ton téléphone'],
            ].map(([t, d]) => (
              <div key={t} className="bullet">
                <span className="ic" style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}>
                  ✓
                </span>
                <div>
                  <b>{t}</b> <span className="muted">— {d}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {step === 1 && (
        <>
          <h1 className="title">Parlons de toi</h1>
          <PersonalForm p={profile} set={setProfile} />
        </>
      )}
      {step === 2 && (
        <>
          <h1 className="title">Ton niveau aujourd’hui</h1>
          <p className="muted small" style={{ marginTop: -10, marginBottom: 16 }}>
            Réponds au mieux, sans enjoliver : un programme trop ambitieux est la première cause de blessure.
          </p>
          <LevelForm p={profile} set={setProfile} />
        </>
      )}
      {step === 3 && (
        <>
          <h1 className="title">Fréquence cardiaque</h1>
          <HeartForm p={profile} set={setProfile} />
        </>
      )}
      {step === 4 && (
        <>
          <h1 className="title">Ton objectif</h1>
          <GoalForm g={goal} set={setGoal} />
          {diffDays(goal.raceDate, today()) < 7 && <p className="small" style={{ color: 'var(--danger)', marginTop: 10 }}>La course doit être dans au moins 7 jours.</p>}
        </>
      )}
      {step === 5 && (
        <>
          <h1 className="title">Tes disponibilités</h1>
          <AvailabilityForm av={av} set={setAv} />
          <p className="small muted" style={{ marginTop: 12 }}>
            Tu pourras tout modifier à tout moment : le programme sera recalculé.
          </p>
        </>
      )}

      <div className="footer-actions">
        {step < STEPS.length - 1 ? (
          <button className="btn primary" disabled={!canNext} onClick={() => setStep(step + 1)}>
            {step === 0 ? 'Commencer' : 'Continuer'}
          </button>
        ) : (
          <button className="btn primary" disabled={!canNext || busy} onClick={finish}>
            {busy ? 'Analyse…' : 'Analyser mon profil'}
          </button>
        )}
      </div>
    </div>
  );
}

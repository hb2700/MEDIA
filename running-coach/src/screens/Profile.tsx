import { useRef, useState } from 'react';
import { useStore } from '../lib/store';
import type { Availability, Goal, Profile as P } from '../lib/types';
import { DAY_SHORT, fmtLongDate, today } from '../lib/dates';
import { exportJson } from '../lib/db';
import { fmtDuration } from '../lib/format';
import { estimateFitness, LEVEL_LABELS } from '../engine/fitness';
import { Field, go, Switch, TopBar } from '../components/ui';
import { IChevron, IDownload, IMoon, IShield, ISun, IUpload, IWatch } from '../components/Icons';
import { AvailabilityForm, GoalForm, HeartForm, LevelForm, PersonalForm } from './forms';

/** Écran Profil : vue d'ensemble + sous-pages d'édition (#/profile/<section>). */
export default function Profile({ section }: { section?: string }) {
  if (section === 'personal' || section === 'level' || section === 'cardio') return <EditProfile section={section} />;
  if (section === 'availability') return <EditAvailability />;
  if (section === 'goal') return <EditGoal />;
  if (section === 'settings') return <SettingsScreen />;
  return <Overview />;
}

function Row({ title, sub, onClick, icon }: { title: string; sub?: string; onClick: () => void; icon?: React.ReactNode }) {
  return (
    <button className="list-item" onClick={onClick}>
      {icon && <span className="ic">{icon}</span>}
      <div className="grow">
        <div style={{ fontWeight: 650 }}>{title}</div>
        {sub && <div className="small muted">{sub}</div>}
      </div>
      <IChevron size={16} className="muted" />
    </button>
  );
}

function Overview() {
  const { data, activeGoal, updateSettings } = useStore();
  const p = data.profile!;
  const av = data.availability;
  const f = estimateFitness(p, data.activities, today());
  return (
    <div className="screen">
      <TopBar eyebrow="Profil" />
      <h1 className="title">{p.firstName || 'Mon profil'}</h1>
      <p className="text-2" style={{ marginTop: -10, marginBottom: 16 }}>
        {LEVEL_LABELS[f.level]} {f.vdot ? `· VDOT ≈ ${f.vdot.toFixed(1)}` : ''}
      </p>

      <h2 className="section">Objectif</h2>
      <div className="list">
        <Row
          title={activeGoal?.name ?? 'Aucun objectif'}
          sub={activeGoal ? `${activeGoal.distanceKm} km · ${fmtLongDate(activeGoal.raceDate)}${activeGoal.targetTimeSec ? ` · visé ${fmtDuration(activeGoal.targetTimeSec)}` : ''}` : undefined}
          onClick={() => go('profile/goal')}
        />
        {activeGoal && <Row title="Préparation de course" sub="Jour J, allure, bilan" onClick={() => go('race')} />}
        <Row title="Bilan de niveau" sub="Niveau estimé, points forts, potentiel" onClick={() => go('assessment')} />
      </div>

      <h2 className="section">Disponibilités</h2>
      <div className="list">
        <Row
          title={`${av.sessionsPerWeek} séances / semaine`}
          sub={`${av.days.map((d) => DAY_SHORT[d]).join(', ')} · sortie longue ${av.longRunDay != null ? DAY_SHORT[av.longRunDay] : 'au choix'} · ${av.maxSessionMin} min max${av.includeStrength ? ' · renfo' : ''}`}
          onClick={() => go('profile/availability')}
        />
      </div>

      <h2 className="section">Mes informations</h2>
      <div className="list">
        <Row title="Informations personnelles" sub={[p.age && `${p.age} ans`, p.heightCm && `${p.heightCm} cm`, p.weightKg && `${p.weightKg} kg`].filter(Boolean).join(' · ') || 'à compléter'} onClick={() => go('profile/personal')} />
        <Row title="Niveau de course" sub={`Course continue : ${f.continuousMin} min${p.best5kSec ? ` · 5 km ${fmtDuration(p.best5kSec)}` : ''}`} onClick={() => go('profile/level')} />
        <Row title="Cardio" sub={`FC repos ${p.hrRest ?? "—"} · FC max ${p.hrMax ?? "—"}`} onClick={() => go('profile/cardio')} />
      </div>

      <h2 className="section">Données & connexions</h2>
      <div className="list">
        <Row icon={<IWatch size={18} />} title="Garmin" sub={data.settings.garminSync ? 'Synchronisation activée' : 'Non connecté · import de fichiers disponible'} onClick={() => go('garmin')} />
        <Row icon={<IUpload size={18} />} title="Importer des fichiers" sub="FIT, GPX, TCX, CSV" onClick={() => go('import')} />
        <Row icon={<IShield size={18} />} title="Réglages & sauvegarde" sub="Code d’accès, coach IA, export, réinitialisation" onClick={() => go('profile/settings')} />
      </div>

      <div className="card tight row between" style={{ marginTop: 14 }}>
        <div className="row" style={{ gap: 10 }}>
          {data.settings.theme === 'dark' ? <IMoon size={18} /> : <ISun size={18} />}
          <span style={{ fontWeight: 650 }}>Thème sombre</span>
        </div>
        <Switch checked={data.settings.theme === 'dark'} onChange={(v) => updateSettings({ theme: v ? 'dark' : 'light' })} label="Thème sombre" />
      </div>
      <p className="tiny muted" style={{ textAlign: 'center', marginTop: 18 }}>
        Tes données restent sur cet appareil. Pense à exporter une sauvegarde de temps en temps.
      </p>
    </div>
  );
}

function EditProfile({ section }: { section: 'personal' | 'level' | 'cardio' }) {
  const { data, updateProfile } = useStore();
  const [p, setP] = useState<P>(data.profile!);
  const [busy, setBusy] = useState(false);
  const title = section === 'personal' ? 'Informations personnelles' : section === 'level' ? 'Niveau de course' : 'Cardio';
  return (
    <div className="screen no-nav">
      <TopBar onBack eyebrow="Profil" />
      <h1 className="title">{title}</h1>
      {section === 'personal' && <PersonalForm p={p} set={setP} />}
      {section === 'level' && <LevelForm p={p} set={setP} />}
      {section === 'cardio' && <HeartForm p={p} set={setP} />}
      <div className="footer-actions">
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await updateProfile({ ...p, updatedAt: new Date().toISOString() });
            history.back();
          }}
        >
          Enregistrer et recalculer
        </button>
      </div>
    </div>
  );
}

function EditAvailability() {
  const { data, updateAvailability } = useStore();
  const [av, setAv] = useState<Availability>(data.availability);
  const [busy, setBusy] = useState(false);
  const valid = av.days.length >= av.sessionsPerWeek;
  return (
    <div className="screen no-nav">
      <TopBar onBack eyebrow="Profil" />
      <h1 className="title">Disponibilités</h1>
      <p className="small text-2" style={{ marginTop: -10, marginBottom: 14 }}>
        Les séances déjà faites sont conservées. Le reste du programme est recalculé en gardant une progression sans à-coup.
      </p>
      <AvailabilityForm av={av} set={setAv} />
      <div className="footer-actions">
        <button
          className="btn primary"
          disabled={!valid || busy}
          onClick={async () => {
            setBusy(true);
            await updateAvailability(av);
            go('program');
          }}
        >
          Recalculer mon programme
        </button>
      </div>
    </div>
  );
}

function EditGoal() {
  const { activeGoal, updateGoal } = useStore();
  const [g, setG] = useState<Goal | null>(activeGoal);
  const [busy, setBusy] = useState(false);
  if (!g) return null;
  const tooSoon = g.raceDate <= today();
  return (
    <div className="screen no-nav">
      <TopBar onBack eyebrow="Objectif" />
      <h1 className="title">Mon objectif</h1>
      <GoalForm g={g} set={setG} />
      <div className="footer-actions">
        <button
          className="btn primary"
          disabled={busy || tooSoon || !g.name.trim()}
          onClick={async () => {
            setBusy(true);
            await updateGoal(g);
            go('program');
          }}
        >
          {tooSoon ? 'La date doit être dans le futur' : 'Enregistrer et recalculer'}
        </button>
      </div>
    </div>
  );
}

function SettingsScreen() {
  const { data, updateSettings, restoreBackup, resetAll, showToast } = useStore();
  const [code, setCode] = useState(data.settings.appCode);
  const fileRef = useRef<HTMLInputElement>(null);

  const download = () => {
    const blob = new Blob([exportJson(data)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const el = document.createElement('a');
    el.href = url;
    el.download = `running-coach-${today()}.json`;
    el.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="screen no-nav">
      <TopBar onBack eyebrow="Profil" />
      <h1 className="title">Réglages</h1>

      <h2 className="section">Fonctions serveur</h2>
      <div className="card stack">
        <Field label="Code d’accès de l’application" hint="Le code que tu as défini dans APP_ACCESS_CODE sur Vercel. Il protège la synchronisation Garmin et le coach IA. Ce n’est pas ton mot de passe Garmin.">
          <input className="input" type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} placeholder="code d’accès" />
        </Field>
        <button
          className="btn sm"
          disabled={code === data.settings.appCode}
          onClick={async () => {
            await updateSettings({ appCode: code.trim() });
            showToast('Code enregistré');
          }}
        >
          Enregistrer le code
        </button>
      </div>

      <h2 className="section">Coach IA (facultatif)</h2>
      <div className="card stack-sm">
        <div className="row between">
          <div className="grow">
            <div style={{ fontWeight: 650 }}>Utiliser le coach IA</div>
            <div className="small muted">Reformule les réponses avec Claude. Le programme reste calculé par les règles sportives. Nécessite ANTHROPIC_API_KEY côté serveur.</div>
          </div>
          <Switch checked={data.settings.useAiCoach} onChange={(v) => updateSettings({ useAiCoach: v })} label="Coach IA" />
        </div>
        {data.settings.useAiCoach && !data.settings.appCode && <p className="small" style={{ color: 'var(--warn)' }}>Renseigne d’abord le code d’accès ci-dessus.</p>}
        <button className="btn sm" onClick={() => go('garmin')}>Vérifier l’état du serveur</button>
      </div>

      <h2 className="section">Sauvegarde</h2>
      <div className="card stack-sm">
        <p className="small text-2">Toutes tes données sont stockées sur cet appareil (IndexedDB). Exporte une sauvegarde pour les conserver ou les transférer.</p>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm grow" onClick={download}>
            <IDownload size={16} /> Exporter
          </button>
          <button className="btn sm grow" onClick={() => fileRef.current?.click()}>
            <IUpload size={16} /> Restaurer
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if (!confirm('Remplacer toutes les données actuelles par cette sauvegarde ?')) return;
            try {
              await restoreBackup(await file.text());
              showToast('Sauvegarde restaurée');
              go('home');
            } catch (err) {
              alert(`Sauvegarde invalide : ${(err as Error).message}`);
            }
          }}
        />
      </div>

      <h2 className="section">Zone sensible</h2>
      <div className="card">
        <button
          className="btn sm"
          style={{ color: 'var(--danger)', width: '100%' }}
          onClick={async () => {
            if (confirm('Effacer définitivement toutes les données de cet appareil ?') && confirm('Vraiment ? Cette action est irréversible.')) {
              await resetAll();
              go('onboarding');
            }
          }}
        >
          Tout effacer
        </button>
      </div>
    </div>
  );
}

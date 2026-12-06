import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { api, type GarminStatus, type ServerStatus } from '../lib/api';
import { fmtLongDate } from '../lib/dates';
import { go, Switch, TopBar } from '../components/ui';
import { IRefresh } from '../components/Icons';

type State = { loading: boolean; server: ServerStatus | null; garmin: GarminStatus | null; error: string | null };

function Dot({ ok, label }: { ok: boolean | null; label: string }) {
  const c = ok == null ? 'var(--muted)' : ok ? 'var(--ok)' : 'var(--danger)';
  return (
    <div className="row" style={{ gap: 10 }}>
      <span style={{ width: 9, height: 9, borderRadius: 9, background: c, flex: 'none' }} />
      <span className="small">{label}</span>
    </div>
  );
}

export default function Garmin() {
  const { data, updateSettings, syncGarmin, showToast } = useStore();
  const code = data.settings.appCode;
  const [st, setSt] = useState<State>({ loading: false, server: null, garmin: null, error: null });
  const [syncing, setSyncing] = useState(false);

  const check = useCallback(async () => {
    if (!code) return setSt({ loading: false, server: null, garmin: null, error: null });
    setSt((s) => ({ ...s, loading: true, error: null }));
    try {
      const server = await api.status(code);
      let garmin: GarminStatus | null = null;
      if (server.authorized && server.garmin.configured) garmin = await api.garminStatus(code);
      setSt({ loading: false, server, garmin, error: null });
    } catch (e) {
      setSt({ loading: false, server: null, garmin: null, error: (e as Error).message });
    }
  }, [code]);

  useEffect(() => {
    check();
  }, [check]);

  const connected = !!st.garmin?.connected;
  const canSync = connected && data.settings.garminSync;

  const sync = async () => {
    setSyncing(true);
    try {
      const r = await syncGarmin(30);
      showToast(r.added ? `${r.added} activité(s) ajoutée(s)` : 'Déjà à jour');
    } catch (e) {
      showToast(`Échec : ${(e as Error).message}`);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="screen no-nav">
      <TopBar onBack eyebrow="Connexion" />
      <h1 className="title">Garmin</h1>

      <div className="card stack-sm">
        <div className="row between">
          <div style={{ fontWeight: 700 }}>État de la connexion</div>
          <button className="icon-btn" aria-label="Actualiser" onClick={check} disabled={st.loading}>
            <IRefresh size={18} />
          </button>
        </div>
        {!code ? (
          <Dot ok={null} label="Code d’accès non renseigné (Profil → Réglages)" />
        ) : st.loading ? (
          <Dot ok={null} label="Vérification…" />
        ) : st.error ? (
          <Dot ok={false} label={`Serveur : ${st.error}`} />
        ) : st.server ? (
          <>
            <Dot ok={st.server.authorized} label={st.server.authorized ? 'Serveur joignable, code d’accès valide' : st.server.appCodeConfigured ? 'Code d’accès refusé' : 'APP_ACCESS_CODE non configuré sur le serveur'} />
            {st.server.authorized && <Dot ok={st.server.garmin.configured} label={st.server.garmin.configured ? 'Clé API Garmin configurée côté serveur' : 'Clé API Garmin absente (GARMIN_PERSONAL_API_KEY)'} />}
            {st.garmin && <Dot ok={st.garmin.connected} label={st.garmin.connected ? 'Garmin Connect : connecté' : `Garmin Connect : échec${st.garmin.error ? ` (${st.garmin.error})` : ''}`} />}
            {st.server.authorized && <Dot ok={st.server.ai.configured ? true : null} label={st.server.ai.configured ? `Coach IA disponible` : 'Coach IA non configuré (facultatif)'} />}
          </>
        ) : null}
        {data.settings.garminLastSync && <p className="tiny muted">Dernière synchronisation : {fmtLongDate(data.settings.garminLastSync.slice(0, 10))} à {new Date(data.settings.garminLastSync).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</p>}
      </div>

      {connected && (
        <div className="card stack" style={{ marginTop: 10 }}>
          <div className="row between">
            <div className="grow">
              <div style={{ fontWeight: 650 }}>Synchronisation</div>
              <div className="small muted">Récupère tes 30 dernières activités (lecture seule).</div>
            </div>
            <Switch checked={data.settings.garminSync} onChange={(v) => updateSettings({ garminSync: v })} label="Synchronisation Garmin" />
          </div>
          <button className="btn primary" disabled={!canSync || syncing} onClick={sync}>
            {syncing ? 'Synchronisation…' : 'Synchroniser maintenant'}
          </button>
          {!data.settings.garminSync && <p className="tiny muted">Synchronisation désactivée dans l’application. Pour révoquer complètement l’accès, supprime la clé dans Garmin Connect (voir ci-dessous).</p>}
        </div>
      )}

      <h2 className="section">Mise en place (une seule fois)</h2>
      <div className="card stack-sm small text-2">
        <p>La connexion utilise l’API personnelle officielle de Garmin. <b>Ton mot de passe Garmin n’est jamais demandé ni stocké.</b></p>
        <p>1. Sur ordinateur, ouvre Garmin Connect → paramètres du compte → <b>API personnelle</b>, et génère une clé (choisis une durée de validité : de 30 jours à 1 an).</p>
        <p>2. Dans Vercel → ton projet → Settings → Environment Variables, ajoute <code>GARMIN_PERSONAL_API_KEY</code> (la clé) et <code>APP_ACCESS_CODE</code> (un code de ton choix, long). Redéploie.</p>
        <p>3. Dans l’app : Profil → Réglages → saisis le même code d’accès.</p>
        <p>La clé reste sur le serveur (variable chiffrée). Le serveur l’échange contre un jeton valable 24 h, renouvelé automatiquement. Le navigateur ne voit ni la clé ni le jeton.</p>
        <p><b>Déconnecter Garmin</b> : désactive la synchronisation ci-dessus, puis supprime la clé dans Garmin Connect et la variable dans Vercel. À l’expiration de la clé, génère-en une nouvelle et remplace la variable.</p>
      </div>

      <h2 className="section">Sans serveur ?</h2>
      <div className="card small text-2">
        <p>L’import de fichiers fonctionne toujours, sans configuration.</p>
        <button className="btn sm" style={{ marginTop: 10 }} onClick={() => go('import')}>
          Importer FIT / GPX / TCX / CSV
        </button>
      </div>
    </div>
  );
}

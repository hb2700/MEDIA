import { useRef, useState } from 'react';
import { useStore } from '../lib/store';
import type { ImportResult } from '../importers';
import { go, TopBar } from '../components/ui';
import { IUpload } from '../components/Icons';
import { ActivityRow } from './Progress';

export default function Import() {
  const { importActivityFiles } = useStore();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ImportResult | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const run = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    setRes(null);
    try {
      setRes(await importActivityFiles(files));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen no-nav">
      <TopBar onBack eyebrow="Importer" />
      <h1 className="title">Importer des activités</h1>
      <p className="small text-2" style={{ marginTop: -10, marginBottom: 14 }}>
        Fichiers FIT (montre Garmin), GPX, TCX ou CSV (export Garmin Connect). Les doublons sont détectés automatiquement.
      </p>

      <div
        className="card"
        style={{ borderStyle: 'dashed', borderColor: drag ? 'var(--accent)' : undefined, textAlign: 'center', padding: '28px 16px', cursor: 'pointer' }}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          run(Array.from(e.dataTransfer.files));
        }}
      >
        <IUpload size={28} />
        <div style={{ fontWeight: 680, marginTop: 8 }}>{busy ? 'Lecture des fichiers…' : 'Choisir des fichiers'}</div>
        <div className="small muted">.fit · .gpx · .tcx · .csv — plusieurs à la fois possible</div>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept=".fit,.gpx,.tcx,.csv,application/gpx+xml,application/vnd.garmin.tcx+xml,text/csv,application/octet-stream"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            run(files);
          }}
        />
      </div>

      {res && (
        <>
          <h2 className="section">Résultat</h2>
          <div className="grid-3">
            <div className="card tight stat">
              <div className="v num">{res.added.length}</div>
              <div className="l">ajoutée(s)</div>
            </div>
            <div className="card tight stat">
              <div className="v num">{res.duplicates}</div>
              <div className="l">doublon(s)</div>
            </div>
            <div className="card tight stat">
              <div className="v num">{res.errors.length}</div>
              <div className="l">erreur(s)</div>
            </div>
          </div>
          {res.errors.length > 0 && (
            <div className="card warn stack-sm" style={{ marginTop: 10 }}>
              {res.errors.map((e, i) => (
                <p key={i} className="small">{e}</p>
              ))}
            </div>
          )}
          {res.skipped > 0 && <p className="small muted" style={{ margin: '10px 4px' }}>{res.skipped} ligne(s) ignorée(s) (données incomplètes).</p>}
          {res.added.length > 0 && (
            <>
              <p className="small text-2" style={{ margin: '12px 4px' }}>
                Les fichiers ne contiennent pas ton ressenti : ouvre chaque séance pour ajouter difficulté et fatigue, c’est ce qui guide l’adaptation du programme.
              </p>
              <div className="list">
                {res.added.map((a) => (
                  <ActivityRow key={a.id} a={a} />
                ))}
              </div>
            </>
          )}
        </>
      )}

      <h2 className="section">Comment exporter depuis Garmin ?</h2>
      <div className="card stack-sm small text-2">
        <p><b>Une activité (FIT)</b> : Garmin Connect sur ordinateur → ouvre l’activité → icône engrenage → « Exporter le fichier original » (zip contenant le .fit). Sur iPhone, dézippe-le dans l’app Fichiers puis choisis le .fit ici.</p>
        <p><b>GPX / TCX</b> : même menu → « Exporter au format GPX » ou « TCX ».</p>
        <p><b>Plusieurs activités (CSV)</b> : Garmin Connect → Activités → « Exporter en CSV ». Pas de FC détaillée, mais distance, durée et FC moyenne/max.</p>
        <button className="btn sm" style={{ alignSelf: 'flex-start', marginTop: 4 }} onClick={() => go('garmin')}>
          Synchronisation automatique Garmin
        </button>
      </div>
    </div>
  );
}

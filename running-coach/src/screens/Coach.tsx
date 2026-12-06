import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import type { ChatAction } from '../lib/types';
import { go } from '../components/ui';
import { ISend, ISpark } from '../components/Icons';

const SUGGESTIONS = [
  'Je suis fatigué aujourd’hui, dois-je courir ?',
  'Est-ce que je peux remplacer ma séance de demain ?',
  'J’ai eu du mal à terminer mon dernier entraînement',
  'Est-ce que je progresse suffisamment ?',
  'Puis-je augmenter mon allure ?',
  'Combien de km dois-je courir avant la course ?',
];

export default function Coach() {
  const { data, sendChat, makeEasy, postpone, restDay, reportPain, clearChat, showToast } = useStore();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [painLoc, setPainLoc] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const done = useRef(new Set<string>());

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [data.chat.length, busy]);

  const send = async (t: string) => {
    const msg = t.trim();
    if (!msg || busy) return;
    setText('');
    setBusy(true);
    try {
      await sendChat(msg);
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (key: string, a: ChatAction) => {
    if (a.type === 'open') return go(a.route);
    if (done.current.has(key)) return;
    done.current.add(key);
    if (a.type === 'easy') await makeEasy(a.sessionId);
    if (a.type === 'postpone') showToast(await postpone(a.sessionId));
    if (a.type === 'rest') showToast(await restDay(a.sessionId));
    if (a.type === 'report_pain') setPainLoc('');
  };

  return (
    <div className="screen">
      <div className="topbar">
        <div className="grow">
          <div className="eyebrow">Coach</div>
          <div className="row" style={{ gap: 6 }}>
            <span style={{ fontWeight: 700, fontSize: 17 }}>Ton coach</span>
            <span className="badge" style={{ fontSize: 11 }}>
              {data.settings.useAiCoach ? (
                <>
                  <ISpark size={12} /> IA + règles
                </>
              ) : (
                'règles sportives · hors ligne'
              )}
            </span>
          </div>
        </div>
        {data.chat.length > 0 && (
          <button className="chip-btn" style={{ fontSize: 12, padding: '6px 10px' }} onClick={() => confirm('Effacer la conversation ?') && clearChat()}>
            Effacer
          </button>
        )}
      </div>

      <div className="chat" style={{ marginTop: 8 }}>
        {data.chat.length === 0 && (
          <div className="bubble coach">
            {`Salut${data.profile?.firstName ? ' ' + data.profile.firstName : ''} ! J'ai accès à ton profil, ton programme et ton historique.\n\nPose-moi tes questions : je te réponds à partir de tes données réelles, honnêtement. Je ne remplace pas un médecin : en cas de douleur, je t'orienterai vers un avis médical.`}
          </div>
        )}
        {data.chat.map((m) => (
          <div key={m.id} style={{ display: 'flex', flexDirection: 'column', alignItems: m.role === 'user' ? 'flex-end' : 'flex-start', gap: 6 }}>
            <div className={`bubble ${m.role}`}>{m.text}</div>
            {m.actions && m.actions.length > 0 && (
              <div className="row wrap" style={{ gap: 6, maxWidth: '90%' }}>
                {m.actions.map((a, i) => (
                  <button key={i} className="chip-btn" style={{ fontSize: 13 }} onClick={() => runAction(`${m.id}-${i}`, a)}>
                    {a.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="bubble coach muted">…</div>}
        <div ref={endRef} />
      </div>

      {painLoc != null && (
        <div className="card alert stack" style={{ position: 'fixed', left: 14, right: 14, bottom: 'calc(var(--nav-h) + var(--safe-b) + 140px)', zIndex: 16, maxWidth: 532, margin: '0 auto' }}>
          <b>Où as-tu mal ?</b>
          <input className="input" autoFocus value={painLoc} onChange={(e) => setPainLoc(e.target.value)} placeholder="genou droit, tibia…" />
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm grow" onClick={() => setPainLoc(null)}>
              Annuler
            </button>
            <button
              className="btn sm primary grow"
              onClick={async () => {
                await reportPain(painLoc);
                setPainLoc(null);
                showToast('Course suspendue 7 jours');
              }}
            >
              Suspendre la course
            </button>
          </div>
        </div>
      )}

      <div className="composer">
        <div style={{ maxWidth: 560, margin: '0 auto' }}>
          {data.chat.length < 4 && (
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="chip-btn" style={{ fontSize: 13 }} onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="inner">
          <textarea
            rows={1}
            value={text}
            placeholder="Écris à ton coach…"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send(text);
              }
            }}
          />
          <button className="send-btn" aria-label="Envoyer" disabled={!text.trim() || busy} onClick={() => send(text)}>
            <ISend size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}

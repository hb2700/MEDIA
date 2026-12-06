import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { clearAll, DEFAULT_DATA, exportJson, loadAll, parseBackup, saveAll, saveKeys } from './db';
import type { AppData } from './types';

describe('persistance IndexedDB', () => {
  it('sauvegarde, relit, exporte et restaure', async () => {
    await clearAll();
    expect((await loadAll()).profile).toBeNull();
    const d: AppData = { ...DEFAULT_DATA, settings: { ...DEFAULT_DATA.settings, appCode: 'secret-code', onboarded: true }, chat: [{ id: 'm1', role: 'user', text: 'salut', date: '2026-12-01T00:00:00Z' }] };
    await saveAll(d);
    const back = await loadAll();
    expect(back.settings.onboarded).toBe(true);
    expect(back.chat).toHaveLength(1);
    await saveKeys({ ...back, chat: [] }, ['chat']);
    expect((await loadAll()).chat).toHaveLength(0);
    const json = exportJson(d);
    expect(json).not.toContain('secret-code'); // le code d'accès n'est jamais exporté
    const restored = parseBackup(json);
    expect(restored.settings.onboarded).toBe(true);
    expect(() => parseBackup('{"foo":1}')).toThrow();
  });
});

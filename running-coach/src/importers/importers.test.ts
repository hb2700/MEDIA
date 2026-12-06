// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import * as sdk from '@garmin/fitsdk';
import { importFiles, isDuplicate, parseCsv, parseFit, parseGpx, parseTcx } from './index';

const T0 = Date.parse('2026-11-28T08:00:00Z');

function gpx(): string {
  // ~1 km vers le nord en 6 min, 13 points
  const pts = Array.from({ length: 13 }, (_, i) => {
    const lat = 48.85 + (i * 0.0008983 * 1000) / 1200;
    const t = new Date(T0 + i * 30000).toISOString();
    return `<trkpt lat="${lat.toFixed(7)}" lon="2.35"><ele>${35 + i}</ele><time>${t}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${140 + i}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`;
  }).join('');
  return `<?xml version="1.0"?><gpx version="1.1" creator="Garmin Connect" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>Footing</name><type>running</type><trkseg>${pts}</trkseg></trk></gpx>`;
}

const TCX = `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Running"><Id>2026-11-29T09:00:00Z</Id>
<Lap StartTime="2026-11-29T09:00:00Z"><TotalTimeSeconds>1800</TotalTimeSeconds><DistanceMeters>5000</DistanceMeters><AverageHeartRateBpm><Value>150</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>170</Value></MaximumHeartRateBpm></Lap>
<Lap StartTime="2026-11-29T09:30:00Z"><TotalTimeSeconds>600</TotalTimeSeconds><DistanceMeters>1500</DistanceMeters><AverageHeartRateBpm><Value>140</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>160</Value></MaximumHeartRateBpm></Lap>
</Activity></Activities></TrainingCenterDatabase>`;

const CSV = `Type d'activité;Date;Titre;Distance;Temps;FC moyenne;FC max
Course à pied;2026-11-30 18:15:00;Footing soir;6,52;00:41:10;148;165
Course à pied;2026-12-02 07:00:00;Fractionné;7,10;0:45:30;155;178
Vélo;2026-12-03 12:00:00;Vélotaf;12,0;00:35:00;120;140
;;;;;;`;

function fitBytes(): Uint8Array {
  const { Encoder, Profile } = sdk;
  const enc = new Encoder();
  const start = new Date(T0);
  enc.onMesg(Profile.MesgNum.FILE_ID, <never>{ type: 'activity', manufacturer: 'garmin', product: 1, serialNumber: 1234, timeCreated: start });
  enc.onMesg(Profile.MesgNum.SESSION, <never>{ startTime: start, timestamp: new Date(T0 + 2400e3), sport: 'running', totalElapsedTime: 2400, totalTimerTime: 2350, totalDistance: 6200, avgHeartRate: 147, maxHeartRate: 168, totalAscent: 42 });
  enc.onMesg(Profile.MesgNum.ACTIVITY, <never>{ timestamp: new Date(T0 + 2400e3), numSessions: 1, totalTimerTime: 2350 });
  return enc.close();
}

describe('importeurs', () => {
  it('FIT : lit la séance encodée par le SDK officiel', () => {
    const bytes = fitBytes();
    const [a] = parseFit(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, sdk);
    expect(a.sport).toBe('run');
    expect(a.durationSec).toBe(2400);
    expect(a.distanceKm).toBeCloseTo(6.2, 2);
    expect(a.avgHr).toBe(147);
    expect(a.maxHr).toBe(168);
    expect(a.externalId).toMatch(/^fit:1234:/);
  });

  it('FIT : refuse un fichier invalide', () => {
    expect(() => parseFit(new TextEncoder().encode('pas un fit').buffer as ArrayBuffer, sdk)).toThrow();
  });

  it('GPX : distance, durée, FC, dénivelé', () => {
    const [a] = parseGpx(gpx());
    expect(a.sport).toBe('run');
    expect(a.durationSec).toBe(360);
    expect(a.distanceKm!).toBeGreaterThan(0.9);
    expect(a.distanceKm!).toBeLessThan(1.1);
    expect(a.avgHr).toBe(146);
    expect(a.maxHr).toBe(152);
    expect(a.elevationGain).toBe(12);
  });

  it('TCX : agrège les tours', () => {
    const [a] = parseTcx(TCX);
    expect(a.durationSec).toBe(2400);
    expect(a.distanceKm).toBeCloseTo(6.5, 2);
    expect(a.maxHr).toBe(170);
    expect(a.avgHr).toBeGreaterThan(145);
    expect(a.avgHr).toBeLessThan(150);
  });

  it('CSV Garmin (FR, ;) : virgule décimale, sports, lignes vides', () => {
    const { activities, skipped } = parseCsv(CSV);
    expect(activities).toHaveLength(3);
    expect(activities[0].distanceKm).toBeCloseTo(6.52, 2);
    expect(activities[0].durationSec).toBe(41 * 60 + 10);
    expect(activities[1].maxHr).toBe(178);
    expect(activities[2].sport).toBe('bike');
    expect(skipped).toBeGreaterThanOrEqual(0);
  });

  it('CSV (EN, ,) avec guillemets', () => {
    const { activities } = parseCsv(`Activity Type,Date,Title,Distance,Time,Avg HR,Max HR\nRunning,2026-12-01 07:00:00,"Easy, run",5.00,00:30:00,140,155`);
    expect(activities).toHaveLength(1);
    expect(activities[0].title).toBe('Easy, run');
    expect(activities[0].distanceKm).toBe(5);
  });

  it('déduplication : même identifiant ou même départ + distance proche', () => {
    const a = { startTime: '2026-12-01T07:00:00.000Z', distanceKm: 5, durationSec: 1800, externalId: 'garmin:1' };
    expect(isDuplicate(a, { ...a })).toBe(true);
    expect(isDuplicate(a, { ...a, externalId: undefined, startTime: '2026-12-01T07:03:00.000Z', distanceKm: 5.1 })).toBe(true);
    expect(isDuplicate(a, { ...a, externalId: 'garmin:2', startTime: '2026-12-02T07:00:00.000Z' })).toBe(false);
  });

  it('importFiles : plusieurs formats, doublons et erreurs signalés', async () => {
    const files = [new File([gpx()], 'a.gpx'), new File([TCX], 'b.tcx'), new File([CSV], 'c.csv'), new File([gpx()], 'a-copie.gpx'), new File(['xx'], 'd.txt')];
    const r = await importFiles(files, []);
    expect(r.added.length).toBe(5); // 1 gpx + 1 tcx + 3 csv
    expect(r.duplicates).toBe(1);
    expect(r.errors.length).toBe(1);
    const again = await importFiles([new File([TCX], 'b.tcx')], r.added);
    expect(again.added.length).toBe(0);
    expect(again.duplicates).toBe(1);
  });
});

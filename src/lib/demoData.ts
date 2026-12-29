import type { ActionType, CanalLogEntry, CanalShare, Farmer, FlowCorrection, Hydropost, Incident, IrrigationSchedule, PhotoProof, UserProfile, WaterAction } from '../types';
import { flowEnteredBy } from './balance';
import { POPULATION_SHARE, populationPart, splitEvenly } from './canals';
import { calculateSuggestedLimitM3, getCropColor } from './crops';
import { formatUzTimestamp, localDateIso } from './geo';
import { buildSampleSnapshot } from './localStore';
import { PAXTACHI_FARMLAND_CONTOURS } from './paxtachiContours';
import type { HistoryPoint } from './serverSync';

// server/backup.ts removes records whose IDs start with demo_ when samples are cleared
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const HISTORY_DAYS = 15;
const PHOTO_DAYS = 8;

const ZIYOVUDDIN = 'Ziyovuddin massivi';
const SULTONOBOD = 'Sultonobod massivi';
const BURQUT = 'Burqut massivi';
const GALLAQUDUQ = 'G‘allaquduq massivi';

/** Litres a worker entered for each field, in turn. */
const FLOWS = [30, 42, 36, 28, 30, 40, 34];
/** The canal of the example: 75 l/s arrives, two fields take 30 each, 15 is missing. */
const CANAL_23 = 23;
/** Canals of the fields of each district, in the order of FIELDS; the first sample farmers come after them. */
const CANALS_OF: Record<string, number[]> = {
  [ZIYOVUDDIN]: [23, 5, 9, 5, 23, 14, 3, 16],
  [SULTONOBOD]: [34, 34, 38, 42, 47, 51, 36, 56],
  [BURQUT]: [62, 65, 62, 68, 68, 71, 74, 77, 64, 70],
  [GALLAQUDUQ]: [81, 84, 86, 88, 89],
};
/** Three heads of canals share the ninety; they never go to the fields themselves. */
const CHIEFS: [uid: string, name: string, tablet: string][] = [
  ['demo_chief_1', 'Baxtiyor Ergashev', 'Kanal-1'],
  ['demo_chief_2', 'Ravshan Haydarov', 'Kanal-2'],
  ['demo_chief_3', 'Dilshod Nazarov', 'Kanal-3'],
];

/** Real field contours with invented owners. */
const FIELDS: [code: string, massif: string, name: string, farm: string, crop: string, second?: string][] = [
  ['K-1186', ZIYOVUDDIN, 'Yusupov Otabek', 'OTABEK-G‘ALLA FX', 'G‘alla (Bug‘doy)', 'Beda'],
  ['K-1176', ZIYOVUDDIN, 'Hamroyev Sanjar', 'ZARAFSHON-DON FX', 'Paxta'],
  ['K-1197', ZIYOVUDDIN, 'Eshonqulov Doniyor', 'DONIYOR-AGRO FX', 'Makkajo‘xori'],
  ['K-1203', ZIYOVUDDIN, 'Raximova Dilbar', 'DILBAR-BOG‘ FX', 'Beda'],
  ['K-1183', ZIYOVUDDIN, 'Toshev Ulug‘bek', 'OLTIN-VODIY FX', 'Paxta'],
  ['K-1202', ZIYOVUDDIN, 'Murodov Sherzod', 'SHERZOD-DALA FX', 'G‘alla (Bug‘doy)'],
  ['K-6989', SULTONOBOD, 'Aliyev Bobur', 'BOBUR-PAXTA FX', 'Paxta', 'Mosh'],
  ['K-6997', SULTONOBOD, 'Xolmatov Rustam', 'RUSTAM-AGRO FX', 'G‘alla (Bug‘doy)'],
  ['K-6990', SULTONOBOD, 'Saidov Jahongir', 'SAID-ZAMIN FX', 'Paxta'],
  ['K-6992', SULTONOBOD, 'Norqulova Malika', 'MALIKA-HOSIL FX', 'Makkajo‘xori', 'Beda'],
  ['K-6996', SULTONOBOD, 'Ibragimov Temur', 'TEMUR-YER FX', 'Kungaboqar'],
  ['K-6986', SULTONOBOD, 'Qosimov Akmal', 'AKMAL-DON FX', 'G‘alla (Bug‘doy)'],
  ['K-9216', BURQUT, 'Abdullayev Komil', 'KOMIL-PAXTA FX', 'Paxta', 'G‘alla (Bug‘doy)'],
  ['K-9220', BURQUT, 'Tursunov Farrux', 'FARRUX-AGRO FX', 'G‘alla (Bug‘doy)', 'Mosh'],
  ['K-9219', BURQUT, 'Mirzayev Laziz', 'LAZIZ-ZAMIN FX', 'Paxta'],
  ['K-5848', BURQUT, 'Ochilov Nodir', 'NODIR-HOSIL FX', 'G‘alla (Bug‘doy)'],
  ['K-1043', BURQUT, 'Boboyev Islom', 'ISLOM-DALA FX', 'Paxta'],
  ['K-1050', BURQUT, 'Safarova Nigora', 'NIGORA-BARAKA FX', 'Beda', 'Makkajo‘xori'],
  ['K-8850', BURQUT, 'Jo‘rayev Anvar', 'ANVAR-YER FX', 'Paxta'],
  ['K-8832', BURQUT, 'Nurmatov Sardor', 'SARDOR-OLTIN FX', 'G‘alla (Bug‘doy)'],
  ['K-1205', GALLAQUDUQ, 'Rasulov Ilhom', 'ILHOM-AGRO FX', 'Paxta'],
  ['K-1208', GALLAQUDUQ, 'Umarova Zuhra', 'ZUHRA-BOG‘ FX', 'Mosh'],
  ['K-1207', GALLAQUDUQ, 'Yo‘ldoshev Murod', 'MUROD-DON FX', 'G‘alla (Bug‘doy)'],
];

const CREW: [uid: string, name: string, tablet: string, massif: string, battery: number][] = [
  ['demo_op_02', 'Bekzod Umarov', 'Planshet-02', ZIYOVUDDIN, 92],
  ['demo_op_04', 'Zafar Shukurov', 'Planshet-04', SULTONOBOD, 64],
  ['demo_op_09', 'Otabek Sodiqov', 'Planshet-09', BURQUT, 81],
  ['demo_op_12', 'Sherzod Alimov', 'Planshet-12', BURQUT, 47],
  ['demo_op_15', 'Jaloliddin Qobilov', 'Planshet-15', GALLAQUDUQ, 73],
];

/** Invented operators: no tablet of theirs can report. */
export const isDemoOperator = (uid: string): boolean =>
  uid.startsWith('demo_') || uid === 'op_jasur_18' || uid === 'op_farhod_07';

const isDemoFarmer = (id: string): boolean => id.startsWith('demo_');

/** A drawing, not a photograph, and marked so: nobody should take it for a real picture. */
function drawPhoto(action: WaterAction, variant: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 320;
  const c = canvas.getContext('2d')!;
  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const quad = (color: string, points: number[]) => {
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.fill();
  };
  const sky = c.createLinearGradient(0, 0, 0, 130);
  sky.addColorStop(0, ['#6FA8DC', '#8DB6D9', '#E3B587'][variant % 3]);
  sky.addColorStop(1, '#E6EEF3');
  c.fillStyle = sky;
  c.fillRect(0, 0, 480, 130);
  for (let x = 0; x < 480; x += 26) {
    c.fillStyle = '#5E7F55';
    c.beginPath();
    c.arc(x + ((x * (variant + 3)) % 11), 128, 13 + ((x + variant * 7) % 9), Math.PI, 0);
    c.fill();
  }
  rect(['#7DA453', '#94A356', '#6F9A5B'][variant % 3], 0, 128, 480, 192);
  c.strokeStyle = 'rgba(52,84,36,.55)';
  c.lineWidth = 3;
  for (let i = -8; i <= 26; i += 1) {
    c.beginPath();
    c.moveTo(240 + (i - 9) * 14, 130);
    c.lineTo(240 + (i - 9) * 62, 320);
    c.stroke();
  }
  // Ditch with its gate; the leaf is up while water flows
  quad('#A38C66', [196, 130, 284, 130, 430, 320, 50, 320]);
  quad(action.actionType === 'open' ? '#3E8FC4' : '#8A7A5C', [212, 130, 268, 130, 384, 320, 96, 320]);
  rect('#B9BDC2', 158, 150, 14, 96);
  rect('#B9BDC2', 308, 150, 14, 96);
  rect('#9CA1A8', 150, 144, 180, 12);
  rect('#4B5563', 172, action.actionType === 'open' ? 156 : 186, 136, action.actionType === 'open' ? 26 : 58);
  rect('#374151', 236, 112, 8, 40);
  rect('#374151', 218, 108, 44, 7);

  rect('rgba(2,6,23,.72)', 0, 284, 480, 36);
  c.fillStyle = '#fff';
  c.font = '600 15px sans-serif';
  c.fillText(formatUzTimestamp(new Date(action.createdAt)), 12, 307);
  c.textAlign = 'right';
  c.fillText(`GPS ${action.lat.toFixed(4)}, ${action.lng.toFixed(4)}`, 468, 307);
  rect('#F59E0B', 12, 40, 104, 28);
  c.fillStyle = '#0F172A';
  c.textAlign = 'center';
  c.font = '700 16px sans-serif';
  c.fillText('NAMUNA', 64, 60);
  return canvas.toDataURL('image/jpeg', 0.7);
}

/** Season reading of one field at a moment; `actions` run from oldest to newest. */
function readingAt(actions: WaterAction[], farmer: Farmer, at: number): number {
  let i = actions.length - 1;
  while (i >= 0 && Date.parse(actions[i].createdAt) > at) i -= 1;
  if (i < 0) return actions[0]?.volumeM3 ?? farmer.usedM3;
  const from = actions[i];
  const next = actions[i + 1];
  if (from.actionType !== 'open' && from.actionType !== 'measure') return from.volumeM3;
  const start = Date.parse(from.createdAt);
  if (!next) return from.volumeM3 + ((at - start) / 1000) * (farmer.flowRateLps / 1000);
  return from.volumeM3 + ((next.volumeM3 - from.volumeM3) * (at - start)) / (Date.parse(next.createdAt) - start);
}

export interface DemoPackage {
  workspace: ReturnType<typeof buildSampleSnapshot>;
  history: HistoryPoint[];
  canalLog: CanalLogEntry[];
}

/** A whole invented district for showing the program: every date is counted back from now. */
export function buildDemoPackage(appointed: Hydropost[] = [], now = Date.now()): DemoPackage {
  const base = buildSampleSnapshot();
  const nowIso = new Date(now).toISOString();
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  // Moments "today", spread over the part of the day that has passed
  const today = (share: number) => midnight.getTime() + (now - midnight.getTime()) * share;

  const person = (uid: string, displayName: string, tabletId: string, assignedMassif: string, batteryPercent: number): UserProfile => {
    const field = PAXTACHI_FARMLAND_CONTOURS.find((c) => c.code === FIELDS.find((f) => f[1] === assignedMassif)?.[0]);
    return {
      id: uid,
      uid,
      displayName,
      role: 'operator',
      tabletId,
      assignedMassif,
      batteryPercent,
      isOnline: uid !== 'demo_op_12',
      networkType: '4G LTE',
      lastLat: field?.center.lat,
      lastLng: field?.center.lng,
      gpsAccuracy: 4,
      lastSyncAt: new Date(uid === 'demo_op_12' ? now - 3 * HOUR : now - 40_000).toISOString(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  };
  const operators: UserProfile[] = [...base.operators, ...CREW.map((c) => person(...c))];
  const crewOf = (massif: string) => operators.filter((o) => o.assignedMassif === massif);
  const taken: Record<string, number> = {};
  const canalFor = (massif: string): number => {
    const list = CANALS_OF[massif] ?? CANALS_OF[ZIYOVUDDIN];
    taken[massif] = (taken[massif] ?? 0) + 1;
    return list[(taken[massif] - 1) % list.length];
  };
  const idOf = (no: number) => base.hydroposts.find((h) => h.canalNo === no)!.id;
  // Heads of canals already appointed here stay; invented ones take the rest
  const chiefs = CHIEFS.map(([uid, name, tablet], i) => person(uid, name, tablet, [ZIYOVUDDIN, SULTONOBOD, BURQUT][i], 90 - i * 7));
  const chiefOf = (no: number): { uid: string; displayName: string } => {
    const real = appointed.find((p) => p.canalNo === no);
    return real?.responsibleUid && !isDemoOperator(real.responsibleUid)
      ? { uid: real.responsibleUid, displayName: real.responsibleName ?? '' }
      : chiefs[Math.floor((no - 1) / 30)];
  };
  // The fields of the list take their canals first, so that the example stays on canal 23
  const canalOfField = new Map(FIELDS.map(([code, massif]) => [code, canalFor(massif)]));

  const farmers: Farmer[] = base.farmers.map((f) => {
    const no = canalFor(f.massif);
    const own = crewOf(f.massif)[0];
    // The first sample operator is the real test tablet, so its own fields stay with it
    return f.massif === ZIYOVUDDIN || !own
      ? { ...f, hydropostId: idOf(no) }
      : { ...f, hydropostId: idOf(no), assignedOperatorUid: own.uid, assignedOperatorName: own.displayName, assignedTabletId: own.tabletId };
  });
  const byId = new Map(farmers.map((f) => [f.id, f]));
  const actions: WaterAction[] = base.waterActions.map((a) => {
    const f = byId.get(a.farmerId)!;
    return { ...a, operatorUid: f.assignedOperatorUid, operatorName: f.assignedOperatorName, tabletId: f.assignedTabletId };
  });

  FIELDS.forEach(([code, massif, name, farmName, cropType, second], i) => {
    const contour = PAXTACHI_FARMLAND_CONTOURS.find((c) => c.code === code);
    if (!contour) return;
    const canal = canalOfField.get(code)!;
    const crew = crewOf(massif);
    const op = crew[i % crew.length];
    const areaHa = contour.ha;
    const firstHa = second ? Math.round(areaHa * 6) / 10 : areaHa;
    const cropPlots = [
      { id: `demo_plot_${i}_1`, cropType, areaHa: firstHa, color: getCropColor(cropType, 0) },
      ...(second
        ? [
            {
              id: `demo_plot_${i}_2`,
              cropType: second,
              areaHa: Math.round((areaHa - firstHa) * 10) / 10,
              color: getCropColor(second, 1),
            },
          ]
        : []),
    ];
    const seasonalLimitM3 = Math.round(calculateSuggestedLimitM3(cropPlots, areaHa) / 500) * 500;
    const id = `demo_farm_${code.slice(2)}`;
    const state = i % 4 === 0 ? 'open' : i === 5 || i === 17 ? 'paused' : 'closed';
    // Two fields have used nearly all of their limit, the rest between a third and three quarters
    const share = i === 9 ? 0.93 : i === 15 ? 1.06 : 0.34 + ((i * 37) % 40) / 100;
    const usedAtEnd = seasonalLimitM3 * share;
    // Fields are not all equally far into the season
    const rounds = share > 0.9 ? 4 : [4, 3, 4, 2, 5, 3][i % 6];
    const flow = FLOWS[i % FLOWS.length];
    const seconds = Math.round((usedAtEnd / rounds / flow) * 1000);

    const farmer: Farmer = {
      id,
      name,
      farmName,
      contourNumber: `#${code}`,
      massif,
      areaHa,
      cropType,
      cropPlots,
      polygonPoints: contour.points,
      hydropostId: idOf(canal),
      assignedOperatorUid: op.uid,
      assignedOperatorName: op.displayName,
      assignedTabletId: op.tabletId,
      seasonalLimitM3,
      usedM3: Math.round(usedAtEnd),
      todayUsedM3: 0,
      flowRateLps: 0,
      status: share > 1 ? 'over_limit' : state,
      sessionStartMs: 0,
      accumulatedSeconds: 0,
      irrigationCount: rounds,
      lat: contour.center.lat,
      lng: contour.center.lng,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    let serial = 0;
    const add = (actionType: ActionType, at: number, volumeM3: number, durationSeconds: number, reason: string, lps = flow) => {
      serial += 1;
      actions.push({
        id: `demo_act_${code.slice(2)}_${serial}`,
        farmerId: id,
        farmerName: name,
        farmName,
        contourNumber: farmer.contourNumber,
        massif,
        operatorUid: op.uid,
        operatorName: op.displayName,
        tabletId: op.tabletId,
        actionType,
        reason,
        volumeM3: Math.round(volumeM3),
        flowRateLps: actionType === 'open' || actionType === 'measure' ? lps : 0,
        durationSeconds: Math.round(durationSeconds),
        hasPhoto: true,
        lat: contour.center.lat + 0.0004,
        lng: contour.center.lng - 0.0003,
        gpsAccuracy: 4,
        antiFraudFlag: 'verified',
        syncedFromOffline: i % 7 === 3,
        createdAt: new Date(at).toISOString(),
      });
    };
    // Closed fields: some finished today, the others over the last twelve days
    const lastClose = state === 'closed' && i % 3 === 0 ? today(0.35 + (i % 5) * 0.12) : now - (1 + (i * 5) % 11) * DAY - (i % 6) * HOUR;
    const closes = Array.from({ length: rounds }, (_, k) => rounds - 1 - k).map((back) => (state === 'closed' ? lastClose : now - 5 * DAY - i * HOUR) - back * 13 * DAY);
    closes.forEach((at, round) => {
      add('open', at - seconds * 1000, (usedAtEnd * round) / rounds, 0, 'Rejali sug‘orish');
      add('close', at, (usedAtEnd * (round + 1)) / rounds, seconds, 'Sug‘orish tugadi');
    });
    if (state === 'open') {
      const start = i % 8 === 0 ? today(0.3 + i * 0.02) : now - (20 + i) * HOUR;
      add('open', start, farmer.usedM3, 0, 'Grafik bo‘yicha navbat');
      Object.assign(farmer, {
        flowRateLps: flow,
        sessionStartMs: start,
        plannedDurationDays: 2,
        plannedEndMs: start + 2 * DAY,
        lastReason: 'Grafik bo‘yicha navbat',
        irrigationCount: rounds + 1,
      });
      if (i === 8) {
        // One flow measured again since: counting goes on from there at the new rate
        const again = start + (now - start) * 0.6;
        const ran = (again - start) / 1000;
        farmer.usedM3 = Math.round(farmer.usedM3 + (ran * flow) / 1000);
        Object.assign(farmer, { flowRateLps: 36, sessionStartMs: again, accumulatedSeconds: Math.round(ran) });
        add('measure', again, farmer.usedM3, ran, `Qayta o‘lchandi: ${flow} → 36 l/s`, 36);
      }
    } else if (state === 'paused') {
      const start = now - 14 * HOUR;
      const stop = today(0.7);
      const ran = Math.max(600, (stop - start) / 1000);
      const reason = i === 5 ? 'Asosiy kanalda suv uzildi' : 'Nasos ta’miri';
      add('open', stop - ran * 1000, farmer.usedM3, 0, 'Rejali sug‘orish');
      farmer.usedM3 = Math.round(farmer.usedM3 + (ran * flow) / 1000);
      add('pause', stop, farmer.usedM3, ran, reason);
      Object.assign(farmer, { accumulatedSeconds: Math.round(ran), lastReason: reason, irrigationCount: rounds + 1 });
    }
    farmers.push(farmer);
  });

  actions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // Two things a dispatcher should notice today: a photo taken far from the field and one without a photo
  const todays = actions.filter((a) => localDateIso(new Date(a.createdAt)) === localDateIso(new Date(now)));
  if (todays[1]) Object.assign(todays[1], { antiFraudFlag: 'out_of_range', lat: todays[1].lat + 0.009, distanceFromContourM: 1000 });
  const photoProofs: PhotoProof[] = [];
  actions.forEach((a, i) => {
    if (Date.parse(a.createdAt) < now - PHOTO_DAYS * DAY) return;
    a.hasPhoto = i !== 3 && a.actionType !== 'measure';
    if (!a.hasPhoto) return;
    const proofId = `demo_photo_${a.id}`;
    a.photoProofId = proofId;
    photoProofs.push({
      id: proofId,
      actionId: a.id,
      farmerId: a.farmerId,
      farmerName: a.farmerName,
      operatorUid: a.operatorUid,
      operatorName: a.operatorName,
      tabletId: a.tabletId,
      massif: a.massif,
      actionType: a.actionType,
      reason: a.reason,
      lat: a.lat,
      lng: a.lng,
      gpsAccuracy: a.gpsAccuracy,
      dataUrl: drawPhoto(a, i),
      capturedAtLabel: formatUzTimestamp(new Date(a.createdAt)),
      createdAt: a.createdAt,
    });
  });

  const stamp = (hoursAgo: number) => formatUzTimestamp(new Date(now - hoursAgo * HOUR));
  const iso = (hoursAgo: number) => new Date(now - hoursAgo * HOUR).toISOString();
  const [power, pump, cleaning] = base.incidents;
  const incidents: Incident[] = [
    {
      ...power,
      startedLabel: stamp(1.6),
      createdAt: iso(1.6),
      updatedAt: iso(1.6),
      timeline: [{ at: stamp(1.6), label: 'Avariya qayd etildi', actor: power.responsibleName, note: power.reason }],
    },
    {
      ...pump,
      startedLabel: stamp(5),
      brigadeDispatched: true,
      createdAt: iso(5),
      updatedAt: iso(4.5),
      timeline: [
        { at: stamp(5), label: 'Avariya qayd etildi', actor: pump.responsibleName, note: pump.reason },
        { at: stamp(4.5), label: 'Navbatchi brigada chaqirildi', actor: 'Dispetcher' },
      ],
    },
    {
      ...cleaning,
      startedLabel: stamp(27),
      createdAt: iso(27),
      updatedAt: iso(26.3),
      resolvedAt: iso(26.3),
      timeline: [
        { at: stamp(27), label: 'Rejali to‘xtatish ochildi', actor: cleaning.responsibleName, note: cleaning.reason },
        { at: stamp(26.3), label: 'Bartaraf etildi (yopildi)', actor: cleaning.responsibleName },
      ],
    },
  ];

  // What a canal receives follows from everything it gives out
  const LOST: Record<number, number> = { [CANAL_23]: 15, 62: 14, 5: 2, 34: 3, 81: 2 };
  const WAITING_CANAL = 9;
  const STOPPED = [20, 49, 75];
  const canals = base.hydroposts.filter((h) => h.canalNo).map((h, i): Hydropost => {
    const no = h.canalNo!;
    const own = farmers.filter((f) => f.hydropostId === h.id);
    const fieldsLps = own.filter((f) => f.status === 'open').reduce((s, f) => s + f.flowRateLps, 0);
    const chief = chiefOf(no);
    const forFarmers = fieldsLps + (no === WAITING_CANAL ? 32 : 0) + (fieldsLps > 0 ? (LOST[no] ?? 0) : 0);
    const flowRateLps = Math.round((forFarmers / (1 - POPULATION_SHARE)) * 10) / 10;
    const paused = flowRateLps === 0 && (STOPPED.includes(no) || own.some((f) => f.status === 'paused'));
    return {
      ...h,
      demo: true,
      responsibleUid: chief.uid,
      responsibleName: chief.displayName,
      flowRateLps,
      maxFlowRateLps: 0,
      waterLevelCm: 0,
      pressureBar: 0,
      gateOpenPercent: 0,
      status: 'normal',
      populationLps: Math.round((flowRateLps - forFarmers) * 10) / 10,
      paused,
      // One farmer has been given water that the worker has not opened yet
      shares: [
        ...own.filter((f) => f.status === 'open').map((f) => ({ farmerId: f.id, lps: f.flowRateLps })),
        ...(no === WAITING_CANAL ? own.filter((f) => f.status === 'closed').slice(0, 1).map((f) => ({ farmerId: f.id, lps: 32 })) : []),
      ],
      lastFlowLps: flowRateLps || (paused ? 30 : 0),
      ...(flowRateLps > 0 || paused
        ? { measuredBy: chief.displayName, measuredAt: iso(1 + (i % 5) * 0.4), openedAt: iso(9 + (i % 7) * 3) }
        : {}),
      ...(no === 62
        ? { lossReason: 'Ariq qirg‘og‘idan sizib ketyapti, ta’mirlash rejalangan', lossReasonLps: 14, lossReasonBy: 'Bosh Dispetcher' }
        : {}),
    };
  });
  const canalLog = canals.flatMap((h, i): CanalLogEntry[] => {
    const own = farmers.filter((f) => f.hydropostId === h.id).slice(0, 3);
    if (own.length === 0) return [];
    const entry = (hoursAgo: number, kind: CanalLogEntry['kind'], flow: number, shares: CanalShare[]): CanalLogEntry => ({
      id: `demo_clog_${h.canalNo}_${Math.round(hoursAgo * 10)}`,
      canalId: h.id,
      canalNo: h.canalNo!,
      chiefUid: h.responsibleUid ?? '',
      chiefName: h.responsibleName ?? '',
      at: iso(hoursAgo),
      kind,
      flowRateLps: flow,
      populationLps: flow > 0 ? (flow === h.flowRateLps ? (h.populationLps ?? 0) : populationPart(flow)) : 0,
      shares,
      demo: true,
    });
    const flow = 60 + (i % 5) * 20;
    const parts = splitEvenly(flow - populationPart(flow), own.length);
    const shares = own.map((f, k) => ({ farmerId: f.id, lps: parts[k] }));
    const past = [26, 19, 12, 6].flatMap((day) => {
      const from = day * 24 - (i % 9) * 3;
      return [entry(from, 'open', flow, shares), entry(from - 20 - ((i * 7) % 26), 'close', 0, [])];
    });
    const openedAgo = 9 + (i % 7) * 3;
    const measuredAgo = 1 + (i % 5) * 0.4;
    if (h.flowRateLps > 0) return [...past, entry(openedAgo, 'open', h.flowRateLps, h.shares ?? [])];
    return h.paused ? [...past, entry(openedAgo, 'open', flow, shares), entry(measuredAgo, 'pause', 0, [])] : past;
  });
  const givenOut = canals.reduce((s, h) => s + h.flowRateLps, 0);
  const hydroposts: Hydropost[] = [
    {
      ...base.hydroposts[0],
      demo: true,
      flowRateLps: Math.ceil((givenOut * 1.35) / 50) * 50,
      populationLps: 0,
      status: 'normal',
      measuredBy: 'Bosh Dispetcher',
      measuredAt: iso(1.2),
    },
    ...canals,
  ];
  const postOf = (f: Farmer) => hydroposts.find((h) => h.id === f.hydropostId)!;
  const turn = (id: string, f: Farmer, post: (typeof hydroposts)[number], day: number, startTime: string, endTime: string, plannedM3: number, status: IrrigationSchedule['status']): IrrigationSchedule => ({
    id: `demo_sch_${id}`,
    farmerId: f.id,
    farmerName: f.name,
    farmName: f.farmName,
    contourNumber: f.contourNumber,
    massif: f.massif,
    hydropostId: post.id,
    hydropostName: post.name,
    date: localDateIso(new Date(now + day * DAY)),
    startTime,
    endTime,
    plannedM3,
    operatorUid: f.assignedOperatorUid,
    operatorName: f.assignedOperatorName,
    status,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  const running = farmers.filter((f) => f.status === 'open');
  const waiting = farmers.filter((f) => f.status === 'closed');
  const nextTimes = [['06:00', '12:00'], ['12:00', '18:00'], ['06:00', '12:00']];
  const schedules: IrrigationSchedule[] = [
    // One turn per canal runs all day today; the following days are still to come
    ...running
      .filter((f, i) => running.findIndex((x) => x.hydropostId === f.hydropostId) === i)
      .slice(0, 5)
      .map((f, i) => turn(`run_${i}`, f, postOf(f), 0, '00:00', '23:59', 5200, 'active')),
    ...waiting.slice(0, 12).map((f, i) => {
      const [from, to] = nextTimes[Math.floor(i / 5)];
      return turn(`next_${i}`, f, postOf(f), 1 + (i % 6), from, to, 850 + i * 40, 'planned');
    }),
    // Two farmers on one canal at the same time: the program should point this out
    ...waiting.slice(12, 13).map((f) => turn('clash', f, postOf(waiting[0]), 1, '09:00', '15:00', 900, 'planned')),
  ];

  const correction = (code: string, id: string, hoursAgo: number, from: number | null, to: number | null, note: string, status: FlowCorrection['status']): FlowCorrection[] => {
    const f = farmers.find((x) => x.contourNumber === `#${code}`);
    const a = f && flowEnteredBy(f.id, actions);
    if (!f || !a) return [];
    const entry = { flowRateLps: a.flowRateLps, plannedDurationDays: 2, reason: a.reason };
    return [{
      id: `demo_cor_${id}`,
      farmerId: f.id,
      farmerName: f.name,
      farmName: f.farmName,
      contourNumber: f.contourNumber,
      massif: f.massif,
      actionId: a.id,
      operatorUid: f.assignedOperatorUid,
      operatorName: f.assignedOperatorName,
      tabletId: f.assignedTabletId,
      before: { ...entry, flowRateLps: from ?? entry.flowRateLps },
      after: { ...entry, flowRateLps: to ?? entry.flowRateLps },
      note,
      status,
      createdAt: iso(hoursAgo),
    }];
  };
  const corrections = [
    ...correction('K-1183', '2', 0.4, null, 38, '38 o‘rniga 30 yozilgan', 'pending'),
    ...correction('K-1183', '1', 5, 80, null, '30 o‘rniga 80 yozilgan', 'applied'),
  ];

  const oldestFirst = new Map<string, WaterAction[]>();
  for (const a of actions) oldestFirst.set(a.farmerId, [a, ...(oldestFirst.get(a.farmerId) ?? [])]);
  const history: HistoryPoint[] = [];
  for (let at = Math.floor(now / HOUR) * HOUR - HISTORY_DAYS * DAY; at < now; at += HOUR) {
    const wave = Math.sin(((now - at) / HOUR) * (Math.PI / 12));
    history.push({
      t: at,
      used: Math.round(farmers.reduce((s, f) => s + readingAt(oldestFirst.get(f.id) ?? [], f, at), 0)),
      hp: Object.fromEntries(
        hydroposts.filter((h) => h.flowRateLps > 0).map((h, i) => [h.id, Math.round(h.flowRateLps * (1 + 0.07 * wave * (i % 2 ? -1 : 1)))])
      ),
      // The large loss on canal 23 began this night; before that it was within the norm
      miss: Object.fromEntries(
        canals.filter((h) => LOST[h.canalNo!] && h.flowRateLps > 0).map((h) => {
          const lost = h.canalNo === CANAL_23 && at < now - 9 * HOUR ? 3 : LOST[h.canalNo!];
          return [h.id, Math.round(lost * (1 + 0.15 * wave) * 10) / 10];
        })
      ),
    });
  }

  return { workspace: { ...base, farmers, operators: [...operators, ...chiefs.filter((c) => canals.some((h) => h.responsibleUid === c.uid))], waterActions: actions, photoProofs, incidents, schedules, hydroposts, corrections }, history, canalLog };
}

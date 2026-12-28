// Server-side automation: tablet presence, usage history, billing, Telegram alerts and reports.
type Rec = { id: string; [key: string]: unknown };

export interface AutomationWorkspace {
  farmers: Rec[];
  operators: Rec[];
  hydroposts: Rec[];
  incidents: Rec[];
  waterActions: Rec[];
  photoProofs: Rec[];
  invoices: Rec[];
  notifications: Rec[];
  settings: Record<string, unknown>;
}

export interface Presence {
  uid: string;
  batteryPercent: number | null;
  networkType: string;
  lat: number | null;
  lng: number | null;
  gpsAccuracy: number | null;
  lastSeen: number;
}

export interface HistoryPoint {
  t: number;
  used: number;
  hp: Record<string, number>;
}

export interface AutomationState {
  day: string;
  lastDaily: string;
  lastWeekly: string;
  limitNotified: Record<string, boolean>;
  history: HistoryPoint[];
}

export interface TelegramResult {
  ok: boolean;
  configured: boolean;
  message: string;
}

interface Deps<W extends AutomationWorkspace> {
  getWorkspace: () => W | null;
  saveWorkspace: (next: W) => void;
  loadState: () => AutomationState | null;
  saveState: (state: AutomationState) => void;
  sendText: (chatId: string, text: string) => Promise<TelegramResult>;
  sendPhoto: (chatId: string, photoId: string, caption: string) => Promise<TelegramResult>;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TASHKENT_OFFSET = 5 * HOUR; // UTC+5 all year
const ONLINE_MS = 150_000;
const HISTORY_POINTS = 24 * 35;

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const m3 = (v: number): string => Math.round(v).toLocaleString('ru-RU').replace(/\s/g, ' ');

/** Tashkent wall clock as an ISO-like string: YYYY-MM-DDTHH:mm:ss */
export function tashkentIso(ms: number): string {
  return new Date(ms + TASHKENT_OFFSET).toISOString().slice(0, 19);
}

/** usedM3 plus what an open field has consumed since it was opened. */
export function liveUsedM3(f: Rec, now: number): number {
  const start = num(f.sessionStartMs);
  if (f.status !== 'open' || !start) return num(f.usedM3);
  const seconds = Math.max(0, (now - start) / 1000);
  return num(f.usedM3) + (seconds * Math.max(1, num(f.flowRateLps) || 36)) / 1000;
}

function tieredCost(volume: number, limit: number, base: number, over: number): number {
  return Math.min(volume, limit) * base + Math.max(0, volume - limit) * over;
}

/**
 * Keeps a farmer's invoice in step with metered use. Only the added volume is priced,
 * at today's tariff, so changing the tariff never re-prices water already billed.
 */
export function updateInvoice(
  invoices: Rec[],
  prev: Rec | undefined,
  farmer: Rec,
  settings: Record<string, unknown>,
  now = Date.now()
): Rec[] {
  const id = `inv_${farmer.id}`;
  const existing = invoices.find((i) => i.farmerId === farmer.id);
  const volume = num(farmer.usedM3);
  const billed = existing ? num(existing.volumeM3) : 0;
  if (volume === billed || (!prev && !existing && volume === 0)) return invoices;

  const limit = num(farmer.seasonalLimitM3);
  const base = num(settings.baseTariff) || 450;
  const over = num(settings.overLimitTariff) || Math.round(base * (num(settings.overLimitMultiplier) || 1.5));
  const total = Math.max(
    0,
    Math.round(
      num(existing?.totalAmount) + tieredCost(volume, limit, base, over) - tieredCost(billed, limit, base, over)
    )
  );
  const paid = existing ? num(existing.paidAmount) : 0;
  const debt = Math.max(0, total - paid);
  const iso = new Date(now).toISOString();
  const next: Rec = {
    paymentMethod: 'bank',
    periodLabel: `${tashkentIso(now).slice(0, 4)}-yil mavsumi`,
    createdAt: iso,
    ...existing,
    id: existing?.id ?? id,
    farmerId: farmer.id,
    farmerName: farmer.name,
    farmName: farmer.farmName,
    massif: farmer.massif,
    contourNumber: farmer.contourNumber,
    volumeM3: volume,
    limitM3: limit,
    overLimitM3: Math.max(0, volume - limit),
    baseTariff: base,
    overTariff: over,
    totalAmount: total,
    paidAmount: paid,
    debtAmount: debt,
    status: debt === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
    updatedAt: iso,
  };
  return existing ? invoices.map((i) => (i === existing ? next : i)) : [...invoices, next];
}

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
}

/** Re-checks the location on the server: the flag sent by a tablet can be tampered with. */
export function verifyActionLocation(action: Rec, ws: AutomationWorkspace): Rec {
  const farmer = ws.farmers.find((f) => f.id === action.farmerId);
  if (!farmer) return action;
  const lat = num(action.lat);
  const lng = num(action.lng);
  const distance = Math.round(distanceMeters(lat, lng, num(farmer.lat), num(farmer.lng)));
  let flag = str(action.antiFraudFlag);
  const reliable = num(action.gpsAccuracy) <= 150;
  if (reliable && distance > (num(ws.settings.geofenceMaxMeters) || 500)) flag = 'out_of_range';

  // Nobody drives between fields at 150+ km/h: a jump like that means a fake GPS app
  const at = Date.parse(str(action.createdAt));
  const last = ws.waterActions.find(
    (a) => a.operatorUid === action.operatorUid && num(a.gpsAccuracy) <= 150 && Date.parse(str(a.createdAt)) <= at
  );
  if (reliable && last) {
    const jump = distanceMeters(lat, lng, num(last.lat), num(last.lng));
    const hours = Math.max(1 / 3600, (at - Date.parse(str(last.createdAt))) / HOUR);
    if (jump > 1000 && jump / 1000 / hours > 150) flag = 'suspicious_move';
  }
  return { ...action, antiFraudFlag: flag, distanceFromContourM: distance };
}

const ACTION_TEXT: Record<string, string> = {
  open: '💧 Suv ochildi',
  pause: '⏸ Suv vaqtincha to‘xtatildi',
  close: '✅ Suv yopildi',
};

export function createAutomation<W extends AutomationWorkspace>(deps: Deps<W>) {
  const state: AutomationState = {
    day: '',
    lastDaily: '',
    lastWeekly: '',
    limitNotified: {},
    history: [],
    ...deps.loadState(),
  };
  const presence = new Map<string, Presence>();
  const lowBatteryNotified = new Set<string>();

  const groupAlert = (ws: AutomationWorkspace, toggle: string, defaultOn: boolean, text: string) => {
    const enabled = ws.settings[toggle] === undefined ? defaultOn : Boolean(ws.settings[toggle]);
    const chatId = str(ws.settings.telegramGroupId).trim();
    if (ws.settings.telegramEnabled && enabled && chatId) void deps.sendText(chatId, text);
  };

  const farmerChat = (ws: AutomationWorkspace, farmer: Rec | undefined): string =>
    ws.settings.telegramEnabled && ws.settings.notifyFarmers !== false
      ? str(farmer?.telegramChatId).trim()
      : '';

  const actionText = (action: Rec, farmer: Rec): string =>
    [
      `${ACTION_TEXT[str(action.actionType)] ?? 'Suv amali'}: ${str(farmer.farmName)} (${str(farmer.contourNumber)})`,
      `Sabab: ${str(action.reason)}`,
      `Mavsumiy sarf: ${m3(num(action.volumeM3))} / ${m3(num(farmer.seasonalLimitM3))} m³`,
      `Mas’ul: ${str(action.operatorName)}`,
      `Vaqt: ${tashkentIso(Date.parse(str(action.createdAt)) || Date.now()).replace('T', ' ').slice(0, 16)}`,
    ].join('\n');

  /** Call after a record that did not exist before has been stored. */
  function onCreated(collection: string, record: Rec): void {
    const ws = deps.getWorkspace();
    if (!ws) return;
    if (collection === 'incidents') {
      groupAlert(
        ws,
        'notifyOutage',
        true,
        `⚠️ Yangi avariya ${str(record.code)}: ${str(record.locationLabel)} (${str(record.massif)})\nSabab: ${str(record.reason)}\nMas’ul: ${str(record.responsibleName)} (#${str(record.tabletId)})`
      );
    } else if (collection === 'waterActions') {
      const farmer = ws.farmers.find((f) => f.id === record.farmerId);
      if (['out_of_range', 'suspicious_move'].includes(str(record.antiFraudFlag))) {
        groupAlert(
          ws,
          'notifyNewPhoto',
          false,
          `📍 Shubhali GPS: ${str(record.operatorName)} (#${str(record.tabletId)}), ${str(record.farmerName)} ${str(record.contourNumber)}\nDaladan masofa: ${m3(num(record.distanceFromContourM))} m`
        );
      }
      // With a photo the message is sent when the photo arrives, right after the action
      const chatId = farmerChat(ws, farmer);
      if (chatId && farmer && !record.hasPhoto) void deps.sendText(chatId, actionText(record, farmer));
    } else if (collection === 'photoProofs') {
      const action = ws.waterActions.find((a) => a.id === record.actionId);
      const farmer = ws.farmers.find((f) => f.id === record.farmerId);
      const chatId = farmerChat(ws, farmer);
      if (chatId && farmer && action) void deps.sendPhoto(chatId, record.id, actionText(action, farmer));
      groupAlert(
        ws,
        'notifyNewPhoto',
        false,
        `📷 Yangi foto-isbot: ${str(record.farmerName)}\n${str(record.reason)}\n${str(record.operatorName)} (#${str(record.tabletId)})`
      );
    }
  }

  function heartbeat(uid: string, displayName: string, tabletId: string, raw: Record<string, unknown>): void {
    const optional = (v: unknown, min: number, max: number): number | null =>
      typeof v === 'number' && v >= min && v <= max ? v : null;
    const battery = optional(raw.batteryPercent, 0, 100);
    presence.set(uid, {
      uid,
      batteryPercent: battery,
      networkType: str(raw.networkType).slice(0, 20),
      lat: optional(raw.lat, -90, 90),
      lng: optional(raw.lng, -180, 180),
      gpsAccuracy: optional(raw.gpsAccuracy, 0, 100_000),
      lastSeen: Date.now(),
    });
    if (battery === null) return;
    if (battery >= 25) lowBatteryNotified.delete(uid);
    const ws = deps.getWorkspace();
    if (ws && battery < 15 && !raw.charging && !lowBatteryNotified.has(uid)) {
      lowBatteryNotified.add(uid);
      groupAlert(ws, 'notifyLowBattery', true, `🔋 Batareya kam: ${displayName} (#${tabletId}) — ${battery}%`);
    }
  }

  function totalUsed(ws: AutomationWorkspace, now: number): number {
    return Math.round(ws.farmers.reduce((s, f) => s + liveUsedM3(f, now), 0));
  }

  function currentPoint(ws: AutomationWorkspace, now: number): HistoryPoint {
    return {
      t: now,
      used: totalUsed(ws, now),
      hp: Object.fromEntries(ws.hydroposts.map((h) => [h.id, num(h.flowRateLps)])),
    };
  }

  function usedSince(ws: AutomationWorkspace, since: number, now: number): number {
    const points = [...state.history.filter((p) => p.t >= since), currentPoint(ws, now)];
    let sum = 0;
    for (let i = 1; i < points.length; i += 1) sum += Math.max(0, points[i].used - points[i - 1].used);
    return sum;
  }

  function buildReport(ws: AutomationWorkspace, title: string, since: number, now: number): string {
    const limit = ws.farmers.reduce((s, f) => s + num(f.seasonalLimitM3), 0);
    const used = totalUsed(ws, now);
    const over = ws.farmers.filter((f) => num(f.seasonalLimitM3) > 0 && liveUsedM3(f, now) > num(f.seasonalLimitM3));
    const actions = ws.waterActions.filter((a) => Date.parse(str(a.createdAt)) >= since);
    const debt = ws.invoices.reduce((s, i) => s + num(i.debtAmount), 0);
    return [
      `📊 ${title} (${tashkentIso(now).slice(0, 10)})`,
      `Davr sarfi: ${m3(usedSince(ws, since, now))} m³`,
      `Mavsumiy sarf: ${m3(used)} / ${m3(limit)} m³ (${limit ? Math.round((used / limit) * 100) : 0}%)`,
      `Ochiq dalalar: ${ws.farmers.filter((f) => f.status === 'open').length} / ${ws.farmers.length}`,
      `Amallar: ${actions.length}, foto bilan: ${actions.filter((a) => a.hasPhoto).length}`,
      `Faol avariyalar: ${ws.incidents.filter((i) => i.status !== 'resolved').length}`,
      `Limitdan oshgan: ${over.length}${over.length ? ` (${over.slice(0, 8).map((f) => str(f.contourNumber)).join(', ')})` : ''}`,
      `Qarzdorlik: ${m3(debt)} so‘m`,
    ].join('\n');
  }

  async function sendDueReports(ws: AutomationWorkspace, now: number): Promise<void> {
    const chatId = str(ws.settings.telegramGroupId).trim();
    if (!ws.settings.telegramEnabled || !chatId) return;
    const local = tashkentIso(now);
    const day = local.slice(0, 10);
    if (local.slice(11, 16) < (str(ws.settings.reportTime) || '20:00')) return;
    const midnight = Date.parse(`${day}T00:00:00Z`) - TASHKENT_OFFSET;
    if (ws.settings.reportDaily && state.lastDaily !== day) {
      const res = await deps.sendText(chatId, buildReport(ws, 'Kunlik hisobot', midnight, now));
      if (res.ok) state.lastDaily = day;
    }
    const isSunday = new Date(now + TASHKENT_OFFSET).getUTCDay() === 0;
    if (ws.settings.reportWeekly && isSunday && state.lastWeekly !== day) {
      const res = await deps.sendText(chatId, buildReport(ws, 'Haftalik hisobot', midnight - 6 * DAY, now));
      if (res.ok) state.lastWeekly = day;
    }
  }

  /** Runs once a minute. */
  async function tick(now = Date.now()): Promise<void> {
    let ws = deps.getWorkspace();
    if (!ws) return;
    const before = JSON.stringify({ ...state, history: state.history.at(-1)?.t });

    const day = tashkentIso(now).slice(0, 10);
    if (state.day !== day) {
      if (state.day) {
        deps.saveWorkspace({ ...ws, farmers: ws.farmers.map((f) => ({ ...f, todayUsedM3: 0 })) });
        ws = deps.getWorkspace()!;
      }
      state.day = day;
    }

    const last = state.history.at(-1);
    if (!last || Math.floor(last.t / HOUR) !== Math.floor(now / HOUR)) {
      state.history = [...state.history, currentPoint(ws, now)].slice(-HISTORY_POINTS);
    }

    const threshold = num(ws.settings.warningPercentThreshold) || 90;
    const alerts: Rec[] = [];
    for (const f of ws.farmers) {
      const limit = num(f.seasonalLimitM3);
      const pct = limit > 0 ? (liveUsedM3(f, now) / limit) * 100 : 0;
      if (pct < threshold) {
        delete state.limitNotified[f.id];
        continue;
      }
      if (state.limitNotified[f.id]) continue;
      state.limitNotified[f.id] = true;
      const text = `⚠️ Suv limiti ${Math.round(pct)}%: ${str(f.farmName)} (${str(f.contourNumber)})\n${m3(liveUsedM3(f, now))} / ${m3(limit)} m³`;
      groupAlert(ws, 'notifyLimit90', true, text);
      const chatId = farmerChat(ws, f);
      if (chatId) void deps.sendText(chatId, text);
      alerts.push({
        id: `ntf_limit_${f.id}_${now}`,
        targetUid: str(f.assignedOperatorUid),
        targetTabletId: str(f.assignedTabletId),
        senderUid: 'system',
        senderName: 'Tizim',
        kind: 'alert',
        body: text.replace('⚠️ ', ''),
        read: false,
        createdAt: new Date(now).toISOString(),
      });
    }
    if (alerts.length > 0) {
      deps.saveWorkspace({ ...ws, notifications: [...alerts, ...ws.notifications].slice(0, 300) });
    }

    await sendDueReports(deps.getWorkspace()!, now);
    if (JSON.stringify({ ...state, history: state.history.at(-1)?.t }) !== before) deps.saveState(state);
  }

  return {
    onCreated,
    heartbeat,
    tick,
    getPresence: () => {
      const now = Date.now();
      return [...presence.values()].map((p) => ({ ...p, isOnline: now - p.lastSeen < ONLINE_MS }));
    },
    getHistory: () => {
      const ws = deps.getWorkspace();
      return ws ? [...state.history, currentPoint(ws, Date.now())] : state.history;
    },
  };
}

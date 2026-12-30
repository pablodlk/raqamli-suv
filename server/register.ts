// The register of staff and their farmers, loaded from a file. Loading it again adds only what is missing.

type Rec = { id: string; [key: string]: unknown };

export const REGISTER_FORMAT = 'raqamli-suv-royxat';

export interface RegisterStaff {
  id: string;
  name: string;
  phone: string;
  tabletId: string;
  /** Chosen beforehand; without them the server makes its own. */
  login: string;
  password: string;
  /** First and last canal of a head of canals. */
  canals: [number, number] | null;
}

export interface RegisterFarmer {
  id: string;
  /** Place in the list, shown until the field gets its contour number. */
  no: number;
  name: string;
  /** One or two IDs of staff; empty while nobody is named. */
  staff: string[];
}

export interface Register {
  staff: RegisterStaff[];
  farmers: RegisterFarmer[];
}

const ID_RE = /^[a-zA-Z0-9_-]{1,96}$/;
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const rows = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.map((x) => (typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {})) : [];

/** Null unless every line is sound, so that a damaged file changes nothing. */
export function parseRegister(raw: unknown, canalCount: number): Register | null {
  const source = raw as { format?: unknown; staff?: unknown; farmers?: unknown } | null;
  if (source?.format !== REGISTER_FORMAT) return null;
  const staff = rows(source.staff).map((s): RegisterStaff => ({
    id: text(s.id, 97),
    name: text(s.name, 80),
    phone: text(s.phone, 20),
    tabletId: text(s.tabletId, 40),
    login: text(s.login, 60),
    password: typeof s.password === 'string' ? s.password : '',
    canals: Array.isArray(s.canals) ? [Number(s.canals[0]), Number(s.canals[1])] : null,
  }));
  const farmers = rows(source.farmers).map((f): RegisterFarmer => ({
    id: text(f.id, 97),
    no: Number(f.no),
    name: text(f.name, 120),
    staff: Array.isArray(f.staff) ? f.staff.map(String) : [],
  }));
  const ids = new Set(staff.map((s) => s.id));
  const sound =
    staff.length > 0 &&
    staff.length <= 300 &&
    farmers.length <= 5000 &&
    ids.size === staff.length &&
    new Set(farmers.map((f) => f.id)).size === farmers.length &&
    staff.every(
      (s) =>
        ID_RE.test(s.id) &&
        s.name.length >= 3 &&
        !s.login.includes('@') &&
        (!s.login || (s.login.length >= 3 && s.password.length >= 6)) &&
        (!s.canals || (s.canals.every((n) => Number.isInteger(n) && n >= 1 && n <= canalCount) && s.canals[0] <= s.canals[1]))
    ) &&
    farmers.every((f) => ID_RE.test(f.id) && f.name && Number.isInteger(f.no) && f.no > 0 && f.staff.length <= 2 && f.staff.every((id) => ids.has(id)));
  return sound ? { staff, farmers } : null;
}

interface Lists {
  farmers: Rec[];
  operators: Rec[];
  hydroposts: Rec[];
}

const sameName = (a: unknown, b: string): boolean => String(a).trim().toLowerCase() === b.toLowerCase();

/** Adds the missing staff and farmers, and names the staff of farmers who have nobody. All else that is already there stays. */
export function mergeRegister(
  ws: Lists,
  register: Register,
  now: string
): Lists & { uidOf: Map<string, string>; addedStaff: number; addedFarmers: number; assigned: number } {
  const operators = [...ws.operators];
  const uidOf = new Map<string, string>();
  for (const s of register.staff) {
    const known = operators.find((o) => o.id === s.id) ?? operators.find((o) => o.role === 'operator' && sameName(o.displayName, s.name));
    uidOf.set(s.id, String(known?.uid ?? s.id));
    if (known) {
      // The list in the code has no phone numbers; the file brings them later
      if (!known.phone && s.phone) operators[operators.indexOf(known)] = { ...known, phone: s.phone, updatedAt: now };
      continue;
    }
    operators.push({
      id: s.id,
      uid: s.id,
      displayName: s.name,
      role: 'operator',
      tabletId: '',
      phone: s.phone,
      registered: true,
      assignedMassif: '',
      createdAt: now,
      updatedAt: now,
    });
  }
  const person = (id: string | undefined) => {
    const op = id && operators.find((o) => o.uid === uidOf.get(id));
    return op ? { uid: String(op.uid), name: String(op.displayName), tabletId: String(op.tabletId ?? '') } : { uid: '', name: '', tabletId: '' };
  };

  const staffFields = (ids: string[]) => {
    const [first, second] = [person(ids[0]), person(ids[1])];
    return {
      assignedOperatorUid: first.uid,
      assignedOperatorName: first.name,
      assignedTabletId: first.tabletId,
      ...(second.uid ? { secondOperatorUid: second.uid, secondOperatorName: second.name } : {}),
    };
  };

  const listed = new Map(register.farmers.map((f) => [f.id, f]));
  let assigned = 0;
  const known = ws.farmers.map((f) => {
    const staff = listed.get(f.id)?.staff ?? [];
    if (f.assignedOperatorUid || f.secondOperatorUid || staff.length === 0) return f;
    assigned += 1;
    return { ...f, ...staffFields(staff), updatedAt: now };
  });
  const farmerIds = new Set(ws.farmers.map((f) => f.id));
  const added = register.farmers
    .filter((f) => !farmerIds.has(f.id))
    .map((f): Rec => {
      return {
        id: f.id,
        name: f.name,
        farmName: f.name,
        contourNumber: `#F-${String(f.no).padStart(3, '0')}`,
        massif: '',
        areaHa: 0,
        cropType: '',
        ...staffFields(f.staff),
        seasonalLimitM3: 0,
        usedM3: 0,
        todayUsedM3: 0,
        flowRateLps: 0,
        status: 'closed',
        sessionStartMs: 0,
        accumulatedSeconds: 0,
        lastReason: '',
        lat: 0,
        lng: 0,
        createdAt: now,
        updatedAt: now,
      };
    });

  // Canals somebody real already runs are left to them
  const hydroposts = ws.hydroposts.map((h) => {
    const chief = register.staff.find((s) => s.canals && Number(h.canalNo) >= s.canals[0] && Number(h.canalNo) <= s.canals[1]);
    const current = String(h.responsibleUid ?? '');
    if (!chief || (current && !current.startsWith('demo_'))) return h;
    const { uid, name } = person(chief.id);
    return { ...h, responsibleUid: uid, responsibleName: name, previousUid: current, responsibleSince: now, updatedAt: now };
  });

  return {
    farmers: [...known, ...added],
    operators,
    hydroposts,
    uidOf,
    addedStaff: operators.length - ws.operators.length,
    addedFarmers: added.length,
    assigned,
  };
}

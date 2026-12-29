export type UserRole = 'admin' | 'dispatcher' | 'operator';

export type FarmerStatus = 'open' | 'paused' | 'closed' | 'over_limit';
/** `measure`: the flow of an open field was measured again; the irrigation goes on. */
export type ActionType = 'open' | 'pause' | 'close' | 'measure';
export type AntiFraudFlag = 'verified' | 'out_of_range' | 'time_restricted' | 'low_accuracy' | 'suspicious_move' | 'no_place';
export type HydropostKind = 'auto_ultrasonic' | 'auto_radar' | 'mechanical';
export type HydropostStatus = 'normal' | 'warning' | 'critical';
export type IncidentKind = 'outage' | 'planned';
export type IncidentStatus = 'in_progress' | 'monitored' | 'resolved';
export type NotificationKind = 'task' | 'battery_reminder' | 'message' | 'alert';

export type DashboardSection =
  | 'overview'
  | 'live'
  | 'requests'
  | 'fields'
  | 'farmers'
  | 'schedule'
  | 'tablets'
  | 'hydroposts'
  | 'incidents'
  | 'photos'
  | 'analytics'
  | 'settings';

export type WorkspaceMode = 'dashboard' | 'tablet';

export interface UserProfile {
  id: string;
  uid: string;
  displayName: string;
  role: UserRole;
  /** Empty until the worker gets a login. */
  tabletId: string;
  phone?: string;
  /** From the staff register: stays there when the login is deleted. */
  registered?: boolean;
  assignedMassif: string;
  batteryPercent?: number;
  isOnline?: boolean;
  networkType?: string;
  lastLat?: number;
  lastLng?: number;
  gpsAccuracy?: number;
  todayActionsCount?: number;
  assignedFarmersCount?: number;
  lastSyncAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface CropPlot {
  id: string;
  cropType: string;
  areaHa: number;
  color?: string;
}

export interface Farmer {
  id: string;
  name: string;
  farmName: string;
  contourNumber: string;
  massif: string;
  areaHa: number;
  cropType: string;
  cropPlots?: CropPlot[];
  polygonPoints?: LatLngPoint[];
  /** The control place this field takes its water from. */
  hydropostId?: string;
  /** Where the water is really opened, when that is away from the field; accepted by staff. */
  gateLat?: number;
  gateLng?: number;
  assignedOperatorUid: string;
  assignedOperatorName: string;
  assignedTabletId: string;
  /** Some fields are looked after by two people. */
  secondOperatorUid?: string;
  secondOperatorName?: string;
  /** 0 while not known, like areaHa, lat and lng. */
  seasonalLimitM3: number;
  usedM3: number;
  todayUsedM3: number;
  flowRateLps: number;
  status: FarmerStatus;
  sessionStartMs?: number;
  accumulatedSeconds?: number;
  plannedDurationDays?: number;
  plannedEndMs?: number;
  lastReason?: string;
  lat: number;
  lng: number;
  /** Kept by the server: irrigations started this season. */
  irrigationCount?: number;
  telegramChatId?: string;
  /** The worker who put this field on the map from a tablet. */
  addedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WaterAction {
  id: string;
  farmerId: string;
  farmerName: string;
  farmName: string;
  contourNumber: string;
  massif: string;
  operatorUid: string;
  operatorName: string;
  tabletId: string;
  actionType: ActionType;
  reason: string;
  volumeM3: number;
  flowRateLps: number;
  durationSeconds: number;
  plannedDurationDays?: number;
  hasPhoto: boolean;
  photoProofId?: string;
  lat: number;
  lng: number;
  gpsAccuracy: number;
  antiFraudFlag: AntiFraudFlag;
  distanceFromContourM?: number;
  syncedFromOffline: boolean;
  createdAt: string;
}

/** What a worker enters on opening or measuring. */
export interface FlowEntry {
  flowRateLps: number;
  plannedDurationDays: number;
  reason: string;
}

/** A mistyped entry put right: `applied` at once by the worker, the others through the admin. */
export interface FlowCorrection {
  id: string;
  farmerId: string;
  farmerName: string;
  farmName: string;
  contourNumber: string;
  massif: string;
  actionId: string;
  operatorUid: string;
  operatorName: string;
  tabletId: string;
  before: FlowEntry;
  after: FlowEntry;
  note: string;
  status: 'applied' | 'pending' | 'approved' | 'rejected';
  decidedBy?: string;
  decidedAt?: string;
  createdAt: string;
}

export interface PhotoProof {
  id: string;
  actionId: string;
  farmerId: string;
  farmerName: string;
  operatorUid: string;
  operatorName: string;
  tabletId: string;
  massif: string;
  actionType: ActionType;
  reason: string;
  /** 2, 3, ... for further pictures of the same action; the main one has none. */
  part?: number;
  /** Set when the picture is of a canal; then there is no farmer and farmerName is the canal. */
  canalId?: string;
  lat: number;
  lng: number;
  gpsAccuracy: number;
  dataUrl: string;
  capturedAtLabel: string;
  createdAt: string;
}

/** Water the head of a canal gives to one farmer. */
export interface CanalShare {
  farmerId: string;
  lps: number;
}

export type CanalLogKind = 'open' | 'change' | 'pause' | 'close';

/** How a canal stood from this moment until its next record. */
export interface CanalLogEntry {
  id: string;
  canalId: string;
  canalNo: number;
  chiefUid: string;
  chiefName: string;
  at: string;
  kind: CanalLogKind;
  flowRateLps: number;
  populationLps: number;
  shares: CanalShare[];
  /** Invented; cleared together with the other samples. */
  demo?: boolean;
}

export interface Hydropost {
  id: string;
  name: string;
  code: string;
  /** Empty for the main canal; every other canal is fed by it. */
  parentPostId?: string;
  /** 1 to 90; the main canal has none. */
  canalNo?: number;
  /** Stopped for a while, as opposed to closed. */
  paused?: boolean;
  shares?: CanalShare[];
  lastFlowLps?: number;
  openedAt?: string;
  /** Live picture of the last opening, change, stop or closing. */
  photoId?: string;
  kind: HydropostKind;
  massif: string;
  flowRateLps: number;
  maxFlowRateLps: number;
  waterLevelCm: number;
  pressureBar: number;
  gateOpenPercent: number;
  status: HydropostStatus;
  /** Water given to the population from this place. */
  populationLps?: number;
  responsibleUid?: string;
  responsibleName?: string;
  /** Since when, and who before: work done offline before the change still counts. */
  responsibleSince?: string;
  previousUid?: string;
  measuredAt?: string;
  measuredBy?: string;
  /** Written cause of a loss, and how large the loss was then. */
  lossReason?: string;
  lossReasonLps?: number;
  lossReasonBy?: string;
  /** Invented readings; cleared together with the other samples. */
  demo?: boolean;
  updatedAt: string;
}

export interface IncidentTimelineEntry {
  at: string;
  label: string;
  actor: string;
  note?: string;
}

export interface Incident {
  id: string;
  code: string;
  locationLabel: string;
  massif: string;
  kind: IncidentKind;
  reason: string;
  responsibleUid?: string;
  responsibleName: string;
  tabletId: string;
  status: IncidentStatus;
  savedVolumeM3: number;
  startedLabel: string;
  brigadeDispatched?: boolean;
  resolvedAt?: string;
  timeline?: IncidentTimelineEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface SystemSettings {
  // The three tariff fields are unused; the Firestore rules still require them
  baseTariff: number;
  overLimitMultiplier: number;
  overLimitTariff: number;
  defaultSeasonalLimitM3: number;
  warningPercentThreshold: number;
  blockGallery: boolean;
  requireGpsStamp: boolean;
  offlineSyncEnabled: boolean;
  workHoursEnabled: boolean;
  workHoursStart?: string;
  workHoursEnd?: string;
  deviceBindingEnabled: boolean;
  geofenceMaxMeters: number;
  /** Share of the arrived water that may go missing before it is reported. */
  lossNormPercent?: number;
  telegramEnabled?: boolean;
  telegramGroupId?: string;
  notifyOutage?: boolean;
  notifyLowBattery?: boolean;
  notifyLimit90?: boolean;
  notifyNewPhoto?: boolean;
  notifyFarmers?: boolean;
  reportDaily?: boolean;
  reportWeekly?: boolean;
  reportTime?: string;
  updatedBy?: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  action: string;
  target: string;
  summary: string;
  createdAt: string;
}

export interface NotificationMessage {
  id: string;
  targetUid: string;
  targetTabletId: string;
  senderUid: string;
  senderName: string;
  kind: NotificationKind;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface OfflinePendingAction {
  localId: string;
  farmerId: string;
  farmerName: string;
  farmName: string;
  contourNumber: string;
  massif: string;
  operatorUid: string;
  operatorName: string;
  tabletId: string;
  actionType: ActionType;
  reason: string;
  volumeM3: number;
  flowRateLps: number;
  durationSeconds: number;
  lat: number;
  lng: number;
  gpsAccuracy: number;
  antiFraudFlag: AntiFraudFlag;
  distanceFromContourM: number;
  photoDataUrl: string;
  capturedAtLabel: string;
  createdAt: string;
  nextStatus: FarmerStatus;
  nextSessionStartMs: number;
  nextAccumulatedSeconds: number;
  nextPlannedDurationDays?: number;
  nextPlannedEndMs?: number;
  nextCropType?: string;
  nextCropPlots?: CropPlot[];
  nextTodayUsedM3: number;
  nextUsedM3: number;
  nextFlowRateLps: number;
  kind?: 'water_action' | 'crop_update';
}

export type ScheduleStatus = 'planned' | 'active' | 'done' | 'missed';

export interface IrrigationSchedule {
  id: string;
  farmerId: string;
  farmerName: string;
  farmName: string;
  contourNumber: string;
  massif: string;
  hydropostId?: string;
  hydropostName: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  plannedM3: number;
  operatorUid?: string;
  operatorName: string;
  status: ScheduleStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ManagedAccount {
  id: string;
  uid: string;
  login: string;
  displayName: string;
  role: UserRole;
  tabletId: string;
  assignedMassif: string;
  disabled: boolean;
  deviceBound?: boolean;
  createdAt: string;
  updatedAt: string;
}

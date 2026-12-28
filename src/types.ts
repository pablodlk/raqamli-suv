export type UserRole = 'admin' | 'dispatcher' | 'operator';

export type FarmerStatus = 'open' | 'paused' | 'closed' | 'over_limit';
export type ActionType = 'open' | 'pause' | 'close';
export type AntiFraudFlag = 'verified' | 'out_of_range' | 'time_restricted' | 'low_accuracy' | 'suspicious_move';
export type HydropostKind = 'auto_ultrasonic' | 'auto_radar' | 'mechanical';
export type HydropostStatus = 'normal' | 'warning' | 'critical';
export type IncidentKind = 'outage' | 'planned';
export type IncidentStatus = 'in_progress' | 'monitored' | 'resolved';
export type PaymentMethod = 'bank' | 'electronic' | 'cash';
export type InvoiceStatus = 'paid' | 'partial' | 'unpaid';
export type NotificationKind = 'task' | 'battery_reminder' | 'message' | 'alert';

export type DashboardSection =
  | 'overview'
  | 'fields'
  | 'farmers'
  | 'schedule'
  | 'tablets'
  | 'hydroposts'
  | 'billing'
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
  tabletId: string;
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
  hydropostId?: string;
  assignedOperatorUid: string;
  assignedOperatorName: string;
  assignedTabletId: string;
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
  paidAmountSum?: number;
  telegramChatId?: string;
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
  lat: number;
  lng: number;
  gpsAccuracy: number;
  dataUrl: string;
  capturedAtLabel: string;
  createdAt: string;
}

export interface Hydropost {
  id: string;
  name: string;
  code: string;
  parentPostId?: string;
  kind: HydropostKind;
  massif: string;
  flowRateLps: number;
  maxFlowRateLps: number;
  waterLevelCm: number;
  pressureBar: number;
  gateOpenPercent: number;
  status: HydropostStatus;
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

export interface BillingInvoice {
  id: string;
  farmerId: string;
  farmerName: string;
  farmName: string;
  massif: string;
  contourNumber: string;
  periodLabel: string;
  volumeM3: number;
  limitM3: number;
  overLimitM3: number;
  baseTariff: number;
  overTariff: number;
  totalAmount: number;
  paidAmount: number;
  debtAmount: number;
  paymentMethod: PaymentMethod;
  status: InvoiceStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SystemSettings {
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
  kpiBonusSum?: number;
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

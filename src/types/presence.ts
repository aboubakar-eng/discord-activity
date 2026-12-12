export type ActivityTypeCode = 0 | 2 | 3 | 5;
// 0 = Playing (يلعب), 2 = Listening (يستمع), 3 = Watching (يشاهد), 5 = Competing (يتنافس)

export type TimestampMode =
  | 'cumulative'
  | 'now'
  | 'since_connection'
  | 'since_app_start'
  | 'local_time'
  | 'custom_start'
  | 'countdown'
  | 'none';

export type StatusDisplayType = 0 | 1 | 2;
// 0 = Application Name, 1 = State (السطر الثاني), 2 = Details (السطر الأول)

export interface ActivityButton {
  label: string;
  url: string;
}

export interface ActivityPreset {
  id: string;
  presetName: string;
  applicationId: string;
  appName: string;
  activityType: ActivityTypeCode;
  statusDisplayType?: StatusDisplayType;
  customHeader?: string;
  details: string;
  detailsUrl?: string;
  state: string;
  stateUrl?: string;
  timestampMode: TimestampMode;
  accumulatedSeconds: number;
  customStartIso: string;
  customEndIso: string;
  customEndEnabled?: boolean;
  largeImage: string;
  largeText: string;
  largeUrl?: string;
  smallImage: string;
  smallText: string;
  smallUrl?: string;
  partyEnabled: boolean;
  partyEmoji?: string;
  partySize: number;
  partyMax: number;
  buttons: ActivityButton[];
  updatedAt: string;
}

export interface DiscordUserProfile {
  id: string;
  username: string;
  globalName: string;
  avatarUrl: string | null;
  bannerColor: string;
  authenticated: boolean;
  source?: 'oauth' | 'ipc';
}

export interface RpcStatusResponse {
  ipcConnected: boolean;
  ipcClientId: string | null;
  ipcConnectedAt?: number | null;
  appStartedAt?: number;
  ipcUser: DiscordUserProfile | null;
  activePresetId: string | null;
  activeStartedAt: number | null;
  platform: string;
  lastError: string | null;
  isLocalhostRuntime: boolean;
  savedPreset?: ActivityPreset | null;
}

export type ActivityTypeCode = 0 | 2 | 3 | 5;
// 0 = Playing (يلعب), 2 = Listening (يستمع), 3 = Watching (يشاهد), 5 = Competing (يتنافس)

export type TimestampMode = 'now' | 'cumulative' | 'custom_start' | 'countdown' | 'none';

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
  customHeader?: string;
  details: string;
  state: string;
  timestampMode: TimestampMode;
  accumulatedSeconds: number;
  customStartIso: string;
  customEndIso: string;
  largeImage: string;
  largeText: string;
  smallImage: string;
  smallText: string;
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
  ipcUser: DiscordUserProfile | null;
  activePresetId: string | null;
  activeStartedAt: number | null;
  platform: string;
  lastError: string | null;
  isLocalhostRuntime: boolean;
  savedPreset?: ActivityPreset | null;
}

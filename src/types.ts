import type { Analysis, Challenge, Sample, Api } from '../vendor/lmfpd-sdk/index.js';
export type { Analysis, Challenge, Sample, Api };
export const MAX_TARGETS = 24;
export const DEFAULT_INTERVAL_MINUTES = 5 * 60;
export const MAX_INTERVAL_MINUTES = 10_080;
export const ACCOUNT_MONITOR_ID = 'account-monitor';
export interface Model {
  id: string;
  name: string;
  provider: string;
  efforts: string[];
  nativeEndpoints: string[];
}
export interface Account {
  id: string;
  name: string;
  provider: string;
}
export interface Target {
  model: string;
  /** The account the samples are pinned to: Magpie's own name for it (its user, an email or a login), which routing rests and matches it by. */
  account?: string;
  /** Its name as the page listed it, when the catalog had it. */
  accountName?: string;
}
export interface RunConfig {
  targets: Target[];
  /** The account every target is pinned to, and its name; absent in jobs saved before 0.2.2 and when the targets differ. */
  account?: string;
  accountName?: string;
  api: Api | 'auto';
  effort: string;
  serviceTier: 'default' | 'flex' | 'fast' | 'ultrafast';
  strict: boolean;
  targetParallel: number;
  sampleParallel: number;
  deadlineSeconds: number;
  /** History records names only; header values stay in the active run. */
  headerNames?: string[];
}
export type RunRequest = RunConfig & { headers?: Record<string, string> };
export type RunSettings = Omit<RunConfig, 'targets' | 'account' | 'accountName' | 'headerNames'>;
export interface PresetInput {
  name: string;
  intervalMinutes: number;
  config: RunConfig;
}
export interface Preset extends PresetInput {
  savedAt?: number;
  id: string;
  nextRunAt: number | null;
  lastAttemptAt?: number;
  error?: string;
  monitorModels?: string[];
  recheck?: { at: number; targets: (Target & { resultId: string })[] };
  policy?: import('./monitor-policy').MonitorPolicy;
  usage?: { day: string; rounds: number };
}
export interface Provenance {
  session: string;
  requestedModel: string;
  provider?: string;
  model?: string;
  route?: unknown;
  routeError?: string;
  mismatch?: boolean;
  streamNormalization?: 'chat-done-after-stop';
}
export type VerdictStatus = 'normal' | 'degraded' | 'pending' | 'failed';
export type MonitorStatus = VerdictStatus | 'high' | 'volatile' | 'recovering' | 'drift';
export type ManualVerdict = Exclude<VerdictStatus, 'failed'>;
export type VerdictReason =
  | 'match'
  | 'different'
  | 'uncertain'
  | 'missing-reference'
  | 'insufficient'
  | 'route-mismatch'
  | 'run-failed'
  | 'cancelled';
export interface AccountVerdict {
  automatic: VerdictStatus;
  reason: VerdictReason;
  expected?: { model: string; probability: number };
  best?: { model: string; probability: number };
  override?: { status: ManualVerdict; updatedAt: string };
}
export interface TargetResult {
  id: string;
  target: Target;
  api: Api;
  state: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  samples: Sample[];
  provenance: Provenance[];
  analysis: Analysis | null;
  error: string | null;
  verdict?: AccountVerdict;
}
export interface Job {
  id: string;
  createdAt: string;
  finishedAt?: string;
  alert?: 'unread' | 'read';
  changes?: { resultId: string; from?: MonitorStatus; to: MonitorStatus }[];
  roundId?: string;
  batch?: { index: number; total: number; accounts: number };
  targeted?: boolean;
  state: 'queued' | 'running' | 'completed' | 'cancelled' | 'failed' | 'interrupted';
  config: RunConfig;
  challenges: Challenge[];
  results: TargetResult[];
  bank: { builtAt: string; sdk: string };
  error?: string;
  demo?: boolean;
  preset?: { id: string; name: string };
}
export type BankUpdate =
  { state: 'idle' | 'local' | 'current' | 'updated' } | { state: 'failed'; error: string };
export interface MonitorDraft {
  settings?: RunSettings;
  base: number;
  ids: string[];
  minutes: string;
  policy: import('./monitor-policy').MonitorPolicy;
}
export interface Bootstrap {
  monitorDraft?: MonitorDraft;
  version: string;
  demo: boolean;
  models: Model[];
  accounts: Account[];
  jobs: Job[];
  presets: Preset[];
  historyRevision: number;
  monitorRunning: boolean;
  bank: { builtAt: string; modelCount?: number } | null;
  bankStatus: { state: 'missing' | 'cached' | 'ready' };
  bankUpdate: BankUpdate;
  localBank: boolean;
  gateway: { url: string; reachable: boolean; error?: string };
  bankError?: string;
}
export type Updates = Pick<Bootstrap, 'presets' | 'historyRevision' | 'monitorRunning'> & {
  jobs?: Job[];
  catalog?: Pick<Bootstrap, 'models' | 'accounts'>;
};
export type BankCheckResponse = Pick<Bootstrap, 'bank' | 'bankStatus' | 'bankUpdate'> & {
  checkAgainInMs: number | null;
};

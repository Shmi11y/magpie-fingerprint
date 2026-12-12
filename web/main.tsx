import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { homepage, version as buildVersion } from '../package.json';
import {
  SquaresFour,
  Fingerprint,
  Clock,
  Info,
  ArrowClockwise,
  ArrowSquareOut,
  CaretDown,
  Check,
  CheckCircle,
  CircleNotch,
  Clipboard,
  ClockCounterClockwise,
  Database,
  DownloadSimple,
  GithubLogo,
  Lightning,
  List,
  ListChecks,
  MagnifyingGlass,
  Moon,
  Monitor,
  Play,
  SlidersHorizontal,
  Stack,
  Stop,
  Sun,
  Trash,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type {
  BankCheckResponse,
  Bootstrap,
  Job,
  ManualVerdict,
  Model,
  Preset,
  PresetInput,
  RunConfig,
  RunRequest,
  Target,
  TargetResult,
  Updates,
} from '../src/types';
import { MAX_INTERVAL_MINUTES, MAX_TARGETS } from '../src/types';
import { resolveAccount } from '../src/accounts';
import { parseRequestHeaders } from '../src/request-headers';
import { headerPresets, presetHeaderText } from '../src/header-presets';
import { embedded, subscribeTheme } from './magpie';
import { AppMenu } from './AppMenu';
import { ACCOUNT_MONITOR_ID } from '../src/types';
import { MonitorSettings, type MonitorAction } from './monitor-settings';
import { AccountVerdicts, VerdictBadge, VerdictEditor, VerdictEvidence } from './account-verdict';
import { localeFor, type Locale } from './locale';
import './vendor/magpie-ui.css';
import './style.css';
import './lab.css';
import { SamplePlot, AlertCenter } from './telemetry';

declare global {
  interface Window {
    __FINGERPRINT__?: { token?: string; initialProvider?: string; theme?: string; lang?: string };
  }
}
const apiUrl = (path: string) => new URL(path.replace(/^\//, ''), document.baseURI).toString();
const token = () => window.__FINGERPRINT__?.token;
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (token()) headers.set('Authorization', `Bearer ${token()}`);
  if (init?.body) headers.set('content-type', 'application/json');
  const r = await fetch(apiUrl(path), { ...init, headers });
  if (r.status === 401) location.reload();
  if (!r.ok) {
    const data = await r.json().catch(() => null);
    throw new Error(data?.error || `${r.status} ${r.statusText}`);
  }
  return r.json();
}
type Text = {
  locale: Locale;
  detect: string;
  history: string;
  about: string;
  settings: string;
  ready: string;
  offline: string;
  start: string;
  cancel: string;
  search: string;
  selected: string;
  noModels: string;
  provider: string;
  model: string;
  account: string;
  protocol: string;
  effort: string;
  tier: string;
  strict: string;
  targetParallel: string;
  sampleParallel: string;
  deadline: string;
  estimated: string;
  live: string;
  results: string;
  candidates: string;
  details: string;
  export: string;
  demo: string;
  clear: string;
  completed: string;
  running: string;
  failed: string;
  queued: string;
  cancelled: string;
};
const zh: Text = {
  locale: 'zh-Hans',
  detect: '指纹检测',
  history: '检测历史',
  about: '关于',
  settings: '运行设置',
  ready: '服务已连接',
  offline: '服务离线',
  start: '开始检测',
  cancel: '取消任务',
  search: '搜索模型',
  selected: '已选择',
  noModels: '暂无可用模型',
  provider: '提供商',
  model: '模型',
  account: '账号',
  protocol: '协议',
  effort: '推理强度',
  tier: '服务等级',
  strict: '完整样本',
  targetParallel: '模型并行',
  sampleParallel: '样本并行',
  deadline: '超时（秒）',
  estimated: '预计请求',
  live: '实时进度',
  results: '检测结果',
  candidates: '候选排名',
  details: '样本详情',
  export: '导出 JSON',
  demo: '示例数据',
  clear: '清空选择',
  completed: '已完成',
  running: '运行中',
  failed: '失败',
  queued: '排队中',
  cancelled: '已取消',
};
const zhHant: Text = {
  locale: 'zh-Hant',
  detect: '指紋檢測',
  history: '檢測歷史',
  about: '關於',
  settings: '執行設定',
  ready: '服務已連線',
  offline: '服務離線',
  start: '開始檢測',
  cancel: '取消任務',
  search: '搜尋模型',
  selected: '已選擇',
  noModels: '暫無可用模型',
  provider: '提供者',
  model: '模型',
  account: '帳號',
  protocol: '協定',
  effort: '推理強度',
  tier: '服務等級',
  strict: '完整樣本',
  targetParallel: '模型並行',
  sampleParallel: '樣本並行',
  deadline: '逾時（秒）',
  estimated: '預計請求',
  live: '即時進度',
  results: '檢測結果',
  candidates: '候選排名',
  details: '樣本詳情',
  export: '匯出 JSON',
  demo: '示例資料',
  clear: '清除選擇',
  completed: '已完成',
  running: '執行中',
  failed: '失敗',
  queued: '排隊中',
  cancelled: '已取消',
};
const en: Text = {
  locale: 'en',
  detect: 'Fingerprint',
  history: 'History',
  about: 'About',
  settings: 'Run settings',
  ready: 'Service connected',
  offline: 'Service offline',
  start: 'Start detection',
  cancel: 'Cancel job',
  search: 'Search models',
  selected: 'selected',
  noModels: 'No models available',
  provider: 'Provider',
  model: 'Model',
  account: 'Account',
  protocol: 'Protocol',
  effort: 'Reasoning effort',
  tier: 'Service tier',
  strict: 'Complete samples',
  targetParallel: 'Model parallelism',
  sampleParallel: 'Sample parallelism',
  deadline: 'Deadline (sec)',
  estimated: 'Estimated requests',
  live: 'Live progress',
  results: 'Results',
  candidates: 'Candidate ranking',
  details: 'Sample details',
  export: 'Export JSON',
  demo: 'Demo data',
  clear: 'Clear selection',
  completed: 'Completed',
  running: 'Running',
  failed: 'Failed',
  queued: 'Queued',
  cancelled: 'Cancelled',
};

const terminal = (state: string) => !['queued', 'running'].includes(state);
const integerInRange = (value: unknown, min: number, max: number) =>
  Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max;
const stateLabel = (t: Text, state: string) =>
  ({
    completed: t.completed,
    running: t.running,
    failed: t.failed,
    queued: t.queued,
    cancelled: t.cancelled,
    interrupted: t.locale === 'en' ? 'Interrupted' : t.locale === 'zh-Hant' ? '已中斷' : '已中断',
    scored: t.locale === 'en' ? 'Scored' : t.locale === 'zh-Hant' ? '已評分' : '已评分',
    partial: t.locale === 'en' ? 'Partial' : t.locale === 'zh-Hant' ? '部分樣本' : '部分样本',
    unscorable: t.locale === 'en' ? 'Unscorable' : t.locale === 'zh-Hant' ? '不可評分' : '不可评分',
    not_model:
      t.locale === 'en'
        ? 'Unexpected sequence'
        : t.locale === 'zh-Hant'
          ? '序列不符合檢測假設'
          : '序列不符合检测假设',
    complete: t.locale === 'en' ? 'Complete' : t.locale === 'zh-Hant' ? '完成' : '完成',
    truncated: t.locale === 'en' ? 'Truncated' : t.locale === 'zh-Hant' ? '已截斷' : '已截断',
    waiting: t.locale === 'en' ? 'Waiting' : t.locale === 'zh-Hant' ? '等待回應' : '等待响应',
    streaming: t.locale === 'en' ? 'Streaming' : t.locale === 'zh-Hant' ? '接收中' : '接收中',
  })[state] || state;
const localize = (t: Text, hans: string, hant: string, english: string) =>
  t.locale === 'en' ? english : t.locale === 'zh-Hant' ? hant : hans;
type PresetDraft = PresetInput & { id?: string };
const sections = ['detect', 'history', 'about'] as const;

function App() {
  const [lang, setLang] = useState<Locale>(() => {
    try {
      const saved = !embedded ? localStorage.getItem('fp-lang') : null;
      return localeFor(saved || window.__FINGERPRINT__?.lang);
    } catch {
      return localeFor(window.__FINGERPRINT__?.lang);
    }
  });
  const t = lang === 'en' ? en : lang === 'zh-Hant' ? zhHant : zh;
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>(() => {
    try {
      return (
        (!embedded && (localStorage.getItem('fp-theme') as any)) ||
        window.__FINGERPRINT__?.theme ||
        'system'
      );
    } catch {
      return (window.__FINGERPRINT__?.theme as 'light' | 'dark') || 'system';
    }
  });
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [error, setError] = useState('');
  const [section, setSection] = useState<(typeof sections)[number]>('detect');
  const [job, setJob] = useState<Job | null>(null);
  const [history, setHistory] = useState<Job[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [presetDraft, setPresetDraft] = useState<PresetDraft | null>(null);
  const [editingTargets, setEditingTargets] = useState<PresetDraft | null>(null);
  const [presetBusy, setPresetBusy] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  const historyRevision = useRef(-1);
  const updatesEpoch = useRef(0);
  const [query, setQuery] = useState('');
  const [provider, setProvider] = useState('all');
  const [selected, setSelected] = useState<Target[]>([]);
  const [accountChoice, setAccountChoice] = useState('');
  const [manualAccount, setManualAccount] = useState('');
  const [headerText, setHeaderText] = useState('');
  const [headerPresetId, setHeaderPresetId] = useState('');
  const headerPreset = headerPresets.find((preset) => preset.id === headerPresetId);
  const headerConfig = useMemo(() => {
    try {
      return { headers: parseRequestHeaders(headerText), error: '' };
    } catch (error) {
      return { headers: {}, error: error instanceof Error ? error.message : String(error) };
    }
  }, [headerText]);
  const [config, setConfig] = useState({
    api: 'auto',
    effort: '',
    serviceTier: 'default',
    strict: false,
    targetParallel: 2,
    sampleParallel: 3,
    deadlineSeconds: 300,
  } as any);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [scheduleRefresh, setScheduleRefresh] = useState(0);
  const [monitorRunning, setMonitorRunning] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [checkingBank, setCheckingBank] = useState(false);
  const bankCheckInFlight = useRef(false);
  const bankCheckTimer = useRef<number>(undefined);
  const pageMounted = useRef(false);
  const configValid =
    integerInRange(config.targetParallel, 1, 3) &&
    integerInRange(config.sampleParallel, 1, 3) &&
    integerInRange(config.deadlineSeconds, 10, 900);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const paint = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
    };
    paint();
    media.addEventListener('change', paint);
    try {
      if (!embedded) localStorage.setItem('fp-theme', theme);
    } catch {}
    return () => media.removeEventListener('change', paint);
  }, [theme]);
  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      if (!embedded) localStorage.setItem('fp-lang', lang);
    } catch {}
  }, [lang]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      const m = e.data;
      if (m?.magpie === 1 && m.event === 'action' && m.data?.provider?.id) {
        setManualOpen(true);
        setProvider(m.data.provider.id);
        setAccountChoice('');
        setManualAccount('');
        setSection('detect');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  useEffect(
    () =>
      subscribeTheme((next) => {
        setTheme(next.dark ? 'dark' : 'light');
        const locale = localeFor(next.lang);
        document.documentElement.lang = locale;
        setLang(locale);
      }),
    [],
  );
  const checkBank = async (force = false) => {
    if (!pageMounted.current || bankCheckInFlight.current) return;
    window.clearTimeout(bankCheckTimer.current);
    bankCheckInFlight.current = true;
    setCheckingBank(true);
    let checkAgainInMs: number | null = 15 * 60 * 1000;
    try {
      const result = await api<BankCheckResponse>(`api/bank/check${force ? '?force=1' : ''}`, {
        method: 'POST',
      });
      const { checkAgainInMs: delay, ...bank } = result;
      checkAgainInMs = delay;
      setBoot((current) => current && { ...current, ...bank, bankError: undefined });
    } catch (e) {
      setBoot(
        (current) =>
          current && {
            ...current,
            bankUpdate: { state: 'failed', error: String(e) },
          },
      );
    } finally {
      bankCheckInFlight.current = false;
      setCheckingBank(false);
      if (pageMounted.current && checkAgainInMs !== null)
        bankCheckTimer.current = window.setTimeout(() => void checkBank(), checkAgainInMs + 100);
    }
  };
  const applyUpdates = (data: Updates) => {
    if (data.historyRevision < historyRevision.current) return;
    setPresets(data.presets);
    setMonitorRunning(data.monitorRunning);
    const catalog = data.catalog;
    if (catalog)
      setBoot(
        (current) =>
          current && { ...current, ...catalog, gateway: { ...current.gateway, reachable: true } },
      );
    const jobs = data.jobs;
    if (!jobs) return;
    historyRevision.current = data.historyRevision;
    setHistory(jobs);
    const running = jobs.find((j) => !terminal(j.state));
    setJob((current) => {
      if (!current || (running && running.id !== current.id)) return running || null;
      const updated = jobs.find((j) => j.id === current.id);
      return updated ? (terminal(updated.state) ? updated : current) : null;
    });
  };
  const load = async () => {
    setError('');
    const epoch = updatesEpoch.current;
    try {
      const b = await api<Bootstrap>('api/bootstrap');
      setBoot(b);
      if (epoch === updatesEpoch.current) applyUpdates(b);
      if (window.__FINGERPRINT__?.initialProvider) {
        setManualOpen(true);
        setProvider(window.__FINGERPRINT__.initialProvider);
        setAccountChoice('');
        setManualAccount('');
      }
      setError(b.gateway.error || '');
      if (!b.demo) void checkBank();
    } catch (e) {
      setError(String(e));
    }
  };
  useEffect(() => {
    pageMounted.current = true;
    void load();
    return () => {
      pageMounted.current = false;
      window.clearTimeout(bankCheckTimer.current);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let timer = 0;
    const refresh = async () => {
      const epoch = updatesEpoch.current;
      try {
        const data = await api<Updates>(`api/updates?since=${historyRevision.current}`, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted && epoch === updatesEpoch.current) applyUpdates(data);
      } catch {
        // The normal reload control still reports connection errors.
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 4000);
      }
    };
    timer = window.setTimeout(refresh, scheduleRefresh ? 300 : 4000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [scheduleRefresh]);
  useEffect(() => {
    if (!job || terminal(job.state)) return;
    const controller = new AbortController();
    const id = job.id;
    const watch = async () => {
      let done = false;
      while (!controller.signal.aborted && !done) {
        try {
          const response = await fetch(apiUrl(`api/jobs/${id}/events`), {
            headers: { Authorization: `Bearer ${token()}` },
            signal: controller.signal,
          });
          if (response.status === 401) location.reload();
          if (!response.ok || !response.body)
            throw new Error(`Progress connection: HTTP ${response.status}`);
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          try {
            while (!controller.signal.aborted) {
              const part = await reader.read();
              if (part.done) break;
              buffer += decoder.decode(part.value, { stream: true });
              let split: number;
              while ((split = buffer.indexOf('\n\n')) >= 0) {
                const event = buffer.slice(0, split);
                buffer = buffer.slice(split + 2);
                const data = event.split('\n').find((line) => line.startsWith('data: '));
                if (!data) continue;
                const next = JSON.parse(data.slice(6)) as Job;
                setJob((current) => (current?.id === id ? next : current));
                setHistory((list) => [next, ...list.filter((j) => j.id !== id)]);
                done = terminal(next.state);
              }
            }
          } finally {
            await reader.cancel().catch(() => {});
          }
        } catch (e) {
          if (!controller.signal.aborted) setError(String(e));
        }
        if (!done && !controller.signal.aborted)
          await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    };
    void watch();
    return () => controller.abort();
  }, [job?.id]);
  const models = boot?.models || [];
  const providers = useMemo(
    () => ['all', ...Array.from(new Set(models.map((m) => m.provider)))],
    [models],
  );
  const filtered = models.filter(
    (m) =>
      (provider === 'all' || m.provider === provider) &&
      `${m.name} ${m.id}`.toLowerCase().includes(query.toLowerCase()),
  );
  const providerAccounts = boot?.accounts.filter((account) => account.provider === provider) ?? [];
  const defaultAccount = localize(t, '自动路由', '自動路由', 'Automatic routing');
  const accountText = accountChoice === 'manual' ? manualAccount.trim() : accountChoice.slice(3);
  const matchedAccount = accountText
    ? resolveAccount(providerAccounts, provider, accountText)
    : undefined;
  const account = matchedAccount?.id ?? accountText;
  const accountReady = accountChoice !== 'manual' || Boolean(account);
  const selectedModels = models.filter((m) => selected.some((target) => target.model === m.id));
  const modelNames = new Map(models.map(({ id, name }) => [id, name]));
  const effortChoices =
    selectedModels[0]?.efforts.filter((effort) =>
      selectedModels.every((model) => model.efforts.includes(effort)),
    ) || [];
  const effort = effortChoices.includes(config.effort) ? config.effort : '';
  const estimate = selected.length * 3;
  const selectedKeys = new Set(selected.map(targetKey));
  const toggleTarget = (model: string, checked: boolean) => {
    const target: Target = {
      model,
      ...(account ? { account, accountName: matchedAccount?.name } : {}),
    };
    const key = targetKey(target);
    setSelected((current) => {
      if (!checked) return current.filter((item) => targetKey(item) !== key);
      if (current.length >= MAX_TARGETS || current.some((item) => targetKey(item) === key))
        return current;
      return [...current, target];
    });
  };
  const setField = (k: string, v: any) => setConfig((c: any) => ({ ...c, [k]: v }));
  const runConfig: RunConfig = {
    targets: selected,
    api: config.api,
    effort,
    serviceTier: config.serviceTier,
    strict: config.strict,
    targetParallel: Number(config.targetParallel),
    sampleParallel: Number(config.sampleParallel),
    deadlineSeconds: Number(config.deadlineSeconds),
  };
  const start = async () => {
    if (!selected.length || starting || monitorRunning || headerConfig.error) return;
    setStarting(true);
    setError('');
    updatesEpoch.current++;
    const cfg: RunRequest = {
      ...runConfig,
      ...(Object.keys(headerConfig.headers).length ? { headers: headerConfig.headers } : {}),
    };
    try {
      const j = await api<Job>('api/jobs', { method: 'POST', body: JSON.stringify(cfg) });
      setHeaderText('');
      setHeaderPresetId('');
      setJob(j);
      setHistory((h) => [j, ...h.filter((x) => x.id !== j.id)]);
      setExpanded(j.results[0]?.id || null);
    } catch (e) {
      setError(String(e));
    } finally {
      updatesEpoch.current++;
      setStarting(false);
    }
  };
  const cancel = async (id: string) => {
    try {
      const x = await api<Job>(`api/jobs/${id}/cancel`, { method: 'POST' });
      setJob((current) => (current?.id === id ? x : current));
      setHistory((list) => list.map((item) => (item.id === id ? x : item)));
    } catch (e) {
      setError(String(e));
    }
  };
  const download = async (id: string) => {
    try {
      const r = await fetch(apiUrl(`api/jobs/${id}/export`), {
        headers: token() ? { Authorization: `Bearer ${token()}` } : {},
      });
      if (!r.ok) throw new Error('Export failed');
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `fingerprint-${id}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      setError(String(e));
    }
  };
  const deleteJob = async (id: string) => {
    updatesEpoch.current++;
    try {
      await api(`api/jobs/${id}`, { method: 'DELETE' });
      setHistory((h) => h.filter((x) => x.id !== id));
      if (job?.id === id) setJob(null);
    } catch (e) {
      setError(String(e));
    } finally {
      updatesEpoch.current++;
    }
  };
  const changeVerdict = async (jobId: string, resultId: string, status: ManualVerdict | null) => {
    setError('');
    updatesEpoch.current++;
    try {
      const updated = await api<Job>(`api/jobs/${jobId}/results/${resultId}/verdict`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      const result = updated.results.find((item) => item.id === resultId);
      if (!result) return;
      const merge = (current: Job) =>
        current.id === jobId
          ? {
              ...current,
              results: current.results.map((item) => (item.id === resultId ? result : item)),
            }
          : current;
      setJob((current) => (current ? merge(current) : null));
      setHistory((current) => current.map(merge));
    } catch (error) {
      setError(String(error));
    } finally {
      updatesEpoch.current++;
    }
  };
  const markRead = async (id: string) => {
    updatesEpoch.current++;
    try {
      await api('api/jobs/' + id + '/ack', { method: 'POST' });
      setHistory((current) =>
        current.map((item) => (item.id === id ? { ...item, alert: 'read' } : item)),
      );
    } catch (e) {
      setError(String(e));
    } finally {
      updatesEpoch.current++;
    }
  };
  const clearHistory = async () => {
    setClearingHistory(true);
    setError('');
    updatesEpoch.current++;
    try {
      await api('api/jobs', { method: 'DELETE' });
      setHistory([]);
      setJob(null);
    } catch (e) {
      setError(String(e));
    } finally {
      updatesEpoch.current++;
      setClearingHistory(false);
    }
  };
  const changePreset = async (
    id: string | undefined,
    input: PresetInput | { enabled: boolean } | null,
  ) => {
    setPresetBusy(true);
    setError('');
    updatesEpoch.current++;
    try {
      const item = await api<Preset | { ok: true }>(id ? `api/presets/${id}` : 'api/presets', {
        method: input ? 'POST' : 'DELETE',
        ...(input ? { body: JSON.stringify(input) } : {}),
      });
      setPresets((current) => {
        if (!('id' in item)) return current.filter((preset) => preset.id !== id);
        return id
          ? current.map((preset) => (preset.id === id ? item : preset))
          : [...current, item];
      });
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      updatesEpoch.current++;
      setPresetBusy(false);
    }
  };
  const monitor = presets.find((p) => p.id === ACCOUNT_MONITOR_ID);
  const customPresets = presets.filter((p) => p.id !== ACCOUNT_MONITOR_ID);

  const scrollPanel = (id: string) =>
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
  const openManual = () => {
    setManualOpen(true);
    scrollPanel('manual-check');
  };
  const changeMonitor = async (action: MonitorAction) => {
    setError('');
    updatesEpoch.current++;
    try {
      const item = await api<Preset>('api/monitor', {
        method: 'POST',
        body: JSON.stringify(action),
      });
      setPresets((current) => [...current.filter((p) => p.id !== item.id), item]);
      setScheduleRefresh((v) => v + 1);
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      updatesEpoch.current++;
    }
  };
  const editPresetTargets = (draft: PresetDraft) => {
    const { targets, ...settings } = draft.config;
    setSelected(targets);
    setConfig(settings);
    setProvider('all');
    setAccountChoice('');
    setManualAccount('');
    setEditingTargets(draft);
    openManual();
    setSection('detect');
  };
  return (
    <div className={`app-shell ${embedded ? 'embedded' : 'standalone'}`}>
      <div className="page-tools">
        <div className="lab-brand">
          <Fingerprint size={26} weight="duotone" />
          <div>
            Fingerprint<small>v{boot?.version ?? buildVersion}</small>
          </div>
        </div>
        <nav
          className="segs"
          aria-label={localize(t, '指纹检测视图', '指紋檢測檢視', 'Fingerprint views')}
          role="tablist"
          onKeyDown={(e) => {
            if (
              ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)
            ) {
              e.preventDefault();
              const index = sections.indexOf(section);
              const next =
                e.key === 'Home'
                  ? sections[0]
                  : e.key === 'End'
                    ? sections[sections.length - 1]
                    : sections[
                        (index +
                          (['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : sections.length - 1)) %
                          sections.length
                      ];
              setSection(next);
              document.getElementById(`tab-${next}`)?.focus();
            }
          }}
        >
          <button
            className={`opt ${section === 'detect' ? 'on' : ''}`}
            id="tab-detect"
            role="tab"
            aria-selected={section === 'detect'}
            aria-controls="fingerprint-panel"
            tabIndex={section === 'detect' ? 0 : -1}
            onClick={() => setSection('detect')}
          >
            <SquaresFour size={16} /> {localize(t, '账号监测', '帳號監測', 'Account monitoring')}
          </button>
          <button
            className={`opt ${section === 'history' ? 'on' : ''}`}
            id="tab-history"
            role="tab"
            aria-selected={section === 'history'}
            aria-controls="fingerprint-panel"
            tabIndex={section === 'history' ? 0 : -1}
            onClick={() => setSection('history')}
          >
            <ClockCounterClockwise size={16} /> {t.history}
            {history.length > 0 && <span className="tab-count">{history.length}</span>}
          </button>
          <button
            className={`opt ${section === 'about' ? 'on' : ''}`}
            id="tab-about"
            role="tab"
            aria-selected={section === 'about'}
            aria-controls="fingerprint-panel"
            tabIndex={section === 'about' ? 0 : -1}
            onClick={() => setSection('about')}
          >
            <Info size={16} /> {t.about}
          </button>
        </nav>
        <div className="lab-jumps">
          <button
            onClick={() => {
              setSection('detect');
              openManual();
            }}
          >
            <Fingerprint size={16} />
            {localize(t, '手动检测', '手動檢測', 'Manual test')}
          </button>
          <button
            onClick={() => {
              setSection('detect');
              requestAnimationFrame(() => {
                const panel = document.querySelector<HTMLDetailsElement>('.monitor-setup');
                if (panel) {
                  panel.open = true;
                  panel.scrollIntoView({ block: 'start' });
                }
              });
            }}
          >
            <Clock size={16} />
            {localize(t, '定时设置', '定時設定', 'Schedule')}
          </button>
          <button
            onClick={() => {
              setSection('detect');
              setPresetsOpen(true);
              scrollPanel('custom-presets');
            }}
          >
            <SlidersHorizontal size={16} />
            {localize(t, '自定义预设', '自訂預設', 'Presets')}
          </button>
        </div>
        <div className="page-status">
          {boot?.demo ? (
            <span className="badge">{t.demo}</span>
          ) : (
            <span className="service-dot" role="status">
              <i className={boot?.gateway.reachable ? '' : 'bad'} />
              {!boot
                ? error
                  ? t.offline
                  : localize(t, '正在连接…', '正在連線…', 'Connecting…')
                : boot.gateway.reachable
                  ? t.ready
                  : t.offline}
            </span>
          )}
          <button
            className="icon icon-button"
            onClick={load}
            aria-label={localize(
              t,
              '刷新模型与检测历史',
              '重新整理模型與檢測歷史',
              'Refresh models and history',
            )}
            title={localize(t, '刷新', '重新整理', 'Refresh')}
          >
            <ArrowClockwise size={15} />
          </button>
          {!embedded && (
            <>
              <button
                className="text"
                onClick={() =>
                  setLang(lang === 'en' ? 'zh-Hans' : lang === 'zh-Hans' ? 'zh-Hant' : 'en')
                }
              >
                {lang === 'en' ? '简体中文' : lang === 'zh-Hans' ? '繁體中文' : 'English'}
              </button>
              <button
                className="icon icon-button"
                aria-label={localize(t, `主题：${theme}`, `主題：${theme}`, `Theme: ${theme}`)}
                onClick={() =>
                  setTheme(theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light')
                }
              >
                {theme === 'system' ? (
                  <Monitor size={15} />
                ) : theme === 'dark' ? (
                  <Moon size={15} />
                ) : (
                  <Sun size={15} />
                )}
              </button>
            </>
          )}
        </div>
      </div>
      <main
        className="main"
        id="fingerprint-panel"
        role="tabpanel"
        aria-labelledby={`tab-${section}`}
      >
        {section === 'detect' && (
          <header className="lab-flex lab-heading">
            <h1>{localize(t, '账号看板', '帳號看板', 'Account overview')}</h1>
            <small>
              {boot?.bank?.modelCount != null
                ? localize(t, '参考库', '參考庫', 'Reference') +
                  ' · ' +
                  boot.bank.modelCount +
                  ' ' +
                  localize(t, '个模型', '個模型', 'models')
                : ''}
            </small>
          </header>
        )}
        <AlertCenter jobs={history} locale={t.locale} onRead={markRead} />
        {error && (
          <div className="notice error" role="alert">
            <WarningCircle size={18} />
            <span>{error}</span>
            <button onClick={load} aria-label={localize(t, '重新连接', '重新連線', 'Reconnect')}>
              <ArrowClockwise size={16} />
            </button>
          </div>
        )}
        {section === 'history' ? (
          <History
            history={history}
            t={t}
            onCancel={cancel}
            onDownload={download}
            onDelete={deleteJob}
            onClear={clearHistory}
            clearingHistory={clearingHistory || starting || monitorRunning}
            onVerdict={changeVerdict}
          />
        ) : section === 'about' ? (
          <About t={t} version={boot?.version ?? buildVersion} />
        ) : (
          <div className="monitor-workspace">
            {boot && (
              <>
                <MonitorSettings
                  accounts={boot.accounts}
                  models={boot.models}
                  monitor={monitor}
                  running={monitorRunning}
                  ready={boot.gateway.reachable}
                  locale={t.locale}
                  onAction={changeMonitor}
                />
                {job && job.preset?.id === ACCOUNT_MONITOR_ID && !terminal(job.state) && (
                  <JobView
                    key={job.id}
                    job={job}
                    t={t}
                    expanded={expanded}
                    setExpanded={setExpanded}
                    onCancel={() => cancel(job.id)}
                    onDownload={() => download(job.id)}
                    onVerdict={(id, status) => changeVerdict(job.id, id, status)}
                  />
                )}
                <AccountVerdicts
                  availableModels={boot.models}
                  jobs={history}
                  accounts={boot.accounts}
                  monitoredModels={monitor?.monitorModels ?? []}
                  locale={t.locale}
                  onChange={changeVerdict}
                  renderDetails={(result, demo, close) => (
                    <ResultRow r={result} demo={demo} t={t} expanded toggle={close} />
                  )}
                />
              </>
            )}
            <details
              className="monitor-extra"
              id="manual-check"
              open={manualOpen}
              onToggle={(e) => setManualOpen(e.currentTarget.open)}
            >
              <summary>
                {localize(t, '手动指纹检测', '手動指紋檢測', 'Manual fingerprint test')}
              </summary>
              <div className="workspace-grid">
                <section className="list panel models-panel">
                  <div className="panel-title">
                    <Stack size={19} aria-hidden="true" />
                    <h2>{localize(t, '模型与账号', '模型與帳號', 'Models and accounts')}</h2>
                  </div>
                  <div className="catalog-controls">
                    <div className="catalog-filters">
                      <div className="catalog-field">
                        <span>{t.provider}</span>
                        <AppMenu
                          label={t.provider}
                          value={provider}
                          options={providers.map((p) => ({
                            value: p,
                            label:
                              p === 'all'
                                ? localize(t, '全部提供商', '全部提供者', 'All providers')
                                : p,
                          }))}
                          onChange={(value) => {
                            setProvider(value);
                            setAccountChoice('');
                            setManualAccount('');
                          }}
                        />
                      </div>
                      <div className="catalog-field">
                        <span>{t.account}</span>
                        <AppMenu
                          label={t.account}
                          value={accountChoice}
                          disabled={provider === 'all'}
                          options={[
                            { value: '', label: defaultAccount },
                            ...providerAccounts.map((a) => ({
                              value: `id:${a.id}`,
                              label: targetAccountLabel(t, a.id, a.name),
                            })),
                            {
                              value: 'manual',
                              label: localize(
                                t,
                                '手动输入账号',
                                '手動輸入帳號',
                                'Enter account manually',
                              ),
                            },
                          ]}
                          onChange={setAccountChoice}
                        />
                      </div>
                    </div>
                    {accountChoice === 'manual' && (
                      <input
                        aria-label={localize(
                          t,
                          '账号 ID 或名称',
                          '帳號 ID 或名稱',
                          'Account ID or name',
                        )}
                        placeholder={localize(
                          t,
                          '账号 ID 或名称',
                          '帳號 ID 或名稱',
                          'Account ID or name',
                        )}
                        value={manualAccount}
                        maxLength={256}
                        onChange={(e) => setManualAccount(e.target.value)}
                      />
                    )}
                    <small className="catalog-hint">
                      {provider === 'all'
                        ? localize(
                            t,
                            '选择提供商后可指定账号。',
                            '選擇提供者後可指定帳號。',
                            'Select a provider to pin an account.',
                          )
                        : localize(
                            t,
                            '切换账号后可再次勾选同一模型，已选目标会保留。',
                            '切換帳號後可再次勾選同一模型，已選目標會保留。',
                            'Switch accounts to select the same model again. Earlier selections stay in the batch.',
                          )}
                    </small>
                    <div className="search">
                      <MagnifyingGlass size={17} />
                      <input
                        placeholder={t.search}
                        aria-label={t.search}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="catalog-count">
                    <span>{localize(t, '匹配模型', '符合模型', 'Matching models')}</span>
                    <strong>{filtered.length}</strong>
                  </div>
                  <div className="model-list">
                    {filtered.length ? (
                      filtered.map((m) => {
                        const checked =
                          accountReady && selectedKeys.has(targetKey({ model: m.id, account }));
                        return (
                          <label
                            className={`row model model-row ${checked ? 'selected' : ''}`}
                            key={m.id}
                          >
                            <input
                              type="checkbox"
                              aria-label={`${m.name} · ${m.id} · ${targetAccountLabel(t, account, matchedAccount?.name)}`}
                              checked={checked}
                              disabled={
                                !accountReady || (!checked && selected.length >= MAX_TARGETS)
                              }
                              onChange={(e) => toggleTarget(m.id, e.target.checked)}
                            />
                            <span className="who model-name">
                              <strong className="name">{m.name}</strong>
                              <small className="sub">{m.id}</small>
                            </span>
                            <span className="model-endpoint">
                              {m.nativeEndpoints?.[0]?.replace('/v1/', '') || 'chat'}
                            </span>
                          </label>
                        );
                      })
                    ) : (
                      <div className="empty-state">
                        <List size={26} />
                        <p>
                          {boot
                            ? t.noModels
                            : localize(
                                t,
                                '正在加载模型与参考库…',
                                '正在載入模型與參考庫…',
                                'Loading models and reference data…',
                              )}
                        </p>
                      </div>
                    )}
                  </div>
                </section>
                <div className="batch-column">
                  <section className="list panel batch-panel" aria-labelledby="batch-heading">
                    <div className="panel-title">
                      <ListChecks size={19} aria-hidden="true" />
                      <h2 id="batch-heading">
                        {localize(t, '本批待测', '本批待測', 'Detection targets')}
                      </h2>
                      <span className="selection-count" aria-live="polite">
                        {selected.length} / {MAX_TARGETS}
                      </span>
                      <button
                        className="text ghost-button"
                        onClick={() => setSelected([])}
                        disabled={!selected.length}
                      >
                        {t.clear}
                      </button>
                    </div>
                    {selected.length ? (
                      <div className="selected-targets">
                        <ul>
                          {selected.map((target) => {
                            const key = targetKey(target);
                            const account = targetAccountLabel(
                              t,
                              target.account,
                              target.accountName,
                            );
                            return (
                              <li key={key}>
                                <span className="model-name">
                                  <strong title={target.model}>
                                    {modelNames.get(target.model) ?? target.model}
                                  </strong>
                                  <small title={account}>{account}</small>
                                </span>
                                <button
                                  className="text ghost-button"
                                  type="button"
                                  aria-label={`${localize(t, '移除', '移除', 'Remove')} ${target.model} · ${account}`}
                                  onClick={() =>
                                    setSelected((current) =>
                                      current.filter((item) => targetKey(item) !== key),
                                    )
                                  }
                                >
                                  <X size={15} aria-hidden="true" />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : (
                      <div className="queue-empty">
                        <ListChecks size={23} aria-hidden="true" />
                        <p>
                          {localize(
                            t,
                            '勾选要检测的模型。',
                            '勾選要檢測的模型。',
                            'Select a model to add it to the batch.',
                          )}
                        </p>
                      </div>
                    )}
                    <div className="run-footer">
                      <div className="request-estimate">
                        <span>{t.estimated}</span>
                        <strong>{estimate}</strong>
                      </div>
                      <div className="batch-actions">
                        <button
                          className="primary-button"
                          disabled={
                            !selected.length ||
                            !configValid ||
                            !!headerConfig.error ||
                            monitorRunning ||
                            starting ||
                            history.some((j) => !terminal(j.state))
                          }
                          onClick={start}
                        >
                          <Play size={17} weight="fill" />
                          {t.start}
                        </button>
                        <button
                          className="secondary-button"
                          disabled={!selected.length || !configValid}
                          onClick={() => {
                            setPresetDraft({
                              name: '',
                              intervalMinutes: 60,
                              ...editingTargets,
                              config: runConfig,
                            });
                            setPresetsOpen(true);
                            scrollPanel('custom-presets');
                          }}
                        >
                          <ClockCounterClockwise size={15} />
                          {editingTargets?.id
                            ? localize(t, '更新定时预设', '更新定時預設', 'Update scheduled preset')
                            : localize(
                                t,
                                '保存为定时预设',
                                '儲存為定時預設',
                                'Save as scheduled preset',
                              )}
                        </button>
                      </div>
                      {headerText.trim() && (
                        <small>
                          {localize(
                            t,
                            '临时请求头仅用于手动检测。',
                            '臨時請求標頭僅用於手動檢測。',
                            'Temporary headers apply to manual tests only.',
                          )}
                        </small>
                      )}

                      {job && job.preset?.id !== ACCOUNT_MONITOR_ID && (
                        <button
                          type="button"
                          className="text ghost-button batch-results-link"
                          onClick={() =>
                            document
                              .getElementById('current-results')
                              ?.scrollIntoView({ block: 'start' })
                          }
                        >
                          {terminal(job.state)
                            ? localize(t, '查看本次结果', '查看本次結果', 'View results')
                            : localize(t, '查看检测进度', '查看檢測進度', 'View progress')}
                          <CaretDown size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </section>
                  <details className="list panel config-panel">
                    <summary className="panel-title settings-summary">
                      <SlidersHorizontal size={18} aria-hidden="true" />
                      <span>{t.settings}</span>
                      {(!configValid || headerConfig.error) && (
                        <WarningCircle
                          size={16}
                          className="settings-error"
                          aria-label={localize(t, '设置有误', '設定有誤', 'Invalid settings')}
                        />
                      )}
                      <CaretDown size={15} className="settings-caret" aria-hidden="true" />
                    </summary>
                    <div className="two-col">
                      <label>
                        {t.protocol}
                        <AppMenu
                          label={t.protocol}
                          value={config.api}
                          options={[
                            { value: 'auto', label: 'Auto' },
                            { value: 'chat_completions', label: 'chat_completions' },
                            { value: 'responses', label: 'responses' },
                            { value: 'messages', label: 'messages' },
                          ]}
                          onChange={(value) => setField('api', value)}
                        />
                      </label>
                      <label>
                        {t.effort}
                        <AppMenu
                          label={t.effort}
                          value={effort}
                          options={[
                            { value: '', label: 'Default' },
                            ...effortChoices.map((value) => ({ value, label: value })),
                          ]}
                          onChange={(value) => setField('effort', value)}
                        />
                      </label>
                    </div>
                    <div className="switch-row">
                      <div>
                        <strong>{localize(t, '完整样本', '完整樣本', 'Complete samples')}</strong>
                        <small>
                          {localize(
                            t,
                            '仅接受完整的 3 条采样',
                            '僅接受完整的 3 條取樣',
                            'Require all three samples',
                          )}
                        </small>
                      </div>
                      <button
                        className={`lib-switch switch ${config.strict ? 'on' : ''}`}
                        role="switch"
                        aria-label={t.strict}
                        aria-checked={config.strict}
                        onClick={() => setField('strict', !config.strict)}
                      >
                        <i />
                      </button>
                    </div>
                    <button
                      className="advanced-toggle"
                      aria-expanded={showAdvanced}
                      aria-controls="run-advanced"
                      onClick={() => setShowAdvanced(!showAdvanced)}
                    >
                      {showAdvanced ? '−' : '+'}{' '}
                      {localize(t, '高级设置', '進階設定', 'Advanced settings')}
                    </button>
                    {showAdvanced && (
                      <div className="advanced" id="run-advanced">
                        <label>
                          {localize(
                            t,
                            '客户端标识预设',
                            '用戶端識別預設',
                            'Client identity preset',
                          )}
                          <AppMenu
                            label={localize(
                              t,
                              '请求头预设',
                              '請求標頭預設',
                              'Request header preset',
                            )}
                            value={headerPresetId}
                            disabled={starting}
                            options={[
                              { value: '', label: localize(t, '自定义', '自訂', 'Custom') },
                              ...headerPresets.map((preset) => ({
                                value: preset.id,
                                label: preset.name,
                              })),
                            ]}
                            onChange={(id) => {
                              setHeaderPresetId(id);
                              const preset = headerPresets.find((candidate) => candidate.id === id);
                              if (preset) setHeaderText(presetHeaderText(preset));
                            }}
                          />
                        </label>
                        <p className="muted-line">
                          {headerPreset && `${headerPreset.name} ${headerPreset.version} · `}
                          {localize(
                            t,
                            '选择预设会替换下方内容，填入后仍可编辑。预设只设置客户端标识，不改变 API 协议。',
                            '選擇預設會取代下方內容，填入後仍可編輯。預設只設定用戶端識別，不變更 API 協定。',
                            'Selecting a preset replaces the text below; you can then edit it. Presets set client identity, not the API protocol.',
                          )}
                        </p>
                        {headerPreset?.scope === 'openai' && (
                          <p className="muted-line">
                            {localize(
                              t,
                              '此预设来自 OpenCode 的 OpenAI 连接；User-Agent 使用产品与版本前缀。',
                              '此預設來自 OpenCode 的 OpenAI 連線；User-Agent 使用產品與版本前綴。',
                              'This preset is from OpenCode’s OpenAI integration; its User-Agent uses the product/version prefix.',
                            )}
                          </p>
                        )}
                        {headerPreset?.scope === 'openrouter' && (
                          <p className="muted-line">
                            {localize(
                              t,
                              '此预设来自该客户端的 OpenRouter 连接。',
                              '此預設來自該用戶端的 OpenRouter 連線。',
                              'This preset comes from the client’s OpenRouter integration.',
                            )}
                          </p>
                        )}
                        {headerPreset?.scope === 'cline' && (
                          <p className="muted-line">
                            {localize(
                              t,
                              '此预设来自 Cline 自营 API 连接，不是其直连 OpenRouter 的默认请求头。',
                              '此預設來自 Cline 自營 API 連線，不是其直連 OpenRouter 的預設標頭。',
                              'This preset is from Cline’s first-party API, not its direct OpenRouter connection.',
                            )}
                          </p>
                        )}
                        <label htmlFor="request-headers">
                          {localize(t, '自定义请求头', '自訂請求標頭', 'Custom request headers')}
                          <textarea
                            id="request-headers"
                            rows={3}
                            disabled={starting}
                            spellCheck={false}
                            autoComplete="off"
                            placeholder={'User-Agent: my-client/1.0\nX-Client-Name: fingerprint'}
                            value={headerText}
                            aria-invalid={!!headerConfig.error}
                            aria-describedby="request-headers-help request-headers-error"
                            onChange={(event) => {
                              setHeaderText(event.target.value);
                              setHeaderPresetId('');
                            }}
                          />
                        </label>
                        <p className="muted-line" id="request-headers-help">
                          {localize(
                            t,
                            '每行一个 Name: value，仅用于本批采样。请求头的值不写入历史或导出；认证与路由沿用 Magpie 配置。',
                            '每行一個 Name: value，僅用於本批取樣。標頭值不寫入歷史或匯出；驗證與路由沿用 Magpie 設定。',
                            'One Name: value per line, for this batch only. Values are not saved in history or exports; Magpie manages authentication and routing.',
                          )}
                        </p>
                        <p className="muted-line">
                          {localize(
                            t,
                            '普通 API 供应商通常会转发 User-Agent；其他头名需加入该供应商的 passHeaders 列表。订阅账号可能使用固定请求头。',
                            '一般 API 供應商通常會轉送 User-Agent；其他標頭名稱需加入該供應商的 passHeaders 清單。訂閱帳號可能使用固定標頭。',
                            'API providers normally forward User-Agent. Add other header names to the provider’s passHeaders list. Subscription accounts may use fixed headers.',
                          )}
                          {!headerConfig.error && Object.keys(headerConfig.headers).length > 0 && (
                            <code className="header-forwarding-names">
                              passHeaders: {Object.keys(headerConfig.headers).join(', ')}
                            </code>
                          )}
                        </p>
                        {headerConfig.error && (
                          <p className="muted-line" id="request-headers-error" role="alert">
                            {headerConfig.error}
                          </p>
                        )}
                        <label>
                          {t.tier}
                          <AppMenu
                            label={t.tier}
                            value={config.serviceTier}
                            options={[
                              { value: 'default', label: 'Default' },
                              { value: 'flex', label: 'Flex' },
                              { value: 'fast', label: 'Fast' },
                              { value: 'ultrafast', label: 'Ultra-fast' },
                            ]}
                            onChange={(value) => setField('serviceTier', value)}
                          />
                        </label>
                        <div className="three-col">
                          <label>
                            {t.targetParallel}
                            <input
                              type="number"
                              min="1"
                              max="3"
                              aria-invalid={!integerInRange(config.targetParallel, 1, 3)}
                              value={config.targetParallel}
                              onChange={(e) => setField('targetParallel', e.target.value)}
                            />
                          </label>
                          <label>
                            {t.sampleParallel}
                            <input
                              type="number"
                              min="1"
                              max="3"
                              aria-invalid={!integerInRange(config.sampleParallel, 1, 3)}
                              value={config.sampleParallel}
                              onChange={(e) => setField('sampleParallel', e.target.value)}
                            />
                          </label>
                          <label>
                            {t.deadline}
                            <input
                              type="number"
                              min="10"
                              max="900"
                              aria-invalid={!integerInRange(config.deadlineSeconds, 10, 900)}
                              value={config.deadlineSeconds}
                              onChange={(e) => setField('deadlineSeconds', e.target.value)}
                            />
                          </label>
                        </div>
                        {!configValid && (
                          <p className="muted-line" role="alert">
                            {localize(
                              t,
                              '并行数须为 1–3 的整数，超时须为 10–900 的整数秒。',
                              '並行數須為 1–3 的整數，逾時須為 10–900 的整數秒。',
                              'Parallelism must be an integer from 1–3; deadline must be 10–900 whole seconds.',
                            )}
                          </p>
                        )}
                      </div>
                    )}
                  </details>
                </div>
              </div>
              {job && job.preset?.id !== ACCOUNT_MONITOR_ID && (
                <div id="current-results">
                  <JobView
                    job={job}
                    t={t}
                    expanded={expanded}
                    setExpanded={setExpanded}
                    onCancel={() => cancel(job.id)}
                    onDownload={() => download(job.id)}
                    onVerdict={(id, status) => changeVerdict(job.id, id, status)}
                  />
                </div>
              )}
              <div className="reference-footer">
                <Database size={16} aria-hidden="true" />
                <div className="bank-tools">
                  {boot?.bank ? (
                    <span title={boot.bank.builtAt}>
                      {localize(t, '参考库', '參考庫', 'Reference bank')} ·{' '}
                      {boot.bank.modelCount ?? '—'} {localize(t, '个模型', '個模型', 'models')}
                    </span>
                  ) : (
                    <span>
                      {boot?.bankStatus.state === 'cached'
                        ? localize(t, '参考库已缓存', '參考庫已快取', 'Reference data cached')
                        : localize(
                            t,
                            '参考库未加载',
                            '參考庫尚未載入',
                            'Reference data not loaded',
                          )}
                    </span>
                  )}
                  {boot && !boot.demo && (
                    <button
                      className="ghost-button bank-download"
                      type="button"
                      onClick={() => void checkBank(true)}
                      disabled={checkingBank || starting}
                    >
                      {checkingBank ? (
                        <CircleNotch size={14} className="spin" />
                      ) : (
                        <ArrowClockwise size={14} />
                      )}
                      {boot.localBank
                        ? checkingBank
                          ? localize(t, '正在读取…', '正在讀取…', 'Loading…')
                          : localize(t, '重新读取参考库', '重新讀取參考庫', 'Reload reference data')
                        : checkingBank
                          ? localize(t, '正在检查…', '正在檢查…', 'Checking…')
                          : localize(t, '检查更新', '檢查更新', 'Check for updates')}
                    </button>
                  )}
                  {!checkingBank && boot?.bankUpdate?.state === 'updated' && (
                    <span role="status">
                      {localize(t, '参考库已更新', '參考庫已更新', 'Reference data updated')}
                    </span>
                  )}
                  {!checkingBank && boot?.bankUpdate?.state === 'current' && (
                    <span role="status">
                      {localize(t, '参考库已是最新', '參考庫已是最新', 'Reference data is current')}
                    </span>
                  )}
                  {!checkingBank && boot?.bankUpdate?.state === 'failed' && (
                    <span className="bank-error" role="status" title={boot.bankUpdate.error}>
                      {localize(
                        t,
                        boot.bank
                          ? '检查失败，继续使用当前参考库。'
                          : '参考库检查或下载失败，请重试。',
                        boot.bank
                          ? '檢查失敗，繼續使用目前參考庫。'
                          : '參考庫檢查或下載失敗，請重試。',
                        boot.bank
                          ? 'Update check failed. The current reference data remains active.'
                          : 'Reference data check or download failed. Please retry.',
                      )}
                    </span>
                  )}
                  {boot?.bankError && (
                    <span className="bank-error" role="alert">
                      {boot.bankError}
                    </span>
                  )}
                </div>
              </div>
              {boot && !boot.demo && !boot.localBank && (
                <p className="source-note">
                  {localize(
                    t,
                    '默认参考源：lm.ikale.io，备用 cdn.jsdmirror.com。打开插件后会自动检查更新，发现新版本会后台更新；来源站点会看到 IP，不接收凭证、提示词或模型回答。',
                    '預設參考來源：lm.ikale.io，備用 cdn.jsdmirror.com。打開插件後會自動檢查更新，發現新版本會在背景更新；來源網站會看到 IP，不接收憑證、提示詞或模型回答。',
                    'Default reference sources: lm.ikale.io, with cdn.jsdmirror.com as fallback. The plugin checks for updates when opened and updates the cache when a new snapshot is available; these hosts see your IP, but receive no credentials, prompts or replies.',
                  )}
                </p>
              )}
            </details>
            <details
              className="monitor-extra"
              id="custom-presets"
              open={presetsOpen}
              onToggle={(e) => setPresetsOpen(e.currentTarget.open)}
            >
              <summary>
                {localize(t, '自定义定时预设', '自訂定時預設', 'Custom schedules')} ·{' '}
                {customPresets.length}
              </summary>
              <PresetList
                t={t}
                items={customPresets}
                draft={presetDraft}
                busy={presetBusy}
                setDraft={setPresetDraft}
                onEditTargets={editPresetTargets}
                onVisitDetect={openManual}
                onSave={async (draft) => {
                  if (await changePreset(draft.id, draft)) {
                    setPresetDraft(null);
                    setEditingTargets(null);
                  }
                }}
                onToggle={(preset) =>
                  void changePreset(preset.id, { enabled: preset.nextRunAt === null })
                }
                onDelete={(id) => void changePreset(id, null)}
              />
            </details>
          </div>
        )}
      </main>
    </div>
  );
}

function JobView({
  job,
  t,
  expanded,
  setExpanded,
  onCancel,
  onDownload,
  onVerdict,
}: {
  job: Job;
  t: Text;
  expanded: string | null;
  setExpanded: (x: string | null) => void;
  onCancel: () => void;
  onDownload: () => void;
  onVerdict: (resultId: string, status: ManualVerdict | null) => Promise<void>;
}) {
  const [showExport, setShowExport] = useState(false);
  const [copied, setCopied] = useState(false);
  const exportArea = useRef<HTMLTextAreaElement>(null);
  const total = job.results.length || job.config.targets.length;
  const done = job.results.filter((r) => r.state === 'completed').length;
  const finishedSamples = job.results
    .flatMap((r) => r.samples)
    .filter((s) => !['queued', 'waiting', 'streaming'].includes(s.state)).length;
  const json = JSON.stringify({ schema: 'magpie-fingerprint/v1', ...job }, null, 2);
  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(json);
      setCopied(true);
    } catch {
      exportArea.current?.focus();
      exportArea.current?.select();
      setCopied(document.execCommand('copy'));
    }
  };
  return (
    <section className="results">
      <div className="results-head">
        <div>
          <h2>{terminal(job.state) ? t.results : t.live}</h2>
        </div>
        <div className="result-actions">
          <span className={`status ${job.state}`}>
            {job.state === 'running' && <CircleNotch className="spin" size={14} />}{' '}
            {stateLabel(t, job.state)}
          </span>
          {['queued', 'running'].includes(job.state) ? (
            <button className="danger-button" onClick={onCancel}>
              <Stop size={16} />
              {t.cancel}
            </button>
          ) : (
            <button className="ghost-button" onClick={() => setShowExport(true)}>
              <DownloadSimple size={16} />
              {t.export}
            </button>
          )}
        </div>
      </div>
      <div className="progress-track">
        <i
          style={{
            width: `${total ? Math.round((finishedSamples / (total * 3)) * 100) : 0}%`,
          }}
        />
      </div>
      <div className="result-meta">
        <span>
          {finishedSamples}/{total * 3}{' '}
          {localize(t, '条采样已结束', '條取樣已結束', 'samples finished')} · {done}/{total}{' '}
          {localize(t, '个目标完成', '個目標完成', 'targets completed')}
        </span>
        <span>
          {job.demo && <b className="demo-chip">{t.demo}</b>}
          {new Date(job.createdAt).toLocaleString()}
        </span>
      </div>
      {!terminal(job.state) &&
        job.results
          .filter((r) => r.state === 'running')
          .map((r) => (
            <div className="lab-live" key={r.id}>
              <strong>
                {r.target.accountName || r.target.account} · {r.target.model}
              </strong>
              <div className="sample-grid">
                {r.samples.map((sample, i) => (
                  <div key={i} className="sample-tile">
                    <header>
                      <b>
                        {localize(t, '采样', '取樣', 'Sample')} {i + 1}
                      </b>
                      <small>
                        {sample.count}/{sample.expected_count} · {stateLabel(t, sample.state)}
                      </small>
                    </header>
                    <SamplePlot sample={sample} locale={t.locale} />
                  </div>
                ))}
              </div>
            </div>
          ))}
      <div className="run-context">
        {job.preset && (
          <span>
            {localize(t, '定时预设', '定時預設', 'Scheduled preset')} · {job.preset.name}
          </span>
        )}
        <span title={job.bank.builtAt}>
          {localize(t, '参考库', '參考庫', 'Reference')}: {job.bank.builtAt.slice(0, 19)}
        </span>
        <span>SDK {job.bank.sdk}</span>
        <span>
          {job.config.effort || 'default'} · {job.config.serviceTier}
        </span>
      </div>
      {job.error && (
        <div className="notice error" role="alert">
          {job.error}
        </div>
      )}
      <details className="challenge-details">
        <summary>
          {localize(
            t,
            '本批次共享的 3 个挑战',
            '本批次共用的 3 個挑戰',
            'Three challenges shared across this batch',
          )}
        </summary>
        {job.challenges.map((c, i) => (
          <div key={c.id}>
            <b>
              {i + 1} · {c.expected_count} {localize(t, '个数字', '個數字', 'numbers')}
            </b>
            <p>{c.prompt}</p>
          </div>
        ))}
      </details>
      {job.results.map((r: TargetResult) => (
        <ResultRow
          key={r.id}
          r={r}
          demo={job.demo}
          t={t}
          expanded={expanded === r.id}
          toggle={() => setExpanded(expanded === r.id ? null : r.id)}
          onVerdict={terminal(job.state) ? (status) => onVerdict(r.id, status) : undefined}
        />
      ))}
      {showExport && (
        <div
          className="export-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={t.export}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setShowExport(false);
          }}
        >
          <div className="export-head">
            <strong>{t.export}</strong>
            <button
              className="icon icon-button"
              aria-label={localize(t, '关闭导出', '關閉匯出', 'Close export')}
              onClick={() => setShowExport(false)}
            >
              ×
            </button>
          </div>
          <textarea ref={exportArea} aria-label="JSON" autoFocus readOnly value={json} />
          <div>
            <button className="text primary primary-button" onClick={copy}>
              <Clipboard size={16} />{' '}
              {copied
                ? localize(t, '已复制', '已複製', 'Copied')
                : localize(t, '复制 JSON', '複製 JSON', 'Copy JSON')}
            </button>
            {window.self === window.top && (
              <button className="ghost-button" onClick={onDownload}>
                <DownloadSimple size={16} />
                {localize(t, '下载文件', '下載檔案', 'Download file')}
              </button>
            )}
            <small>
              {localize(
                t,
                '也可选中文本后手动复制保存。',
                '也可選取文字後手動複製儲存。',
                'You can also select and copy the text manually.',
              )}
            </small>
          </div>
        </div>
      )}
    </section>
  );
}
function targetKey(target: Target) {
  return JSON.stringify([target.model, target.account || '']);
}

function targetAccountLabel(t: Text, account?: string, name?: string) {
  if (!account) return localize(t, '自动路由', '自動路由', 'Automatic routing');
  return name && name !== account ? `${name} (${account})` : account;
}

function ResultRow({
  r,
  demo,
  t,
  expanded,
  toggle,
  onVerdict,
}: {
  r: TargetResult;
  demo?: boolean;
  t: Text;
  expanded: boolean;
  toggle: () => void;
  onVerdict?: (status: ManualVerdict | null) => Promise<void>;
}) {
  const regionId = React.useId();
  const analysis = r.analysis;
  const candidates = analysis?.results || [];
  const decision = analysis?.decision;
  return (
    <div className={`result-card ${r.state}`}>
      <button
        className="result-summary"
        aria-expanded={expanded}
        aria-controls={regionId}
        onClick={toggle}
      >
        <span className="result-icon">
          {r.state === 'completed' ? (
            <CheckCircle size={20} />
          ) : r.state === 'failed' ? (
            <WarningCircle size={20} />
          ) : (
            <CircleNotch size={20} className={r.state === 'running' ? 'spin' : ''} />
          )}
        </span>
        <span className="result-model">
          <strong>{r.target.model}</strong>
          <small>
            {targetAccountLabel(t, r.target.account, r.target.accountName)} · {r.api} ·{' '}
            {stateLabel(t, r.state)}
          </small>
        </span>
        <span className="result-label">
          {analysis?.prediction_name || (decision ? stateLabel(t, decision) : '—')}
          <small>{demo ? t.demo : decision ? stateLabel(t, decision) : ''}</small>
        </span>
        <span className="evidence-caveat">
          {r.verdict ? (
            <VerdictBadge verdict={r.verdict} locale={t.locale} />
          ) : (
            localize(t, '证据，不是证明', '證據，不是證明', 'Evidence, not proof')
          )}
        </span>
        <CaretDown size={17} className={expanded ? 'rotate' : ''} />
      </button>
      {expanded && (
        <div className="result-body" id={regionId}>
          {r.verdict && (
            <div className="result-verdict">
              <VerdictEvidence verdict={r.verdict} locale={t.locale} />
              {onVerdict && (
                <VerdictEditor verdict={r.verdict} locale={t.locale} onChange={onVerdict} />
              )}
            </div>
          )}
          <div className="candidate-head">
            <h3>{t.candidates}</h3>
            <span>
              {analysis?.probability_status === 'reference_calibrated'
                ? localize(t, '参考库内概率', '參考庫內機率', 'Within-bank probability')
                : localize(
                    t,
                    '排名分数（非概率）',
                    '排名分數（非機率）',
                    'Ranking score (not probability)',
                  )}
            </span>
          </div>
          {candidates.length ? (
            candidates.slice(0, 5).map((c, i) => (
              <div className="candidate" key={i}>
                <span>{i + 1}</span>
                <div>
                  <div className="candidate-label">
                    <strong>{c.display_name || c.model || 'Unknown'}</strong>
                    <em>
                      {c.probability == null
                        ? c.score.toFixed(3)
                        : `${(c.probability * 100).toFixed(1)}%`}
                    </em>
                  </div>
                  <div className="bar">
                    <i
                      style={{
                        width: `${c.probability == null ? Math.max(6, 100 - i * 18) : Math.max(1, Math.min(100, c.probability * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="muted-line">
              {r.error ||
                (decision === 'partial'
                  ? 'Partial result'
                  : decision === 'unscorable'
                    ? 'Unscorable'
                    : decision === 'not_model'
                      ? 'Not a model reply'
                      : localize(
                          t,
                          '暂未产生可评分候选。',
                          '暫未產生可評分候選。',
                          'No scored candidates yet.',
                        ))}
            </div>
          )}
          {analysis && (
            <p className="evidence-note">
              {localize(
                t,
                `有效样本 ${analysis.used_outputs}/3 · 家族 ${analysis.family_prediction_name || '—'}。概率仅在参考库候选之间分配，库外模型也可能得到相近候选。`,
                `有效樣本 ${analysis.used_outputs}/3 · 家族 ${analysis.family_prediction_name || '—'}。機率僅在參考庫候選之間分配，庫外模型也可能得到相近候選。`,
                `${analysis.used_outputs}/3 usable samples · Family ${analysis.family_prediction_name || '—'}. Probabilities cover reference-bank candidates only; an unseen model can still rank close.`,
              )}
            </p>
          )}
          {r.error && <p className="notice error">{r.error}</p>}
          <div className="sample-grid">
            {r.samples.map((sample, i) => (
              <div className="sample-tile" key={i}>
                <header>
                  <b>
                    {localize(t, '采样', '取樣', 'Sample')} {i + 1}
                  </b>
                  <span className={`status ${sample.state}`}>{stateLabel(t, sample.state)}</span>
                </header>
                <strong>
                  {sample.count}
                  <small> / {sample.expected_count}</small>
                </strong>
                <SamplePlot sample={sample} locale={t.locale} />
                <code>
                  {r.provenance[i]?.model ||
                    localize(t, '路由待确认', '路由待確認', 'Route unverified')}
                </code>
                {r.provenance[i]?.mismatch && (
                  <em>{localize(t, '实际路由已变化', '實際路由已變更', 'Route changed')}</em>
                )}
                {sample.error && <small>{sample.error}</small>}
              </div>
            ))}
          </div>
          <details>
            <summary>{t.details}</summary>
            <pre>{JSON.stringify({ samples: r.samples, provenance: r.provenance }, null, 2)}</pre>
          </details>
        </div>
      )}
    </div>
  );
}
function PresetList({
  t,
  items,
  draft,
  busy,
  setDraft,
  onEditTargets,
  onVisitDetect,
  onSave,
  onToggle,
  onDelete,
}: {
  t: Text;
  items: Preset[];
  draft: PresetDraft | null;
  busy: boolean;
  setDraft: (draft: PresetDraft | null) => void;
  onEditTargets: (draft: PresetDraft) => void;
  onVisitDetect: () => void;
  onSave: (draft: PresetDraft) => void;
  onToggle: (preset: Preset) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="preset-page">
      <header className="view-heading">
        <h2>{localize(t, '定时预设', '定時預設', 'Scheduled presets')}</h2>
        <p className="muted-line">
          {localize(
            t,
            '开启后，首轮会在设定间隔后执行。Magpie 运行时可关闭此页面，每个目标每轮发送 3 条采样。',
            '開啟後，首輪會在設定間隔後執行。Magpie 執行時可關閉此頁面，每個目標每輪傳送 3 條取樣。',
            'After enabling, the first run starts at the next interval. The page can close while Magpie is running. Each target uses three requests per run.',
          )}
        </p>
      </header>
      {draft && (
        <form
          className="list preset-card preset-editor"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) onSave(draft);
          }}
        >
          <h2>
            {draft.id
              ? localize(t, '编辑预设', '編輯預設', 'Edit preset')
              : localize(t, '新建定时预设', '新增定時預設', 'New scheduled preset')}
          </h2>
          <div className="preset-fields">
            <label>
              {localize(t, '预设名称', '預設名稱', 'Preset name')}
              <input
                required
                maxLength={80}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              {localize(t, '间隔（分钟）', '間隔（分鐘）', 'Interval (minutes)')}
              <input
                type="number"
                min={1}
                max={MAX_INTERVAL_MINUTES}
                step={1}
                required
                value={draft.intervalMinutes || ''}
                onChange={(e) => setDraft({ ...draft, intervalMinutes: Number(e.target.value) })}
              />
            </label>
          </div>
          <ul className="preset-targets">
            {draft.config.targets.map((target) => (
              <li key={targetKey(target)}>
                {target.model} · {targetAccountLabel(t, target.account, target.accountName)}
              </li>
            ))}
          </ul>
          <div className="preset-actions">
            <button
              className="text ghost-button"
              type="button"
              disabled={busy}
              onClick={() => onEditTargets(draft)}
            >
              {localize(t, '编辑检测目标和设置', '編輯檢測目標和設定', 'Edit targets and settings')}
            </button>
            <button
              className="text ghost-button"
              type="button"
              disabled={busy}
              onClick={() => setDraft(null)}
            >
              {t.cancel}
            </button>
            <button className="primary-button" disabled={busy || !draft.name.trim()} type="submit">
              {localize(t, '保存预设', '儲存預設', 'Save preset')}
            </button>
          </div>
        </form>
      )}
      {!items.length && !draft && (
        <div className="list empty-history">
          <ClockCounterClockwise size={28} />
          <p>{localize(t, '还没有定时预设', '還沒有定時預設', 'No scheduled presets yet')}</p>
          <button className="text ghost-button" onClick={onVisitDetect}>
            {localize(t, '前往选择检测目标', '前往選擇檢測目標', 'Choose detection targets')}
          </button>
        </div>
      )}
      {items.length > 0 && (
        <div className="preset-cards">
          {items.map((preset) => {
            const enabled = preset.nextRunAt !== null;
            const count = preset.config.targets.length;
            return (
              <article className="list preset-card" key={preset.id}>
                <div className="preset-card-header">
                  <h2>{preset.name}</h2>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`${preset.name} · ${localize(t, '定时检测', '定時檢測', 'Scheduled tests')}`}
                    className={`text ${enabled ? 'ghost-button' : 'primary-button'}`}
                    disabled={busy}
                    onClick={() => onToggle(preset)}
                  >
                    {enabled
                      ? localize(t, '暂停', '暫停', 'Pause')
                      : localize(t, '开启', '開啟', 'Enable')}
                  </button>
                </div>
                <p className="muted-line">
                  {localize(
                    t,
                    `每 ${preset.intervalMinutes} 分钟 · ${count} 个目标 · 每轮 ${count * 3} 条采样`,
                    `每 ${preset.intervalMinutes} 分鐘 · ${count} 個目標 · 每輪 ${count * 3} 條取樣`,
                    `Every ${preset.intervalMinutes} min · ${count} targets · ${count * 3} requests per run`,
                  )}
                </p>
                {preset.nextRunAt !== null && (
                  <p className="muted-line">
                    {localize(t, '下次检测', '下次檢測', 'Next run')} ·{' '}
                    {new Date(preset.nextRunAt).toLocaleString()}
                  </p>
                )}
                {preset.error && (
                  <p className="preset-error" role="status">
                    {preset.error}
                  </p>
                )}
                <div className="preset-actions">
                  <button
                    className="text ghost-button"
                    disabled={busy}
                    onClick={() => setDraft(preset)}
                  >
                    {localize(t, '编辑', '編輯', 'Edit')}
                  </button>
                  <button
                    className="text ghost-button danger-icon"
                    disabled={busy}
                    onClick={() => onDelete(preset.id)}
                  >
                    {localize(t, '删除预设', '刪除預設', 'Delete preset')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function History({
  history,
  t,
  onCancel,
  onDownload,
  onDelete,
  onClear,
  clearingHistory,
  onVerdict,
}: {
  history: Job[];
  t: Text;
  onCancel: (id: string) => void;
  onDownload: (id: string) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  clearingHistory: boolean;
  onVerdict: (jobId: string, resultId: string, status: ManualVerdict | null) => Promise<void>;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <div className="history-page">
      <div className="history-tools">
        <div className="view-heading">
          <h2>{localize(t, '检测记录', '檢測紀錄', 'Detection records')}</h2>
          <p>
            {localize(
              t,
              `本地保存了 ${history.length} 次检测`,
              `本機儲存了 ${history.length} 次檢測`,
              `${history.length} runs saved locally`,
            )}
          </p>
        </div>
        <button
          className="danger-button"
          disabled={
            clearingHistory || !history.length || history.some((job) => !terminal(job.state))
          }
          onClick={() => {
            setOpen(null);
            onClear();
          }}
        >
          <Trash size={15} />
          {localize(t, '清空记录', '清空紀錄', 'Clear history')}
        </button>
      </div>
      <div className="list history-list">
        {history.length ? (
          history.map((j) => (
            <div className="history-item" key={j.id}>
              <div className="history-row">
                <button
                  aria-expanded={open === j.id}
                  aria-controls={`history-${j.id}`}
                  onClick={() => {
                    setOpen(open === j.id ? null : j.id);
                    setExpanded(j.results[0]?.id || null);
                  }}
                >
                  <span className={`history-state ${j.state}`} />
                  <span>
                    <strong>
                      {j.config.targets[0]?.model || j.id.slice(0, 12)}
                      {j.config.targets.length > 1 ? ` +${j.config.targets.length - 1}` : ''}
                    </strong>
                    <small>
                      {new Date(j.createdAt).toLocaleString()} · {j.config.targets.length}{' '}
                      {localize(t, '个目标', '個目標', 'targets')} · {j.id.slice(0, 8)}
                      {j.preset && (
                        <>
                          {' '}
                          · {localize(t, '定时', '定時', 'Scheduled')} · {j.preset.name}
                        </>
                      )}
                    </small>
                  </span>
                  <CaretDown
                    className={open === j.id ? 'history-caret open' : 'history-caret'}
                    size={15}
                  />
                </button>
                <span className={`status ${j.state}`}>
                  {j.demo ? t.demo : stateLabel(t, j.state)}
                </span>
                <button
                  className="icon icon-button danger-icon"
                  title={localize(t, '删除', '刪除', 'Delete')}
                  aria-label={`${localize(t, '删除检测记录', '刪除檢測紀錄', 'Delete run')} ${j.id.slice(0, 8)}`}
                  onClick={() => {
                    if (open === j.id) setOpen(null);
                    onDelete(j.id);
                  }}
                >
                  <Trash size={17} />
                </button>
              </div>
              {open === j.id && (
                <div className="history-detail" id={`history-${j.id}`}>
                  <JobView
                    job={j}
                    t={t}
                    expanded={expanded}
                    setExpanded={setExpanded}
                    onCancel={() => onCancel(j.id)}
                    onDownload={() => onDownload(j.id)}
                    onVerdict={(id, status) => onVerdict(j.id, id, status)}
                  />
                </div>
              )}
            </div>
          ))
        ) : (
          <div className="empty-history">
            <ClockCounterClockwise size={32} />
            <p>{localize(t, '还没有检测记录', '還沒有檢測紀錄', 'No detection history yet')}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function About({ t, version }: { t: Text; version: string }) {
  const [copied, setCopied] = useState('');
  const [copyFailed, setCopyFailed] = useState('');
  const links = [
    {
      label: localize(t, '本项目仓库', '本專案儲存庫', 'Project repository'),
      url: homepage.split('#')[0],
    },
    {
      label: localize(t, '上游插件仓库', '上游外掛儲存庫', 'Upstream plugin repository'),
      url: 'https://github.com/KaranocaVe/magpie-fingerprint',
    },
    {
      label: localize(t, '指纹检测引擎', '指紋檢測引擎', 'Fingerprint engine'),
      url: 'https://github.com/Ikaleio/lm-detector',
    },
    {
      label: localize(
        t,
        '界面参考 · Fingerprint Lab',
        '介面參考 · Fingerprint Lab',
        'UI reference · Fingerprint Lab',
      ),
      url: 'https://github.com/2010384626/Magpie-Fingerprint-Lab',
    },
  ];
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(''), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async (url: string, index: number) => {
    setCopyFailed('');
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
    } catch {
      const address = document.getElementById(`about-address-${index}`);
      const selection = window.getSelection();
      if (address && selection) {
        const range = document.createRange();
        range.selectNodeContents(address);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      let success = false;
      try {
        success = document.execCommand('copy');
      } catch {
        // Leave the address selected so it can be copied manually.
      }
      if (success) {
        selection?.removeAllRanges();
        setCopied(url);
      } else {
        setCopied('');
        setCopyFailed(url);
      }
    }
  };
  return (
    <div className="about-page">
      <header className="about-heading">
        <h2>Fingerprint</h2>
        <div className="about-version">
          <span>{localize(t, '当前版本', '目前版本', 'Current version')}</span>
          <code>{version}</code>
        </div>
        <p>
          {localize(t, '模型响应指纹检测', '模型回應指紋檢測', 'Model response fingerprinting')}
        </p>
      </header>
      <ul className="about-links">
        {links.map((link, index) => (
          <li className="about-link" key={link.url}>
            <GithubLogo className="about-github" size={20} aria-hidden="true" />
            <div className="about-link-content">
              <strong>{link.label}</strong>
              {embedded ? (
                <span className="about-url" id={`about-address-${index}`}>
                  {link.url}
                </span>
              ) : (
                <a className="about-url" href={link.url} target="_blank" rel="noopener noreferrer">
                  {link.url}
                  <ArrowSquareOut size={14} aria-hidden="true" />
                </a>
              )}
              {embedded && copyFailed === link.url && (
                <span className="about-copy-error" role="status">
                  {localize(t, '请复制选中的地址', '請複製選取的網址', 'Copy the selected address')}
                </span>
              )}
            </div>
            {embedded && (
              <div className="about-copy">
                <button
                  className="icon icon-button"
                  onClick={() => void copy(link.url, index)}
                  aria-label={localize(
                    t,
                    `复制${link.label}地址`,
                    `複製${link.label}網址`,
                    `Copy ${link.label} URL`,
                  )}
                  title={
                    copied === link.url
                      ? localize(t, '已复制', '已複製', 'Copied')
                      : localize(t, '复制地址', '複製網址', 'Copy URL')
                  }
                >
                  {copied === link.url ? <Check size={16} /> : <Clipboard size={16} />}
                </button>
                <span className="about-copy-status" role="status">
                  {copied === link.url && localize(t, '已复制', '已複製', 'Copied')}
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);

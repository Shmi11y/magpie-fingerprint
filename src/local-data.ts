import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import type { MonitorDraft, Job, Preset } from './types';
import { ACCOUNT_MONITOR_ID } from './types';
import type { Store } from './store';
import { presetInput, type Presets } from './presets';
import { readPolicy, usedToday, localDay } from './monitor-policy';
import { addAccountVerdicts } from './verdict';
import { readSettings } from './run-settings';

async function writeLocal(path: string, value: unknown) {
  const temp = path + '.tmp';
  await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
  await rename(temp, path);
}

export function parseDraft(input: MonitorDraft): MonitorDraft {
  if (
    !input ||
    !Number.isSafeInteger(input.base) ||
    !Array.isArray(input.ids) ||
    input.ids.some((id) => typeof id !== 'string') ||
    typeof input.minutes !== 'string' ||
    !/^\d{0,6}$/.test(input.minutes)
  )
    throw new Error('Invalid monitoring draft');
  return {
    base: input.base,
    ids: [...new Set(input.ids)],
    minutes: input.minutes,
    ...(input.settings !== undefined ? { settings: readSettings(input.settings) } : {}),
    policy: readPolicy(input.policy),
  };
}

export class LocalData {
  private readonly draftPath: string;
  private readonly backupPath: string;
  private readonly retentionPath: string;
  private pending = Promise.resolve();
  constructor(dir: string, demo: boolean) {
    const prefix = demo ? 'demo-' : '';
    this.draftPath = join(dir, prefix + 'monitor-draft.json');
    this.retentionPath = join(dir, prefix + 'retention.json');
    this.backupPath = join(dir, prefix + 'backup.json');
  }
  async retention() {
    try {
      const days = JSON.parse(await readFile(this.retentionPath, 'utf8')).days;
      return Number.isInteger(days) && days >= 1 && days <= 3650 ? days : 0;
    } catch {
      return 0;
    }
  }
  async setRetention(days: number) {
    if (!Number.isInteger(days) || days < 0 || days > 3650) throw Error('Invalid retention days');
    await writeLocal(this.retentionPath, { days });
  }
  async draft(base: number) {
    await this.pending;
    try {
      const draft = parseDraft(JSON.parse(await readFile(this.draftPath, 'utf8')));
      if (draft.base === base) return draft;
    } catch {
      /* A missing or damaged draft must never block loading a saved schedule. */
    }
  }
  saveDraft(input: MonitorDraft) {
    const draft = parseDraft(input);
    const write = this.pending.then(() => writeLocal(this.draftPath, draft));
    this.pending = write.catch(() => {});
    return write;
  }
  async backup(store: Store, presets: Presets) {
    const jobs = store.list();
    const at = Date.now();
    await writeLocal(this.backupPath, {
      schema: 1,
      at,
      jobs,
      monitor: presets.get(ACCOUNT_MONITOR_ID),
    });
    return { at, count: jobs.length };
  }
  async restore(store: Store, presets: Presets) {
    const raw = await readFile(this.backupPath, 'utf8').catch((error) => {
      if (error.code === 'ENOENT') throw new Error('No local backup found.');
      throw error;
    });
    const data = JSON.parse(raw) as {
      schema: number;
      at: number;
      jobs: Job[];
      monitor?: Preset;
    };
    if (
      data.schema !== 1 ||
      !Array.isArray(data.jobs) ||
      !data.jobs.every(
        (j) =>
          typeof j.id === 'string' &&
          /^[\w-]+$/.test(j.id) &&
          Array.isArray(j.results) &&
          !['queued', 'running'].includes(j.state),
      )
    )
      throw new Error('Invalid local backup');
    const missing = data.jobs.filter((j) => !store.jobs.has(j.id));
    if (store.jobs.size + missing.length > 200)
      throw new Error('Restoring would exceed the 200 batch limit.');
    for (const job of missing) addAccountVerdicts(job);
    const plan = data.monitor;
    if (plan) {
      presetInput(plan);
      plan.policy = readPolicy(plan.policy);
      if (
        plan.id !== ACCOUNT_MONITOR_ID ||
        !Array.isArray(plan.monitorModels) ||
        plan.monitorModels.some((id) => typeof id !== 'string')
      )
        throw new Error('Invalid monitoring backup');
    }
    for (const job of missing) {
      await store.save(job);
      store.jobs.set(job.id, job);
    }
    // Never dispatch a restored schedule or refund rounds that have already run.
    if (plan)
      await presets.update(ACCOUNT_MONITOR_ID, (current) => {
        const now = Date.now();
        return {
          ...plan,
          savedAt: now,
          nextRunAt: null,
          recheck: undefined,
          usage: {
            day: localDay(now),
            rounds: Math.max(current ? usedToday(current, now) : 0, usedToday(plan, now)),
          },
        };
      });
    return { at: data.at, count: missing.length, paused: !!plan };
  }
}

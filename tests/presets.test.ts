import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server';
import type { Preset, Updates } from '../src/types';

import { ACCOUNT_MONITOR_ID } from '../src/types';
import { monitorTargets } from '../src/account-monitor';
import { demoAccounts, demoModels, demoHistory } from '../src/demo';

async function openDemo(dir: string, uiDir: string) {
  const service = await startServer({ port: 0, dataDir: dir, uiDir, demo: true });
  const origin = `http://127.0.0.1:${service.port}`;
  const page = await (await fetch(origin)).text();
  const { token } = JSON.parse(page.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1]);
  const api = (path: string, method = 'GET', body?: object) =>
    fetch(`${origin}/api/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { service, api };
}

test('legacy custom schedules remain on disk but cannot run or be edited', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fp-legacy-'));
  const uiDir = join(dir, 'ui');
  const file = join(dir, 'demo-presets.json');
  const legacy = {
    id: 'old-schedule',
    name: 'legacy',
    intervalMinutes: 1,
    config: demoHistory().config,
    nextRunAt: Date.now() - 60000,
  };
  await mkdir(uiDir);
  await writeFile(join(uiDir, 'index.html'), '<head></head>');
  await writeFile(file, JSON.stringify([legacy]));
  const { service, api } = await openDemo(dir, uiDir);
  try {
    const state = (await (await api('bootstrap')).json()) as Updates;
    expect(state.presets).toEqual([]);
    expect((await api('presets', 'POST', legacy)).status).toBe(404);
    expect((await api('presets/' + legacy.id, 'POST', { enabled: true })).status).toBe(404);
    expect((await api('presets/' + legacy.id, 'DELETE')).status).toBe(404);
    expect(
      (
        await api('monitor', 'POST', {
          action: 'save',
          models: [demoModels[0].id],
          intervalMinutes: 60,
        })
      ).ok,
    ).toBe(true);
    expect((await api('monitor', 'POST', { action: 'pause' })).ok).toBe(true);
    const after = (await (await api('updates?since=-1')).json()) as Updates;
    expect(after.presets.map((p) => p.id)).toEqual([ACCOUNT_MONITOR_ID]);
    expect(after.presets[0].nextRunAt).toBeNull();
    expect(after.jobs?.some((j) => j.preset?.id === legacy.id)).toBe(false);
    const stored = JSON.parse(await readFile(file, 'utf8'));
    expect(stored.find((item: Preset) => item.id === legacy.id)).toEqual(legacy);
  } finally {
    await service.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('rebuilds the monitored pairs from available models and current accounts without truncation', () => {
  const ids = [demoModels[0].id, demoModels[1].id, 'missing/model'];
  const accounts = Array.from({ length: 25 }, (_, index) => ({
    ...demoAccounts[0],
    id: String(index),
  }));
  expect(monitorTargets(ids, demoModels, accounts)).toHaveLength(25);
  const expanded = monitorTargets(ids, demoModels, [...accounts, demoAccounts[2]]);
  expect(expanded).toHaveLength(26);
  expect(expanded.at(-1)).toEqual({ model: ids[1], account: 'demo-c', accountName: 'Demo C' });
  expect(monitorTargets(ids, demoModels.slice(1), accounts)).toEqual([]);
});

test('monitor starts immediately, persists verdicts, pauses, and refreshes once when overdue', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fp-monitor-'));
  const file = join(dir, 'demo-presets.json');
  const uiDir = join(dir, 'ui');
  await mkdir(uiDir);
  await writeFile(join(uiDir, 'index.html'), '<head></head>');
  let { service, api } = await openDemo(dir, uiDir);
  const state = async () => (await (await api('updates?since=-1')).json()) as Updates;
  const monitorJobs = async () =>
    (await state()).jobs!.filter((j) => j.preset?.id === ACCOUNT_MONITOR_ID);
  const post = (body: object) => api('monitor', 'POST', body);
  const waitFor = async (predicate: () => Promise<boolean>) => {
    for (let i = 0; i < 250; i++) {
      if (await predicate()) return;
      await Bun.sleep(25);
    }
    throw new Error('Monitor did not reach expected state');
  };
  try {
    const draft = {
      action: 'save',
      models: demoModels.slice(0, 2).map((m) => m.id),
      intervalMinutes: 1,
    };
    expect((await post({ ...draft, models: [] })).status).toBe(400);
    expect((await post({ ...draft, intervalMinutes: 0 })).status).toBe(400);
    expect((await state()).presets).toHaveLength(0);
    expect((await post(draft)).ok).toBe(true);
    await waitFor(async () => (await monitorJobs()).length === 1);
    expect((await post({ action: 'run' })).status).toBe(409);
    expect((await api('jobs', 'DELETE')).status).toBe(409);
    expect((await api('presets/' + ACCOUNT_MONITOR_ID, 'DELETE')).status).toBe(404);
    await waitFor(async () => !(await state()).monitorRunning);
    const [job] = await monitorJobs();
    expect(job.config.targets.map((t) => t.account)).toEqual(['demo-a', 'demo-b', 'demo-c']);
    expect(job.results.map((r) => r.verdict?.automatic)).toEqual(['normal', 'degraded', 'normal']);
    expect(job.alert).toBe('unread');
    expect((await api('jobs/' + job.id + '/ack', 'POST')).ok).toBe(true);
    expect((await state()).presets[0].nextRunAt!).toBeGreaterThan(Date.now());
    expect((await post({ action: 'pause' })).ok).toBe(true);
    await service.close();
    ({ service, api } = await openDemo(dir, uiDir));
    expect((await state()).presets[0].nextRunAt).toBeNull();
    expect((await monitorJobs())[0].results[0].verdict?.automatic).toBe('normal');
    expect((await monitorJobs())[0].alert).toBe('read');
    expect((await post({ action: 'run' })).status).toBe(409);
    expect((await post({ action: 'resume' })).ok).toBe(true);
    await waitFor(async () => (await monitorJobs()).length === 2);
    await service.close();
    const data = JSON.parse(await readFile(file, 'utf8'));
    data[0].nextRunAt = Date.now() - 180000;
    await writeFile(file, JSON.stringify(data));
    ({ service, api } = await openDemo(dir, uiDir));
    await waitFor(async () => (await monitorJobs()).length === 3);
    expect((await state()).presets[0].nextRunAt!).toBeGreaterThan(Date.now());
  } finally {
    await service.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 15000);

test('monitor budget survives edits, pause, clearing history and restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fp-budget-'));
  const uiDir = join(dir, 'ui');
  await mkdir(uiDir);
  await writeFile(join(uiDir, 'index.html'), '<head></head>');
  let { service, api } = await openDemo(dir, uiDir);
  const draft = {
    action: 'save',
    models: [demoModels[0].id],
    intervalMinutes: 1,
    policy: { dailyLimit: 1, alerts: false },
  };
  const post = (body: object) => api('monitor', 'POST', body);
  try {
    expect((await post({ ...draft, policy: { start: '24:90' } })).status).toBe(400);
    expect((await post(draft)).ok).toBe(true);
    let updated: Updates | undefined;
    for (let i = 0; i < 220; i++) {
      updated = (await (await api('updates?since=-1')).json()) as Updates;
      if (!updated.monitorRunning && updated.presets[0].usage) break;
      await Bun.sleep(25);
    }
    expect(updated?.jobs?.[0].alert).toBeUndefined();
    expect(updated?.jobs?.[0].results[1].verdict?.automatic).toBe('degraded');
    const day = updated!.presets[0].usage!.day;
    expect((await api('jobs', 'DELETE')).ok).toBe(true);
    const cleared = (await (await api('updates?since=-1')).json()) as Updates;
    expect(cleared.jobs).toEqual([]);
    expect(cleared.presets).toEqual(updated!.presets);
    expect(await readdir(join(dir, 'demo-jobs'))).toEqual([]);
    await post({ action: 'pause' });
    await post(draft);
    await service.close();
    ({ service, api } = await openDemo(dir, uiDir));
    const preset = (await (await post({ action: 'run' })).json()) as Preset;
    expect(preset.usage).toEqual({ day, rounds: 1 });
    expect(preset.nextRunAt!).toBeGreaterThan(Date.now());
    expect(await (await api('jobs')).json()).toEqual([]);
  } finally {
    await service.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 10000);

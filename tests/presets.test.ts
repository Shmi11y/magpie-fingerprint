import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server';
import type { Job, Preset, PresetInput, Updates } from '../src/types';

test('opens a saved preset on schedule, clears history, and skips missed runs on restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fingerprint-presets-test-'));
  const file = join(dir, 'demo-presets.json');
  const uiDir = join(dir, 'ui');
  const draft: PresetInput = {
    name: 'Two demo accounts',
    intervalMinutes: 1,
    config: {
      targets: ['demo-a', 'demo-b'].map((account) => ({
        model: 'anthropic/claude-sonnet-4.6',
        account,
      })),
      api: 'auto',
      effort: '',
      serviceTier: 'default',
      strict: false,
      targetParallel: 2,
      sampleParallel: 3,
      deadlineSeconds: 30,
    },
  };
  let service: Awaited<ReturnType<typeof startServer>> | undefined;
  async function open() {
    service = await startServer({ port: 0, dataDir: dir, uiDir, demo: true });
    const origin = `http://127.0.0.1:${service.port}`;
    const page = await (await fetch(origin)).text();
    const { token } = JSON.parse(page.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1]);
    return (path: string, method = 'GET', body?: object) =>
      fetch(`${origin}/api/${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
  }
  async function setDueTime(time: number) {
    const stored = JSON.parse(await readFile(file, 'utf8')) as Preset[];
    stored[0].nextRunAt = time;
    await writeFile(file, JSON.stringify(stored));
  }
  try {
    await mkdir(uiDir);
    await writeFile(join(uiDir, 'index.html'), '<head></head>');
    let api = await open();
    expect((await api('presets', 'POST', { ...draft, intervalMinutes: 0 })).status).toBe(400);
    const created = await api('presets', 'POST', draft);
    expect(created.status).toBe(201);
    let preset = (await created.json()) as Preset;
    const path = `presets/${preset.id}`;
    expect(preset.nextRunAt).toBeNull();
    expect(preset.config.targets.map((target) => target.accountName)).toEqual(['Demo A', 'Demo B']);
    const before = Date.now();
    preset = (await (await api(path, 'POST', { enabled: true })).json()) as Preset;
    expect(preset.nextRunAt).toBeGreaterThanOrEqual(before + 60_000);
    const paused = (await (await api(path, 'POST', { enabled: false })).json()) as Preset;
    expect(paused.nextRunAt).toBeNull();
    expect((await (await api('jobs')).json()) as Job[]).toHaveLength(1);
    await api(path, 'POST', { enabled: true });
    expect((await (await api('jobs')).json()) as Job[]).toHaveLength(1);

    await service!.close();
    await setDueTime(Date.now() + 600);
    api = await open();
    let job: Job | undefined;
    for (let attempt = 0; attempt < 100 && !job; attempt++) {
      const jobs = (await (await api('jobs')).json()) as Job[];
      job = jobs.find((item) => item.preset?.id === preset.id);
      if (!job) await Bun.sleep(20);
    }
    expect(job?.preset?.name).toBe(draft.name);
    expect(job?.config.targets.map((target) => target.account)).toEqual(['demo-a', 'demo-b']);
    expect((await api('jobs', 'DELETE')).status).toBe(409);
    let cleared: Response | undefined;
    for (let attempt = 0; attempt < 200; attempt++) {
      cleared = await api('jobs', 'DELETE');
      if (cleared.ok) break;
      await Bun.sleep(20);
    }
    expect(cleared?.status).toBe(200);
    const update = (await (await api('updates?since=-1')).json()) as Updates;
    expect(update.jobs).toEqual([]);
    expect(update.presets.map((item) => item.id)).toEqual([preset.id]);
    expect(await readdir(join(dir, 'demo-jobs'))).toEqual([]);

    await service!.close();
    await setDueTime(Date.now() - 180_000);
    const restartedAt = Date.now();
    api = await open();
    const afterRestart = (await (await api('updates?since=-1')).json()) as Updates;
    expect(afterRestart.presets[0].nextRunAt).toBeGreaterThanOrEqual(restartedAt + 60_000);
    expect(afterRestart.jobs).toEqual([]);
  } finally {
    await service?.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 10_000);

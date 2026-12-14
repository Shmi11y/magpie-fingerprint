import { expect, test } from 'bun:test';
import { mkdtemp, mkdir, writeFile, readFile, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server';
import type { Job } from '../src/types';
import { cacheFixture } from './bank-fixture';

// StockRabbit's case (plugins#615): Magpie 0.1.2587, workbuddy's
// deepseek-v4.1-flash, an account named 北冥 beside one named by its email.
const MODEL = 'workbuddy/deepseek-v4.1-flash';
const OTHER_MODEL = 'openai/test-model';
const SECOND_ACCOUNT = 'seat-b@example.test';
const config = (account: string) => ({
  targets: [{ model: MODEL, account }],
  api: 'auto',
  effort: '',
  serviceTier: 'default',
  strict: true,
  targetParallel: 1,
  sampleParallel: 3,
  deadlineSeconds: 30,
});
// a job saved by 0.2.1, as the issue quotes it: no account anywhere
const oldJob = {
  id: 'old-job-0-2-1',
  createdAt: '2026-11-01T00:00:00.000Z',
  finishedAt: '2026-11-01T00:01:00.000Z',
  state: 'completed',
  config: { ...config(''), targets: [{ model: MODEL }] },
  challenges: [],
  results: [
    {
      id: 'target-1',
      target: { model: MODEL },
      api: 'chat_completions',
      state: 'completed',
      samples: [],
      provenance: [],
      analysis: null,
      error: null,
    },
  ],
  bank: { builtAt: 'test-snapshot', sdk: '0.2.0' },
};

test('single and multi-account batches send each target’s own pin and retain it in history', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fingerprint-account-test-'));
  const requests: { model: string; pin: string; prompt: string }[] = [];
  let simulateLimits = false;
  const gateway = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === '/v1/models')
        return Response.json({
          data: [MODEL, OTHER_MODEL].map((id) => ({
            id,
            native_endpoints: ['/v1/chat/completions'],
          })),
        });
      if (url.pathname === '/v1/magpie/quotas')
        return Response.json({
          data: [
            { provider: 'workbuddy', name: 'WorkBuddy', kind: 'subscription', user: '北冥' },
            {
              provider: 'workbuddy',
              name: 'WorkBuddy',
              kind: 'subscription',
              user: SECOND_ACCOUNT,
              alias: 'Second seat',
            },
            {
              provider: 'openai',
              kind: 'subscription',
              user: '北冥',
              alias: 'Other provider seat',
            },
          ],
        });
      if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
        const body = (await req.json()) as { model: string; messages: { content: string }[] };
        const pin = req.headers.get('x-magpie-account') || '';
        const prompt = body.messages.at(-1)!.content;
        requests.push({ model: body.model, pin, prompt });
        const chunk = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
        if (simulateLimits) {
          if (decodeURIComponent(pin) === SECOND_ACCOUNT)
            return new Response(
              chunk({
                type: 'error',
                error: { status: 429, code: 'rate_limit_exceeded', message: 'Retry later' },
              }) + 'data: [DONE]\n\n',
              { headers: { 'content-type': 'text/event-stream' } },
            );
          return Response.json(
            { error: { code: 'insufficient_quota', message: 'private-gateway-detail' } },
            { status: 429 },
          );
        }
        return new Response(
          chunk({ choices: [{ delta: { content: '1, 2, 3' } }] }) +
            chunk({ choices: [{ delta: {}, finish_reason: 'stop' }] }) +
            'data: [DONE]\n\n',
          { headers: { 'content-type': 'text/event-stream' } },
        );
      }
      return new Response('not here', { status: 404 });
    },
  });
  let service: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    await mkdir(join(dir, 'ui'));
    await writeFile(join(dir, 'ui/index.html'), '<head></head>');
    await writeFile(join(dir, 'reference.bin'), cacheFixture());
    await utimes(join(dir, 'reference.bin'), new Date(0), new Date(0));
    await mkdir(join(dir, 'jobs'));
    await writeFile(join(dir, 'jobs', `${oldJob.id}.json`), JSON.stringify(oldJob));
    service = await startServer({
      port: 0,
      dataDir: dir,
      uiDir: join(dir, 'ui'),
      gateway: `http://127.0.0.1:${gateway.port}`,
      apiKey: 'gateway-secret',
      bankSource: 'http://127.0.0.1:9/',
      demo: false,
    });
    const base = `http://127.0.0.1:${service.port}`;
    const html = await (await fetch(base)).text();
    const token = JSON.parse(html.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1]).token;
    const api = (path: string, init: RequestInit = {}) =>
      fetch(`${base}/api/${path}`, {
        ...init,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      });

    const boot = await (await api('bootstrap')).json();
    // the old job loads as it was saved
    expect(boot.jobs.map((j: { id: string }) => j.id)).toContain(oldJob.id);
    const old = boot.jobs.find((j: { id: string }) => j.id === oldJob.id);
    expect(old.config.account).toBeUndefined();
    expect(old.results[0].target).toEqual({ model: MODEL });
    // the account selector names the seat, not the provider
    expect(boot.accounts).toContainEqual({ provider: 'workbuddy', id: '北冥', name: '北冥' });

    const run = async (body: object): Promise<Job> => {
      const created = await api('jobs', { method: 'POST', body: JSON.stringify(body) });
      expect(created.status).toBe(202);
      let job = (await created.json()) as Job;
      for (let i = 0; i < 500 && ['queued', 'running'].includes(job.state); i++) {
        await Bun.sleep(10);
        job = (await (await api(`jobs/${job.id}`)).json()) as Job;
      }
      // The fixture replies are deliberately too short to score with the empty bank.
      expect(job.state).toBe('failed');
      if (!simulateLimits)
        for (const result of job.results)
          for (const sample of result.samples)
            expect(sample.error).toMatch(/Too few valid numbers/);
      return job;
    };
    const job = await run(config('北冥'));
    // every sample reached Magpie, pinned to 北冥 percent-encoded
    expect(requests.map(({ pin }) => pin)).toEqual(Array(3).fill('%E5%8C%97%E5%86%A5'));
    requests.length = 0;
    const multi = await run({
      ...config(''),
      targets: [
        { model: MODEL, account: '北冥' },
        { model: MODEL, account: 'Second seat' },
        { model: OTHER_MODEL, account: '北冥' },
      ],
      targetParallel: 3,
    });
    const expectedTargets = [
      { model: MODEL, account: '北冥', accountName: '北冥' },
      { model: MODEL, account: SECOND_ACCOUNT, accountName: 'Second seat' },
      { model: OTHER_MODEL, account: '北冥', accountName: 'Other provider seat' },
    ];
    expect(requests).toHaveLength(9);
    for (const target of expectedTargets) {
      const samples = requests.filter(
        (request) =>
          request.model === target.model && decodeURIComponent(request.pin) === target.account,
      );
      expect(samples.map((sample) => sample.prompt).sort()).toEqual(
        multi.challenges.map((challenge) => challenge.prompt).sort(),
      );
    }
    const exported = (await (await api(`jobs/${multi.id}/export`)).json()) as Job;
    expect(exported.config.account).toBeUndefined();
    expect(exported.results.map((result) => result.target)).toEqual(expectedTargets);
    simulateLimits = true;
    const failures = await run({ ...config(''), targets: expectedTargets.slice(0, 2) });
    expect(failures.results.map((r) => r.verdict?.failure)).toEqual(['quota', 'rate']);
    for (const r of failures.results)
      expect(r.provenance.map((p) => p.httpStatus)).toEqual([429, 429, 429]);
    expect(JSON.stringify(failures)).not.toContain('private-gateway-detail');
    expect(await readFile(join(dir, 'jobs', failures.id + '.json'), 'utf8')).not.toContain(
      'private-gateway-detail',
    );
    await service.close();
    service = undefined;
    const saved = JSON.parse(await readFile(join(dir, 'jobs', `${job.id}.json`), 'utf8'));
    expect(saved.config.account).toBe('北冥');
    expect(saved.config.accountName).toBe('北冥');
    expect(saved.config.targets[0]).toEqual({ model: MODEL, account: '北冥', accountName: '北冥' });
    expect(saved.results[0].target).toEqual({ model: MODEL, account: '北冥', accountName: '北冥' });
    const savedMulti = JSON.parse(
      await readFile(join(dir, 'jobs', `${multi.id}.json`), 'utf8'),
    ) as Job;
    expect(savedMulti.config.targets).toEqual(expectedTargets);
  } finally {
    await service?.close();
    gateway.stop(true);
    await rm(dir, { recursive: true, force: true });
  }
});

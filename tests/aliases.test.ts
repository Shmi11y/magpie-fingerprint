import { test, expect } from 'bun:test';
import { createJob, runJob } from '../src/detector';
import { addAccountVerdicts } from '../src/verdict';
import { markFor, nextAlias, syncAliases } from '../src/aliases';
import { combined } from '../src/strategy';
import type { Account } from '../src/types';
const id = 'demo@example.invalid · Team';
const accounts: Account[] = [{ id, name: id, provider: 'codex' }];
const model = {
  id: 'codex/wanted',
  name: 'wanted',
  provider: 'codex',
  efforts: ['default'],
  nativeEndpoints: ['/v1/responses'],
};
async function check(replies: string[], strict = false) {
  const job = createJob(
    {
      targets: [{ model: model.id, account: id }],
      api: 'auto',
      effort: 'default',
      serviceTier: 'default',
      strict,
      targetParallel: 1,
      sampleParallel: 1,
      deadlineSeconds: 30,
    },
    [model],
    'test',
    accounts,
  );
  let i = 0;
  await runJob(job, {
    detector: {
      analyze: (xs: { text: string }[]) => {
        const leader = xs.length > 1 ? 'wanted' : xs[0].text;
        return {
          decision: 'partial',
          used_outputs: xs.length,
          results:
            leader === 'invalid'
              ? []
              : [{ model: leader }, { model: leader === 'wanted' ? 'other' : 'wanted' }],
        };
      },
    } as never,
    signal: new AbortController().signal,
    sampleEndpoint: () => ({ baseUrl: 'https://test.invalid', apiKey: 'test' }),
    sample: async (_, c) => {
      const text = replies[i++];
      return {
        state: text ? 'complete' : 'failed',
        text,
        raw_text: text,
        count: 300,
        expected_count: c.expected_count,
        first_byte_ms: 1,
        response_model: 'wanted',
        response_id: 'test',
        error: text ? null : 'HTTP 503',
      };
    },
    onUpdate: () => {},
  });
  job.results[0].provenance.forEach((p) => (p.sentAt = 1));
  addAccountVerdicts(job);
  return job;
}
test('one disagreement beats the aggregate and survives a smart check', async () => {
  const j = await check(['wanted', 'other', 'wanted']);
  const r = j.results[0];
  expect(r.verdict?.automatic).toBe('degraded');
  expect(r.sampleLeaders).toEqual(['wanted', 'other', 'wanted']);
  expect(markFor(r)).toBe('降智');
  expect(
    combined(
      {
        ...r,
        steps: [{ method: 'fingerprint', start: 0, count: 3, state: r.state, verdict: r.verdict }],
      },
      true,
    ).automatic,
  ).toBe('degraded');
});
test('incomplete fingerprints, including strict mode and no results, trigger throttling except quota', async () => {
  for (const answers of [
    ['other', 'wanted', ''],
    ['other', '', ''],
    ['', '', ''],
    ['wanted', 'invalid', 'wanted'],
  ]) {
    const j = await check(answers, true);
    const r = j.results[0];
    expect(markFor(r)).toBe('限流降智');
    if (answers[0] === 'other') expect(r.sampleLeaders?.[0]).toBe('other');
    r.provenance[0].failure = 'quota';
    expect(markFor(r)).toBeUndefined();
  }
});
test('manual alias, custom suffix, overlapping models and recovery', async () => {
  let alias = '降智';
  const command = async (key: string, value?: string) => {
    expect(key).toBe(id);
    if (value !== undefined) alias = value;
    return alias;
  };
  const j = await check(['wanted', 'wanted', 'wanted']);
  await syncAliases(j, accounts, [], command);
  expect(alias).toBe('');
  alias = '工作 · A';
  const fail = await check(['', '', '']);
  fail.results.push(j.results[0]);
  await syncAliases(fail, accounts, [], command);
  expect(alias).toBe('限流降智 · 工作 · A');
  await syncAliases(j, accounts, [], command);
  expect(alias).toBe('工作 · A');
  expect(nextAlias('降智研究', '恢复')).toBe('降智研究');
  expect(nextAlias('降智', '降智')).toBe('降智');
});
test('no writes for ambiguous, exhausted, skipped, cancelled, demo or unpinned accounts; CLI failure isolated', async () => {
  let calls = 0;
  const cmd = async () => {
    calls++;
    throw Error('no cli');
  };
  const j = await check(['other', 'wanted', 'wanted']);
  const r = j.results[0];
  await syncAliases(j, [...accounts, ...accounts], [], cmd);
  await syncAliases({ ...j, demo: true }, accounts, [], cmd);
  await syncAliases({ ...j, state: 'cancelled' }, accounts, [], cmd);
  await syncAliases(
    j,
    [{ ...accounts[0], quota: { state: 'empty', readAt: 0, validUntil: 1 } }],
    [],
    cmd,
  );
  expect(markFor({ ...r, skip: 'budget' })).toBeUndefined();
  expect(markFor({ ...r, state: 'cancelled' })).toBeUndefined();
  await syncAliases({ ...j, results: [{ ...r, target: { model: model.id } }] }, accounts, [], cmd);
  expect(calls).toBe(0);
  await syncAliases(j, accounts, [], cmd);
  expect(calls).toBe(1);
  expect(r.verdict?.aliasSync).toBe('error');
});

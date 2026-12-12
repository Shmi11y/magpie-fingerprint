import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { demoAccounts, demoHistory, demoModels } from '../src/demo';
import { addAccountVerdicts } from '../src/verdict';
import { AccountVerdicts } from '../web/account-verdict';
import { MonitorSettings } from '../web/monitor-settings';

test('dashboard prioritizes abnormal accounts, follows manual overrides and flags missing models', () => {
  const job = demoHistory();
  addAccountVerdicts(job);
  const render = () =>
    renderToStaticMarkup(
      <AccountVerdicts
        availableModels={demoModels.slice(0, 1)}
        accounts={demoAccounts}
        jobs={[job]}
        monitoredModels={demoModels.slice(0, 2).map((m) => m.id)}
        locale="zh-Hans"
        onChange={async () => {}}
        renderDetails={() => null}
      />,
    );
  const html = render();
  expect(html).toContain('疑似降智 · 1');
  expect(html).toContain('暂无可用模型 · 1');
  expect(html.indexOf('Demo B')).toBeLessThan(html.indexOf('Demo A'));
  job.results[1].verdict!.override = { status: 'normal', updatedAt: new Date().toISOString() };
  expect(render()).toContain('正常 · 2');
});

test('first setup previews quota and covers all providers with an available model', () => {
  const html = renderToStaticMarkup(
    <MonitorSettings
      accounts={demoAccounts}
      models={demoModels}
      running={false}
      ready
      locale="zh-Hans"
      onAction={async () => false}
    />,
  );
  expect(html).toContain('覆盖 3/3 个账号 · 每轮 9 次请求');
  expect(html).toContain('保存并开始首轮');
});

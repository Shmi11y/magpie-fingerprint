(() => {
  const messages = {
    en: {
      loading: 'Loading account status…',
      remote: 'Open account detection status in local Magpie.',
      failed: 'Unable to reach Model Fingerprint Detector. Reopen provider settings to retry.',
    },
    'zh-Hans': {
      loading: '正在读取账号检测状态…',
      remote: '请在本机 Magpie 中查看账号检测状态。',
      failed: '无法连接指纹检测服务，请重新打开供应商设置。',
    },
    'zh-Hant': {
      loading: '正在讀取帳號檢測狀態…',
      remote: '請在本機 Magpie 中檢視帳號檢測狀態。',
      failed: '無法連線指紋檢測服務，請重新開啟供應商設定。',
    },
  };
  function pickLocale(lang) {
    const parts = String(lang || 'en')
      .toLowerCase()
      .replaceAll('_', '-')
      .split('-');
    if (parts[0] !== 'zh') return 'en';
    if (parts.includes('hant') || (!parts.includes('hans') && parts.some((p) => ['tw', 'hk', 'mo'].includes(p))))
      return 'zh-Hant';
    return 'zh-Hans';
  }
  const hint = document.getElementById('hint');
  let text = messages.en;
  return (async () => {
    const theme = (await window.magpie?.ready) || {};
    const locale = pickLocale(theme.lang);
    text = messages[locale] || messages.en;
    document.documentElement.lang = locale;
    hint.textContent = text.loading;
    const provider = window.magpie?.context?.provider?.id;
    const host = String(location.hostname || '')
      .toLowerCase()
      .replace(/^\[|\]$/g, '');
    const local =
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '::1' ||
      /^127\./.test(host);
    if (!provider || !local) {
      hint.textContent = text.remote;
      return;
    }
    const config = (await window.magpie?.options?.get?.()) || {};
    const port = Number(config.port ?? 4388);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
    const url = new URL(`http://127.0.0.1:${port}/`);
    url.searchParams.set('uiOrigin', url.origin);
    url.searchParams.set('provider', provider);
    url.searchParams.set('panel', 'status');
    url.searchParams.set('theme', theme.dark ? 'dark' : 'light');
    if (theme.lang) url.searchParams.set('lang', theme.lang);
    location.replace(url.href);
  })().catch(() => {
    hint.textContent = text.failed;
  });
})();

(() => {
  'use strict';

  const STORAGE_KEY = 'ashare_monitor_state_v1';
  const MAX_HISTORY_POINTS = 36;
  const MAX_ALERT_LOGS = 100;

  const INDEX_CODES = ['sh000001', 'sz399001', 'sz399006'];

  // 常见 A 股股票内置词典（用于离线搜索补全与模拟演示）
  const POPULAR_STOCKS = [
    { code: 'sh600519', rawCode: '600519', name: '贵州茅台', basePrice: 1528.00 },
    { code: 'sz300750', rawCode: '300750', name: '宁德时代', basePrice: 248.60 },
    { code: 'sz000001', rawCode: '000001', name: '平安银行', basePrice: 11.42 },
    { code: 'sz002594', rawCode: '002594', name: '比亚迪', basePrice: 292.30 },
    { code: 'sh601318', rawCode: '601318', name: '中国平安', basePrice: 54.80 },
    { code: 'sh600036', rawCode: '600036', name: '招商银行', basePrice: 38.65 },
    { code: 'sz000858', rawCode: '000858', name: '五粮液', basePrice: 138.20 },
    { code: 'sh601012', rawCode: '601012', name: '隆基绿能', basePrice: 18.45 },
    { code: 'sh688981', rawCode: '688981', name: '中芯国际', basePrice: 92.10 },
    { code: 'sz300059', rawCode: '300059', name: '东方财富', basePrice: 24.15 },
    { code: 'sh600900', rawCode: '600900', name: '长江电力', basePrice: 28.90 },
    { code: 'sz000333', rawCode: '000333', name: '美的集团', basePrice: 73.50 },
    { code: 'sh601899', rawCode: '601899', name: '紫金矿业', basePrice: 16.88 },
    { code: 'sh600030', rawCode: '600030', name: '中信证券', basePrice: 28.30 },
    { code: 'sh601138', rawCode: '601138', name: '工业富联', basePrice: 22.75 },
    { code: 'sz002475', rawCode: '002475', name: '立讯精密', basePrice: 41.20 },
    { code: 'sh600276', rawCode: '600276', name: '恒瑞医药', basePrice: 48.60 },
    { code: 'sz300124', rawCode: '300124', name: '汇川技术', basePrice: 61.80 },
    { code: 'sh688041', rawCode: '688041', name: '海光信息', basePrice: 126.40 },
    { code: 'sh600809', rawCode: '600809', name: '山西汾酒', basePrice: 196.50 },
    { code: 'sz000651', rawCode: '000651', name: '格力电器', basePrice: 44.30 },
    { code: 'sh601398', rawCode: '601398', name: '工商银行', basePrice: 6.45 },
    { code: 'sh600000', rawCode: '600000', name: '浦发银行', basePrice: 10.12 },
    { code: 'sh601857', rawCode: '601857', name: '中国石油', basePrice: 8.62 },
    { code: 'sh603259', rawCode: '603259', name: '药明康德', basePrice: 58.90 },
    { code: 'sz002371', rawCode: '002371', name: '北方华创', basePrice: 382.00 },
    { code: 'sh000001', rawCode: '000001', name: '上证指数', basePrice: 3368.25, isIndex: true },
    { code: 'sz399001', rawCode: '399001', name: '深证成指', basePrice: 10624.80, isIndex: true },
    { code: 'sz399006', rawCode: '399006', name: '创业板指', basePrice: 2218.40, isIndex: true },
  ];

  const DEFAULT_STATE = {
    watchlist: ['sh600519', 'sz300750', 'sz000001', 'sz002594'],
    rules: [
      {
        id: 'seed-1',
        code: 'sh600519',
        type: 'pct_gte',
        target: 2.0,
        repeat: 'once',
        cooldownMin: 5,
        enabled: true,
        triggered: false,
        lastTriggeredAt: 0,
        note: '涨幅达到 +2% 关注压力位',
      },
      {
        id: 'seed-2',
        code: 'sz300750',
        type: 'pct_lte',
        target: -2.5,
        repeat: 'once',
        cooldownMin: 5,
        enabled: true,
        triggered: false,
        lastTriggeredAt: 0,
        note: '回踩关注低吸机会',
      },
    ],
    logs: [],
    settings: {
      intervalMs: 5000,
      sound: true,
      desktopNotify: false,
      titleBlink: true,
      tradingOnly: false,
      theme: 'dark',
      wechat: {
        enabled: false,
        provider: 'pushplus',
        pushplusToken: '',
        pushplusTopic: '',
        serverchanKey: '',
        wecomWebhook: '',
        wxpusherAppToken: '',
        wxpusherUids: '',
      },
    },
  };

  // 运行时状态
  let state = loadState();
  let quotesMap = new Map();       // code -> quote object
  let prevPriceMap = new Map();    // code -> previous rendered price
  let historyMap = new Map();      // code -> number[]
  let triggeredRowSet = new Set(); // code recently triggered
  let demoMode = false;
  let pollTimer = null;
  let isFetching = false;
  let searchTimer = null;
  let titleBlinkTimer = null;
  let originalTitle = document.title;
  let audioCtx = null;
  let lastSource = '—';
  let serverProxyAvailable = null; // null=unknown, true/false
  let bannerDismissed = false;

  // DOM 缓存
  const dom = {};

  function cacheDom() {
    [
      'marketBadge', 'marketStatusText', 'sourceBadge', 'lastUpdateText',
      'demoToggleBtn', 'demoBtnLabel', 'mobileAccessBtn', 'soundToggleBtn', 'soundIcon',
      'notifyPermBtn', 'refreshNowBtn', 'themeToggleBtn', 'themeIcon', 'themeColorMeta',
      'tabRuleBadge', 'tabLogBadge',
      'mobileModal', 'closeMobileModalBtn', 'okMobileModalBtn', 'lanUrlsList',
      'statusBanner', 'statusBannerText', 'bannerDemoBtn', 'bannerCloseBtn',
      'indexCards', 'kpiWatchCount', 'kpiRuleCount', 'kpiTriggeredCount', 'intervalSelect',
      'stockSearchInput', 'searchDropdown', 'addStockBtn',
      'watchlistBody', 'emptyWatchlist',
      'rulesList', 'emptyRules', 'newRuleGlobalBtn',
      'alertLogs', 'emptyLogs', 'testAlertBtn', 'clearLogsBtn',
      'optSound', 'optDesktopNotify', 'optTitleBlink', 'optTradingOnly',
      'exportBtn', 'importBtn', 'importFileInput',
      'optWechatEnabled', 'wechatStatusBadge', 'wechatProviderSelect',
      'wxPushplusToken', 'wxPushplusTopic', 'wxServerchanKey',
      'wxWecomWebhook', 'wxWxpAppToken', 'wxWxpUids',
      'testWechatBtn', 'exportCloudBtn', 'wechatHint',
      'ruleModal', 'ruleModalTitle', 'closeRuleModalBtn', 'cancelRuleModalBtn',
      'ruleForm', 'ruleIdInput', 'ruleStockSelect', 'ruleCurrentPriceHint',
      'ruleTypeSelect', 'ruleTargetLabel', 'ruleTargetInput', 'quickPresets',
      'ruleDiffPreview', 'ruleRepeatSelect', 'ruleCooldownInput', 'cooldownGroup',
      'ruleNoteInput', 'toastContainer',
    ].forEach((id) => {
      dom[id] = document.getElementById(id);
    });
  }

  // ---------- 工具函数 ----------

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      const mergedSettings = {
        ...DEFAULT_STATE.settings,
        ...(parsed.settings || {}),
      };
      mergedSettings.wechat = {
        ...DEFAULT_STATE.settings.wechat,
        ...((parsed.settings && parsed.settings.wechat) || {}),
      };
      return {
        watchlist: Array.isArray(parsed.watchlist) ? parsed.watchlist : [...DEFAULT_STATE.watchlist],
        rules: Array.isArray(parsed.rules) ? parsed.rules : [],
        logs: Array.isArray(parsed.logs) ? parsed.logs : [],
        settings: mergedSettings,
      };
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }

  function uid() {
    return 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function normalizeCode(input) {
    const clean = String(input || '').trim().toLowerCase();
    if (!clean) return null;
    if (/^(sh|sz|bj)\d{6}$/.test(clean)) return clean;
    if (/^\d{6}$/.test(clean)) {
      if (/^(600|601|603|605|688|689|900|510|511|512|513|515|516|518|560|561|562|563|588)/.test(clean)) {
        return 'sh' + clean;
      }
      if (/^(430|830|831|832|833|834|835|836|837|838|839|870|871|872|873|920)/.test(clean)) {
        return 'bj' + clean;
      }
      return 'sz' + clean;
    }
    return null;
  }

  function codeToMarket(code) {
    return code.slice(0, 2);
  }

  function codeToRaw(code) {
    return code.slice(2);
  }

  function codeToSecid(code) {
    const mkt = codeToMarket(code);
    const raw = codeToRaw(code);
    return (mkt === 'sh' ? '1.' : '0.') + raw;
  }

  function formatNum(n, digits = 2) {
    if (!Number.isFinite(n)) return '—';
    return n.toFixed(digits);
  }

  function formatSigned(n, digits = 2, suffix = '') {
    if (!Number.isFinite(n)) return '—';
    const sign = n > 0 ? '+' : '';
    return sign + n.toFixed(digits) + suffix;
  }

  function formatAmount(amountYuan) {
    if (!Number.isFinite(amountYuan) || amountYuan <= 0) return '—';
    if (amountYuan >= 1e8) return (amountYuan / 1e8).toFixed(2) + '亿';
    if (amountYuan >= 1e4) return (amountYuan / 1e4).toFixed(0) + '万';
    return amountYuan.toFixed(0);
  }

  function getDirectionClass(val) {
    if (!Number.isFinite(val) || Math.abs(val) < 1e-6) return 'is-flat';
    return val > 0 ? 'is-up' : 'is-down';
  }

  function getCstNow() {
    const now = new Date();
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
    return new Date(utcMs + 8 * 3600000);
  }

  function getMarketStatus() {
    const cst = getCstNow();
    const day = cst.getDay(); // 0=Sun, 6=Sat
    const hhmm = cst.getHours() * 100 + cst.getMinutes();

    if (day === 0 || day === 6) {
      return { code: 'closed', label: '周末休市', isTrading: false };
    }
    if ((hhmm >= 930 && hhmm < 1130) || (hhmm >= 1300 && hhmm < 1500)) {
      return { code: 'open', label: '交易中', isTrading: true };
    }
    if (hhmm >= 915 && hhmm < 930) {
      return { code: 'auction', label: '集合竞价', isTrading: true };
    }
    if (hhmm >= 1130 && hhmm < 1300) {
      return { code: 'lunch', label: '午间休市', isTrading: false };
    }
    return { code: 'closed', label: '已休市', isTrading: false };
  }

  function formatTimeShort(ts) {
    const d = new Date(ts);
    const p = (v) => String(v).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function isToday(ts) {
    const d = new Date(ts);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
  }

  function getKnownName(code) {
    const q = quotesMap.get(code);
    if (q && q.name) return q.name;
    const found = POPULAR_STOCKS.find((s) => s.code === code);
    return found ? found.name : code.toUpperCase();
  }

  // ---------- 音频与通知 ----------

  function ensureAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playAlertSound(direction = 'up') {
    if (!state.settings.sound) return;
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = direction === 'down'
        ? [660, 523.25, 392]   // 下跌提示：柔和下行三音
        : [523.25, 659.25, 783.99]; // 上涨提示：清脆上行三音

      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.11);
        gain.gain.setValueAtTime(0.0001, now + i * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.11 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.26);
      });
    } catch {
      // ignore audio autoplay block
    }
  }

  function sendDesktopNotification(title, body) {
    if (!state.settings.desktopNotify) return;
    if (!('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    try {
      const n = new Notification(title, {
        body,
        tag: 'ashare-alert-' + Date.now(),
        requireInteraction: false,
      });
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch {
      // ignore notification error on file://
    }
  }

  function getWechatConfig() {
    return {
      ...DEFAULT_STATE.settings.wechat,
      ...(state.settings.wechat || {}),
    };
  }

  async function sendWechatPush(title, content, { isTest = false } = {}) {
    const cfg = getWechatConfig();
    if (!isTest && !cfg.enabled) return { ok: false, skipped: true };

    // 优先通过本地代理发送（无跨域问题）
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      try {
        const res = await fetch('/api/wechat/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, content, config: cfg }),
        });
        if (res.status !== 404 && res.status !== 405) {
          const data = await res.json();
          if (data && data.ok) {
            if (isTest) showToast('微信推送成功', data.message || '请查看手机微信通知。', 'up');
            return data;
          }
          const msg = (data && data.message) || `发送失败 (HTTP ${res.status})`;
          if (isTest) showToast('微信推送失败', msg, 'warn');
          return { ok: false, message: msg };
        }
      } catch {
        // fallback below
      }
    }

    // 静态页面无代理时，PushPlus 可尝试直接 GET/POST（部分浏览器支持 CORS）
    if (cfg.provider === 'pushplus' && cfg.pushplusToken) {
      try {
        const body = {
          token: cfg.pushplusToken.trim(),
          title,
          content,
          template: 'txt',
        };
        if (cfg.pushplusTopic && cfg.pushplusTopic.trim()) body.topic = cfg.pushplusTopic.trim();
        const res = await fetch('https://www.pushplus.plus/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (data && data.code === 200) {
          if (isTest) showToast('微信推送成功', 'PushPlus 已发出，请查看手机微信。', 'up');
          return { ok: true, message: 'PushPlus 推送成功' };
        }
        const msg = (data && data.msg) || 'PushPlus 返回失败';
        if (isTest) showToast('微信推送失败', msg, 'warn');
        return { ok: false, message: msg };
      } catch {
        // fall through to message
      }
    }

    const fallbackMsg = '当前为纯静态页面，浏览器直接调用推送接口可能被跨域拦截。请使用 start.bat 启动本地服务测试，或导出“云端规则”用 GitHub Actions 后台自动推送。';
    if (isTest) showToast('无法直接从浏览器发送', fallbackMsg, 'warn');
    return { ok: false, message: fallbackMsg };
  }

  function startTitleBlink(alertText) {
    if (!state.settings.titleBlink) return;
    stopTitleBlink();
    let flip = false;
    titleBlinkTimer = setInterval(() => {
      document.title = flip ? originalTitle : `【提醒】${alertText}`;
      flip = !flip;
    }, 900);
  }

  function stopTitleBlink() {
    if (titleBlinkTimer) {
      clearInterval(titleBlinkTimer);
      titleBlinkTimer = null;
    }
    document.title = originalTitle;
  }

  function showToast(title, body, variant = 'up') {
    const el = document.createElement('div');
    el.className = `toast toast-${variant}`;
    el.innerHTML = `
      <div class="toast-header">
        <span>${escapeHtml(title)}</span>
        <button class="toast-close" type="button" aria-label="关闭">✕</button>
      </div>
      <div class="toast-body">${escapeHtml(body)}</div>
    `;
    el.querySelector('.toast-close').addEventListener('click', () => el.remove());
    dom.toastContainer.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.remove();
    }, 7500);
  }

  function updateNotifyButton() {
    if (!('Notification' in window)) {
      dom.notifyPermBtn.textContent = '不支持通知';
      dom.notifyPermBtn.disabled = true;
      return;
    }
    const perm = Notification.permission;
    if (perm === 'granted') {
      dom.notifyPermBtn.textContent = state.settings.desktopNotify ? '桌面通知: 开' : '桌面通知: 关';
      dom.notifyPermBtn.classList.toggle('is-active', state.settings.desktopNotify);
    } else if (perm === 'denied') {
      dom.notifyPermBtn.textContent = '通知已屏蔽';
      dom.notifyPermBtn.classList.remove('is-active');
    } else {
      dom.notifyPermBtn.textContent = '开启桌面通知';
      dom.notifyPermBtn.classList.remove('is-active');
    }
  }

  // ---------- 数据获取（多源回退 + 模拟演示） ----------

  function loadScript(url, charset, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      if (charset) script.charset = charset;
      script.async = true;

      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        script.remove();
        reject(new Error('timeout'));
      }, timeoutMs);

      script.onload = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        script.remove();
        resolve();
      };

      script.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        script.remove();
        reject(new Error('script error'));
      };

      document.head.appendChild(script);
    });
  }

  function parseTencentVar(code, rawStr) {
    if (!rawStr || typeof rawStr !== 'string') return null;
    const p = rawStr.split('~');
    if (p.length < 38) return null;
    const name = p[1];
    const rawCode = p[2] || codeToRaw(code);
    let price = parseFloat(p[3]);
    const prevClose = parseFloat(p[4]);
    const open = parseFloat(p[5]);
    const volume = parseFloat(p[6]) || 0;
    const high = parseFloat(p[33]);
    const low = parseFloat(p[34]);
    const amountWan = parseFloat(p[37]);
    let change = parseFloat(p[31]);
    let changePct = parseFloat(p[32]);

    if (!Number.isFinite(price) || price <= 0) {
      price = Number.isFinite(prevClose) ? prevClose : 0;
    }
    if (!Number.isFinite(change) && Number.isFinite(prevClose) && prevClose > 0) {
      change = price - prevClose;
    }
    if (!Number.isFinite(changePct) && Number.isFinite(prevClose) && prevClose > 0) {
      changePct = ((price - prevClose) / prevClose) * 100;
    }

    return {
      code,
      rawCode,
      market: codeToMarket(code),
      name,
      price,
      prevClose: Number.isFinite(prevClose) ? prevClose : price,
      open: Number.isFinite(open) && open > 0 ? open : price,
      high: Number.isFinite(high) && high > 0 ? high : price,
      low: Number.isFinite(low) && low > 0 ? low : price,
      change: Number.isFinite(change) ? change : 0,
      changePct: Number.isFinite(changePct) ? changePct : 0,
      volume,
      amount: Number.isFinite(amountWan) ? amountWan * 10000 : 0,
      time: p[30] || '',
      isIndex: INDEX_CODES.includes(code),
    };
  }

  async function fetchFromLocalProxy(codes) {
    if (location.protocol === 'file:' || serverProxyAvailable === false) {
      throw new Error('no proxy');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(`/api/quotes?codes=${encodeURIComponent(codes.join(','))}`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('proxy status ' + res.status);
      const data = await res.json();
      if (!data || !Array.isArray(data.quotes) || data.quotes.length === 0) {
        throw new Error('proxy empty');
      }
      serverProxyAvailable = true;
      return { source: data.source || '本地代理', quotes: data.quotes };
    } catch (err) {
      if (serverProxyAvailable === null) serverProxyAvailable = false;
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchFromTencentScript(codes) {
    const url = `https://qt.gtimg.cn/q=${codes.join(',')}&t=${Date.now()}`;
    await loadScript(url, 'gbk', 5000);
    const quotes = [];
    for (const code of codes) {
      const key = 'v_' + code;
      const raw = window[key];
      if (typeof raw === 'string') {
        const parsed = parseTencentVar(code, raw);
        if (parsed) quotes.push(parsed);
      }
    }
    if (quotes.length === 0) throw new Error('tencent empty');
    return { source: '腾讯财经', quotes };
  }

  async function fetchFromEastmoneyJsonp(codes) {
    return new Promise((resolve, reject) => {
      const cbName = '__em_cb_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      const secids = codes.map(codeToSecid).join(',');
      const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?cb=${cbName}&fltt=2&invt=2&fields=f12,f13,f14,f2,f3,f4,f5,f6,f15,f16,f17,f18&secids=${encodeURIComponent(secids)}&_=${Date.now()}`;

      let done = false;
      const cleanup = () => {
        try { delete window[cbName]; } catch { window[cbName] = undefined; }
      };

      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error('eastmoney timeout'));
      }, 5000);

      window[cbName] = (payload) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanup();
        const diff = payload && payload.data && Array.isArray(payload.data.diff) ? payload.data.diff : [];
        const quotes = [];
        for (const item of diff) {
          const rawCode = String(item.f12 || '').padStart(6, '0');
          // 还原原始代码（保留 bj/sz/sh）
          const matched = codes.find((c) => codeToRaw(c) === rawCode && (
            (item.f13 === 1 && c.startsWith('sh')) ||
            (item.f13 === 0 && !c.startsWith('sh'))
          )) || (item.f13 === 1 ? 'sh' + rawCode : 'sz' + rawCode);

          const toNum = (v) => (v === '-' || v == null || v === '' ? NaN : Number(v));
          let price = toNum(item.f2);
          const prevClose = toNum(item.f18);
          if (!Number.isFinite(price) || price <= 0) price = Number.isFinite(prevClose) ? prevClose : 0;
          const open = toNum(item.f17);
          const high = toNum(item.f15);
          const low = toNum(item.f16);
          const change = toNum(item.f4);
          const changePct = toNum(item.f3);

          quotes.push({
            code: matched,
            rawCode,
            market: codeToMarket(matched),
            name: String(item.f14 || rawCode),
            price,
            prevClose: Number.isFinite(prevClose) ? prevClose : price,
            open: Number.isFinite(open) ? open : price,
            high: Number.isFinite(high) ? high : price,
            low: Number.isFinite(low) ? low : price,
            change: Number.isFinite(change) ? change : 0,
            changePct: Number.isFinite(changePct) ? changePct : 0,
            volume: Number.isFinite(toNum(item.f5)) ? toNum(item.f5) : 0,
            amount: Number.isFinite(toNum(item.f6)) ? toNum(item.f6) : 0,
            time: new Date().toISOString(),
            isIndex: INDEX_CODES.includes(matched),
          });
        }
        if (quotes.length === 0) reject(new Error('eastmoney empty'));
        else resolve({ source: '东方财富', quotes });
      };

      loadScript(url, 'utf-8', 5000).catch((err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanup();
        reject(err);
      });
    });
  }

  function generateDemoQuotes(codes) {
    const quotes = [];
    for (const code of codes) {
      const existing = quotesMap.get(code);
      const seed = POPULAR_STOCKS.find((s) => s.code === code);
      const base = existing ? existing.prevClose : (seed ? seed.basePrice : 25 + Math.random() * 60);
      const cur = existing ? existing.price : base * (1 + (Math.random() - 0.5) * 0.025);
      const name = existing ? existing.name : (seed ? seed.name : `模拟股 ${codeToRaw(code)}`);
      const isIndex = INDEX_CODES.includes(code);

      // 模拟单步波动（科创/创业板幅度略大，指数较稳）
      const rawCode = codeToRaw(code);
      const is20pct = /^(300|301|688|689)/.test(rawCode);
      const stepVol = isIndex ? 0.0028 : (is20pct ? 0.011 : 0.0075);
      const limitPct = is20pct ? 19.5 : 9.8;
      let next = cur * (1 + (Math.random() - 0.49) * stepVol * 2);
      const minP = base * (1 - limitPct / 100);
      const maxP = base * (1 + limitPct / 100);
      next = Math.max(minP, Math.min(maxP, next));
      next = Number(next.toFixed(2));

      const high = Math.max(existing ? existing.high : next, next);
      const low = Math.min(existing ? existing.low : next, next);
      const open = existing ? existing.open : Number((base * (1 + (Math.random() - 0.5) * 0.01)).toFixed(2));
      const change = Number((next - base).toFixed(2));
      const changePct = base > 0 ? Number((((next - base) / base) * 100).toFixed(2)) : 0;
      const amount = (existing ? existing.amount : (isIndex ? 320e9 : 8.5e8 + Math.random() * 2.5e9)) + (isIndex ? 8e8 : 6e6 + Math.random() * 1.5e7);

      quotes.push({
        code,
        rawCode,
        market: codeToMarket(code),
        name,
        price: next,
        prevClose: Number(base.toFixed(2)),
        open,
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        change,
        changePct,
        volume: Math.floor(amount / Math.max(next, 1) / 100),
        amount,
        time: formatTimeShort(Date.now()),
        isIndex,
      });
    }
    return { source: '模拟演示', quotes };
  }

  async function fetchQuotes(force = false) {
    if (isFetching) return;
    const status = getMarketStatus();
    if (!force && !demoMode && state.settings.tradingOnly && !status.isTrading) {
      updateHeaderStatus();
      return;
    }

    const codes = Array.from(new Set([...INDEX_CODES, ...state.watchlist]));
    if (codes.length === 0) return;

    isFetching = true;
    try {
      let result = null;
      if (demoMode) {
        result = generateDemoQuotes(codes);
      } else {
        const providers = [
          () => fetchFromLocalProxy(codes),
          () => fetchFromTencentScript(codes),
          () => fetchFromEastmoneyJsonp(codes),
        ];
        let lastErr = null;
        for (const run of providers) {
          try {
            result = await run();
            break;
          } catch (err) {
            lastErr = err;
          }
        }
        if (!result) throw lastErr || new Error('all providers failed');
      }

      lastSource = result.source;
      hideBannerIfLive();

      for (const q of result.quotes) {
        const old = quotesMap.get(q.code);
        if (old) prevPriceMap.set(q.code, old.price);
        quotesMap.set(q.code, q);

        let arr = historyMap.get(q.code);
        if (!arr) {
          arr = [];
          historyMap.set(q.code, arr);
        }
        arr.push(q.price);
        if (arr.length > MAX_HISTORY_POINTS) arr.shift();
      }

      dom.lastUpdateText.textContent = `更新: ${formatTimeShort(Date.now())}`;
      evaluateRules();
      renderAll();
    } catch {
      lastSource = '连接失败';
      if (!bannerDismissed) {
        showBanner(
          '暂时无法连接实时行情接口（可能是离线或网络拦截）。你可以点击右侧“开启模拟演示”体验实时跳动与涨跌自动提醒。',
          true
        );
      }
      renderHeaderAndKpis();
    } finally {
      isFetching = false;
    }
  }

  function showBanner(text, showDemoBtn = false) {
    dom.statusBannerText.textContent = text;
    dom.bannerDemoBtn.classList.toggle('hidden', !showDemoBtn || demoMode);
    dom.statusBanner.classList.remove('hidden');
  }

  function hideBannerIfLive() {
    if (!demoMode) {
      dom.statusBanner.classList.add('hidden');
    }
  }

  // ---------- 提醒规则引擎 ----------

  function isRuleMatch(rule, quote) {
    if (!quote || !Number.isFinite(quote.price) || !Number.isFinite(rule.target)) return false;
    switch (rule.type) {
      case 'price_gte': return quote.price >= rule.target;
      case 'price_lte': return quote.price <= rule.target;
      case 'pct_gte': return quote.changePct >= rule.target;
      case 'pct_lte': return quote.changePct <= rule.target;
      default: return false;
    }
  }

  function describeRuleCondition(rule) {
    switch (rule.type) {
      case 'price_gte': return `价格 ≥ ${formatNum(rule.target)}`;
      case 'price_lte': return `价格 ≤ ${formatNum(rule.target)}`;
      case 'pct_gte': return `涨幅 ≥ ${formatSigned(rule.target, 2, '%')}`;
      case 'pct_lte': return `涨跌幅 ≤ ${formatNum(rule.target, 2)}%`;
      default: return '';
    }
  }

  function isUpRule(rule) {
    return rule.type === 'price_gte' || rule.type === 'pct_gte';
  }

  function computeRuleProgress(rule, quote) {
    if (!quote) return { pct: 0, distText: '—' };
    if (rule.type === 'price_gte') {
      const dist = rule.target - quote.price;
      if (dist <= 0) return { pct: 100, distText: '已达标' };
      const distPct = quote.price > 0 ? (dist / quote.price) * 100 : 0;
      return { pct: Math.max(4, Math.min(96, 100 - distPct * 12)), distText: `差 +${distPct.toFixed(2)}%` };
    }
    if (rule.type === 'price_lte') {
      const dist = quote.price - rule.target;
      if (dist <= 0) return { pct: 100, distText: '已达标' };
      const distPct = quote.price > 0 ? (dist / quote.price) * 100 : 0;
      return { pct: Math.max(4, Math.min(96, 100 - distPct * 12)), distText: `差 -${distPct.toFixed(2)}%` };
    }
    if (rule.type === 'pct_gte') {
      const dist = rule.target - quote.changePct;
      if (dist <= 0) return { pct: 100, distText: '已达标' };
      const span = Math.max(Math.abs(rule.target), 1);
      return { pct: Math.max(4, Math.min(96, ((span - dist) / span) * 100)), distText: `差 +${dist.toFixed(2)}%` };
    }
    if (rule.type === 'pct_lte') {
      const dist = quote.changePct - rule.target;
      if (dist <= 0) return { pct: 100, distText: '已达标' };
      const span = Math.max(Math.abs(rule.target), 1);
      return { pct: Math.max(4, Math.min(96, ((span - dist) / span) * 100)), distText: `差 -${dist.toFixed(2)}%` };
    }
    return { pct: 0, distText: '—' };
  }

  function evaluateRules() {
    const now = Date.now();
    let changed = false;

    for (const rule of state.rules) {
      if (!rule.enabled) continue;
      const quote = quotesMap.get(rule.code);
      if (!quote) continue;
      if (!isRuleMatch(rule, quote)) continue;

      if (rule.repeat === 'repeat') {
        const cooldownMs = Math.max(1, Number(rule.cooldownMin) || 5) * 60000;
        if (rule.lastTriggeredAt && now - rule.lastTriggeredAt < cooldownMs) continue;
      }

      // 触发！
      triggerAlert(rule, quote, now);
      rule.triggered = true;
      rule.lastTriggeredAt = now;
      if (rule.repeat === 'once') {
        rule.enabled = false;
      }
      changed = true;
    }

    if (changed) saveState();
  }

  function triggerAlert(rule, quote, now = Date.now()) {
    const up = isUpRule(rule);
    const arrow = up ? '↑' : '↓';
    const title = `${arrow} ${quote.name} (${quote.rawCode}) 触发提醒`;
    const cond = describeRuleCondition(rule);
    const body = `当前 ${formatNum(quote.price)}（${formatSigned(quote.changePct, 2, '%')}），已满足「${cond}」${rule.note ? ' · ' + rule.note : ''}`;

    state.logs.unshift({
      id: uid(),
      time: now,
      code: quote.code,
      name: quote.name,
      direction: up ? 'up' : 'down',
      cond,
      price: quote.price,
      changePct: quote.changePct,
      note: rule.note || '',
    });
    if (state.logs.length > MAX_ALERT_LOGS) {
      state.logs.length = MAX_ALERT_LOGS;
    }

    triggeredRowSet.add(quote.code);
    setTimeout(() => triggeredRowSet.delete(quote.code), 3800);

    showToast(title, body, up ? 'up' : 'down');
    playAlertSound(up ? 'up' : 'down');
    sendDesktopNotification(title, body);
    sendWechatPush(title, `${body}\n时间：${new Date(now).toLocaleString('zh-CN', { hour12: false })}\n提示：数据仅供参考，不构成投资建议。`);
    if (document.hidden) {
      startTitleBlink(`${quote.name} ${arrow} ${formatNum(quote.price)}`);
    }
  }

  // ---------- 股票搜索 ----------

  async function searchStocks(query) {
    const q = query.trim();
    if (!q) {
      dom.searchDropdown.classList.add('hidden');
      return;
    }

    // 先匹配内置列表
    const lower = q.toLowerCase();
    const localMatches = POPULAR_STOCKS.filter((s) =>
      !s.isIndex && (s.rawCode.includes(lower) || s.code.includes(lower) || s.name.toLowerCase().includes(lower))
    ).slice(0, 8);

    // 尝试东方财富搜索建议 JSONP
    let remoteMatches = [];
    if (!demoMode) {
      try {
        remoteMatches = await fetchEastmoneySuggest(q);
      } catch {
        // ignore and fallback to local list
      }
    }

    const merged = [];
    const seen = new Set();
    for (const item of [...remoteMatches, ...localMatches]) {
      if (seen.has(item.code)) continue;
      seen.add(item.code);
      merged.push(item);
      if (merged.length >= 10) break;
    }

    // 若用户输入了合法6位代码但未命中，仍允许直接添加
    const normalized = normalizeCode(q);
    if (normalized && !seen.has(normalized)) {
      merged.unshift({ code: normalized, rawCode: codeToRaw(normalized), name: `直接添加 ${normalized.toUpperCase()}` });
    }

    if (merged.length === 0) {
      dom.searchDropdown.innerHTML = `<div class="search-item"><span class="code">未找到匹配股票，请输入 6 位 A 股代码</span></div>`;
      dom.searchDropdown.classList.remove('hidden');
      return;
    }

    dom.searchDropdown.innerHTML = merged.map((item) => `
      <div class="search-item" data-code="${escapeHtml(item.code)}" data-name="${escapeHtml(item.name)}">
        <span>${escapeHtml(item.name)}</span>
        <span class="code">${escapeHtml(item.code.toUpperCase())}</span>
      </div>
    `).join('');
    dom.searchDropdown.classList.remove('hidden');
  }

  function fetchEastmoneySuggest(query) {
    return new Promise((resolve, reject) => {
      const cbName = '__em_sg_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      const url = `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(query)}&type=14&token=D43BF722C8E33BDC906FB84D85E326F3&count=8&cb=${cbName}`;

      let done = false;
      const cleanup = () => {
        try { delete window[cbName]; } catch { window[cbName] = undefined; }
      };

      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error('suggest timeout'));
      }, 3000);

      window[cbName] = (data) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanup();
        const items = data && data.QuotationCodeTable && Array.isArray(data.QuotationCodeTable.Data)
          ? data.QuotationCodeTable.Data
          : [];
        const results = [];
        for (const it of items) {
          // Classify: AStock / Index / ETF
          const codeNum = String(it.Code || '');
          if (!/^\d{6}$/.test(codeNum)) continue;
          const mktStr = String(it.MktNum || '');
          let prefix = null;
          if (mktStr === '1') prefix = 'sh';
          else if (mktStr === '0') {
            if (/^(43|83|87|92)/.test(codeNum)) prefix = 'bj';
            else prefix = 'sz';
          }
          if (!prefix) continue;
          results.push({
            code: prefix + codeNum,
            rawCode: codeNum,
            name: String(it.Name || codeNum),
          });
        }
        resolve(results);
      };

      loadScript(url, 'utf-8', 3000).catch((err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanup();
        reject(err);
      });
    });
  }

  function addStockToWatchlist(code) {
    const normalized = normalizeCode(code);
    if (!normalized) {
      showToast('代码格式不正确', '请输入 6 位 A 股代码（如 600519、000001、300750）或选择搜索结果。', 'warn');
      return;
    }
    if (state.watchlist.includes(normalized)) {
      showToast('已在监控列表中', `${getKnownName(normalized)} (${normalized.toUpperCase()}) 已经存在于自选股。`, 'warn');
      return;
    }
    state.watchlist.unshift(normalized);
    saveState();
    dom.stockSearchInput.value = '';
    dom.searchDropdown.classList.add('hidden');
    renderAll();
    fetchQuotes(true);
    showToast('已添加监控', `${getKnownName(normalized)} (${normalized.toUpperCase()}) 已加入实时监控。`, 'up');
  }

  function removeStock(code) {
    state.watchlist = state.watchlist.filter((c) => c !== code);
    state.rules = state.rules.filter((r) => r.code !== code);
    saveState();
    renderAll();
  }

  // ---------- 渲染 ----------

  function renderSparkline(points, isUp) {
    if (!Array.isArray(points) || points.length < 2) {
      return `<svg width="76" height="24" viewBox="0 0 76 24" aria-hidden="true"><line x1="0" y1="12" x2="76" y2="12" stroke="var(--border)" stroke-width="1.2" stroke-dasharray="3 2"/></svg>`;
    }
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = max - min || 1;
    const coords = points.map((v, i) => {
      const x = (i / (points.length - 1)) * 74 + 1;
      const y = 21 - ((v - min) / span) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const stroke = isUp ? 'var(--up)' : 'var(--down)';
    return `<svg width="76" height="24" viewBox="0 0 76 24" aria-hidden="true">
      <polyline fill="none" stroke="${stroke}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" points="${coords}"/>
    </svg>`;
  }

  function updateHeaderStatus() {
    const status = getMarketStatus();
    if (demoMode) {
      dom.marketBadge.className = 'badge badge-demo';
      dom.marketStatusText.textContent = '模拟演示中';
    } else if (status.isTrading) {
      dom.marketBadge.className = 'badge badge-live';
      dom.marketStatusText.textContent = status.label;
    } else {
      dom.marketBadge.className = 'badge badge-muted';
      dom.marketStatusText.textContent = status.label;
    }
    dom.sourceBadge.textContent = `数据源: ${lastSource}`;
    dom.demoBtnLabel.textContent = demoMode ? '退出模拟演示' : '开启模拟演示';
    dom.demoToggleBtn.classList.toggle('is-active', demoMode);
  }

  function renderHeaderAndKpis() {
    updateHeaderStatus();
    const activeRuleCount = state.rules.filter((r) => r.enabled).length;
    const todayLogCount = state.logs.filter((l) => isToday(l.time)).length;
    dom.kpiWatchCount.textContent = String(state.watchlist.length);
    dom.kpiRuleCount.textContent = String(activeRuleCount);
    dom.kpiTriggeredCount.textContent = String(todayLogCount);
    if (dom.tabRuleBadge) {
      dom.tabRuleBadge.textContent = String(activeRuleCount);
      dom.tabRuleBadge.classList.toggle('hidden', activeRuleCount === 0);
    }
    if (dom.tabLogBadge) {
      dom.tabLogBadge.textContent = String(todayLogCount);
      dom.tabLogBadge.classList.toggle('hidden', todayLogCount === 0);
    }
  }

  function renderIndices() {
    const fallbackNames = {
      sh000001: '上证指数',
      sz399001: '深证成指',
      sz399006: '创业板指',
    };
    dom.indexCards.innerHTML = INDEX_CODES.map((code) => {
      const q = quotesMap.get(code);
      const cls = q ? getDirectionClass(q.change) : 'is-flat';
      return `
        <div class="index-card">
          <div class="idx-name">
            <span>${escapeHtml(q ? q.name : fallbackNames[code])}</span>
            <span class="meta-text">${escapeHtml(code.toUpperCase())}</span>
          </div>
          <div class="idx-price ${cls}">${q ? formatNum(q.price) : '—'}</div>
          <div class="idx-diff ${cls}">
            ${q ? `${formatSigned(q.change)} &nbsp; ${formatSigned(q.changePct, 2, '%')}` : '等待行情...'}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderWatchlist() {
    if (state.watchlist.length === 0) {
      dom.watchlistBody.innerHTML = '';
      dom.emptyWatchlist.classList.remove('hidden');
      return;
    }
    dom.emptyWatchlist.classList.add('hidden');

    dom.watchlistBody.innerHTML = state.watchlist.map((code) => {
      const q = quotesMap.get(code);
      const prevP = prevPriceMap.get(code);
      const dirCls = q ? getDirectionClass(q.change) : 'is-flat';
      let rowCls = '';
      if (triggeredRowSet.has(code)) {
        rowCls = 'row-triggered';
      } else if (q && Number.isFinite(prevP) && Math.abs(q.price - prevP) > 1e-6) {
        rowCls = q.price > prevP ? 'flash-up' : 'flash-down';
      }

      const name = q ? q.name : getKnownName(code);
      const mkt = codeToMarket(code);
      const raw = codeToRaw(code);

      // 日内高低区间条
      let rangeHtml = '—';
      if (q && q.high >= q.low) {
        const span = q.high - q.low;
        const pos = span > 0 ? Math.max(0, Math.min(100, ((q.price - q.low) / span) * 100)) : 50;
        const dotColor = q.change > 0 ? 'var(--up)' : (q.change < 0 ? 'var(--down)' : 'var(--flat)');
        rangeHtml = `
          <div class="range-bar-wrap">
            <div class="range-bar">
              <div class="range-dot" style="left:${pos.toFixed(1)}%;background:${dotColor};"></div>
            </div>
            <div class="range-labels">
              <span>${formatNum(q.low)}</span>
              <span>${formatNum(q.high)}</span>
            </div>
          </div>
        `;
      }

      // 该股票关联的提醒规则
      const stockRules = state.rules.filter((r) => r.code === code);
      let rulesHtml = '<span class="no-rule-text">未设提醒</span>';
      if (stockRules.length > 0) {
        rulesHtml = `<div class="rule-cell">` + stockRules.slice(0, 2).map((r) => {
          const prog = computeRuleProgress(r, q);
          const miniCls = r.triggered ? 'triggered' : (!r.enabled ? 'paused' : '');
          return `
            <div class="rule-mini ${miniCls}" title="${escapeHtml(describeRuleCondition(r))}">
              <span class="target">${escapeHtml(describeRuleCondition(r))}</span>
              <span class="dist">${r.triggered && !r.enabled ? '已触发' : escapeHtml(prog.distText)}</span>
            </div>
          `;
        }).join('') + (stockRules.length > 2 ? `<span class="hint-text">还有 ${stockRules.length - 2} 条</span>` : '') + `</div>`;
      }

      return `
        <tr class="${rowCls}" data-code="${escapeHtml(code)}">
          <td data-col="name">
            <div class="stock-cell">
              <span class="stock-name">${escapeHtml(name)}</span>
              <span class="stock-code"><span class="mkt-tag">${escapeHtml(mkt)}</span>${escapeHtml(raw)}</span>
            </div>
          </td>
          <td data-col="price" class="num price-main ${dirCls}">${q ? formatNum(q.price) : '—'}</td>
          <td data-col="change" class="num ${dirCls}">${q ? formatSigned(q.change) : '—'}</td>
          <td data-col="pct" class="num"><span class="pct-pill ${dirCls}">${q ? formatSigned(q.changePct, 2, '%') : '—'}</span></td>
          <td data-col="prev-open" class="num hide-sm">
            ${q ? `<div>${formatNum(q.prevClose)}</div><div class="sub-pair">${formatNum(q.open)}</div>` : '—'}
          </td>
          <td data-col="range" class="num hide-md">${rangeHtml}</td>
          <td data-col="amount" class="num hide-md">${q ? formatAmount(q.amount) : '—'}</td>
          <td data-col="spark" class="center hide-sm">${renderSparkline(historyMap.get(code), q ? q.change >= 0 : true)}</td>
          <td data-col="rules">${rulesHtml}</td>
          <td data-col="actions" class="right">
            <div class="row-actions">
              <button class="btn btn-xs btn-secondary" type="button" data-action="add-rule" data-code="${escapeHtml(code)}">设提醒</button>
              <button class="btn btn-xs btn-danger-ghost" type="button" data-action="remove-stock" data-code="${escapeHtml(code)}" title="移除自选">删除</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderRules() {
    if (state.rules.length === 0) {
      dom.rulesList.innerHTML = '';
      dom.emptyRules.classList.remove('hidden');
      return;
    }
    dom.emptyRules.classList.add('hidden');

    dom.rulesList.innerHTML = state.rules.map((r) => {
      const q = quotesMap.get(r.code);
      const name = getKnownName(r.code);
      const prog = computeRuleProgress(r, q);
      const up = isUpRule(r);
      const barColor = r.triggered ? 'var(--warn)' : (up ? 'var(--up)' : 'var(--down)');
      const statusText = r.triggered && !r.enabled
        ? '已触发停用'
        : (!r.enabled ? '已暂停' : (r.repeat === 'repeat' ? `重复 · ${r.cooldownMin}m` : '单次'));

      return `
        <div class="rule-card ${r.triggered ? 'is-triggered' : ''} ${!r.enabled ? 'is-disabled' : ''}">
          <div class="rule-card-top">
            <span class="rule-card-title">${escapeHtml(name)} <span class="meta-text">${escapeHtml(codeToRaw(r.code))}</span></span>
            <div class="row-actions">
              <button class="btn btn-xs btn-ghost" type="button" data-action="toggle-rule" data-id="${escapeHtml(r.id)}" title="${r.enabled ? '暂停规则' : '重新启用'}">${r.enabled ? '暂停' : '启用'}</button>
              <button class="btn btn-xs btn-ghost" type="button" data-action="edit-rule" data-id="${escapeHtml(r.id)}">改</button>
              <button class="btn btn-xs btn-danger-ghost" type="button" data-action="delete-rule" data-id="${escapeHtml(r.id)}">删</button>
            </div>
          </div>
          <div class="rule-card-cond">
            ${escapeHtml(describeRuleCondition(r))}
            ${q ? ` · 现价 ${formatNum(q.price)}` : ''}
          </div>
          ${r.note ? `<div class="rule-card-note">${escapeHtml(r.note)}</div>` : ''}
          <div class="rule-card-bottom">
            <div class="progress-track">
              <div class="progress-fill" style="width:${prog.pct.toFixed(0)}%;background:${barColor};"></div>
            </div>
            <span class="meta-text">${escapeHtml(r.triggered && !r.enabled ? statusText : `${prog.distText} · ${statusText}`)}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderLogs() {
    if (state.logs.length === 0) {
      dom.alertLogs.innerHTML = '';
      dom.emptyLogs.classList.remove('hidden');
      return;
    }
    dom.emptyLogs.classList.add('hidden');

    dom.alertLogs.innerHTML = state.logs.map((l) => `
      <div class="log-item log-${escapeHtml(l.direction)}">
        <div class="log-top">
          <strong>${l.direction === 'up' ? '↑' : '↓'} ${escapeHtml(l.name)} (${escapeHtml(codeToRaw(l.code))})</strong>
          <span class="log-time">${escapeHtml(formatTimeShort(l.time))}</span>
        </div>
        <div class="log-desc">
          满足 ${escapeHtml(l.cond)} · 触发价 ${formatNum(l.price)}（${formatSigned(l.changePct, 2, '%')}）
          ${l.note ? `<br/>备注：${escapeHtml(l.note)}` : ''}
        </div>
      </div>
    `).join('');
  }

  function renderAll() {
    renderHeaderAndKpis();
    renderIndices();
    renderWatchlist();
    renderRules();
    renderLogs();
  }

  // ---------- 规则弹窗 ----------

  function openRuleModal({ rule = null, code = null } = {}) {
    const selectableCodes = Array.from(new Set([...state.watchlist, ...INDEX_CODES]));
    if (selectableCodes.length === 0) {
      showToast('提示', '请先添加至少一只监控股票。', 'warn');
      return;
    }

    dom.ruleStockSelect.innerHTML = selectableCodes.map((c) => `
      <option value="${escapeHtml(c)}">${escapeHtml(getKnownName(c))} (${escapeHtml(c.toUpperCase())})</option>
    `).join('');

    if (rule) {
      dom.ruleModalTitle.textContent = '编辑涨跌提醒';
      dom.ruleIdInput.value = rule.id;
      dom.ruleStockSelect.value = rule.code;
      dom.ruleTypeSelect.value = rule.type;
      dom.ruleTargetInput.value = rule.target;
      dom.ruleRepeatSelect.value = rule.repeat || 'once';
      dom.ruleCooldownInput.value = rule.cooldownMin || 5;
      dom.ruleNoteInput.value = rule.note || '';
    } else {
      dom.ruleModalTitle.textContent = '设置涨跌提醒';
      dom.ruleIdInput.value = '';
      dom.ruleStockSelect.value = code && selectableCodes.includes(code) ? code : selectableCodes[0];
      dom.ruleTypeSelect.value = 'price_gte';
      dom.ruleRepeatSelect.value = 'once';
      dom.ruleCooldownInput.value = 5;
      dom.ruleNoteInput.value = '';
      const q = quotesMap.get(dom.ruleStockSelect.value);
      dom.ruleTargetInput.value = q ? (q.price * 1.03).toFixed(2) : '';
    }

    updateRuleModalHints();
    dom.ruleModal.classList.remove('hidden');
  }

  function closeRuleModal() {
    dom.ruleModal.classList.add('hidden');
  }

  function updateRuleModalHints() {
    const code = dom.ruleStockSelect.value;
    const type = dom.ruleTypeSelect.value;
    const q = quotesMap.get(code);
    dom.ruleCurrentPriceHint.textContent = q
      ? `当前价: ${formatNum(q.price)} | 昨收: ${formatNum(q.prevClose)} | 涨跌幅: ${formatSigned(q.changePct, 2, '%')}`
      : '当前价: 暂无实时数据';

    const isPct = type === 'pct_gte' || type === 'pct_lte';
    dom.ruleTargetLabel.textContent = isPct
      ? (type === 'pct_gte' ? '目标涨幅 (%)，例如 3 表示涨到 +3%' : '目标跌幅 (%)，例如 -3 表示跌到 -3%')
      : '目标价格 (元)';
    dom.ruleTargetInput.placeholder = isPct
      ? (type === 'pct_gte' ? '例如 3.0' : '例如 -3.0')
      : (q ? `例如 ${(q.price * (type === 'price_gte' ? 1.03 : 0.97)).toFixed(2)}` : '输入价格');

    dom.cooldownGroup.classList.toggle('hidden', dom.ruleRepeatSelect.value !== 'repeat');

    const val = parseFloat(dom.ruleTargetInput.value);
    if (!Number.isFinite(val) || !q) {
      dom.ruleDiffPreview.textContent = '';
      return;
    }
    if (isPct) {
      const estPrice = q.prevClose * (1 + val / 100);
      dom.ruleDiffPreview.textContent = `按昨收计算对应约 ${formatNum(estPrice)} 元`;
    } else if (q.price > 0) {
      const diffPct = ((val - q.price) / q.price) * 100;
      dom.ruleDiffPreview.textContent = `较现价 ${formatSigned(diffPct, 2, '%')}`;
    } else {
      dom.ruleDiffPreview.textContent = '';
    }
  }

  function handleRuleSubmit(e) {
    e.preventDefault();
    const id = dom.ruleIdInput.value;
    const code = dom.ruleStockSelect.value;
    const type = dom.ruleTypeSelect.value;
    let target = parseFloat(dom.ruleTargetInput.value);
    const repeat = dom.ruleRepeatSelect.value;
    const cooldownMin = Math.max(1, parseInt(dom.ruleCooldownInput.value, 10) || 5);
    const note = dom.ruleNoteInput.value.trim();

    if (!Number.isFinite(target)) {
      showToast('请输入有效数值', '目标值必须是数字。', 'warn');
      return;
    }
    // 容错：用户选了跌幅但输入正数 3，自动转为 -3
    if (type === 'pct_lte' && target > 0) {
      target = -target;
    }
    if (type === 'pct_gte' && target < 0) {
      target = Math.abs(target);
    }

    if (id) {
      const existing = state.rules.find((r) => r.id === id);
      if (existing) {
        existing.code = code;
        existing.type = type;
        existing.target = target;
        existing.repeat = repeat;
        existing.cooldownMin = cooldownMin;
        existing.note = note;
        existing.enabled = true;
        existing.triggered = false;
        existing.lastTriggeredAt = 0;
      }
      showToast('规则已更新', `${getKnownName(code)} · ${describeRuleCondition({ type, target })}`, 'up');
    } else {
      state.rules.unshift({
        id: uid(),
        code,
        type,
        target,
        repeat,
        cooldownMin,
        enabled: true,
        triggered: false,
        lastTriggeredAt: 0,
        note,
      });
      showToast('提醒已创建', `${getKnownName(code)} · ${describeRuleCondition({ type, target })}`, 'up');
    }

    saveState();
    closeRuleModal();
    evaluateRules();
    renderAll();
  }

  // ---------- 轮询与主题 ----------

  function restartPolling() {
    if (pollTimer) clearInterval(pollTimer);
    const ms = Math.max(2000, Number(state.settings.intervalMs) || 5000);
    pollTimer = setInterval(() => fetchQuotes(false), ms);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    dom.themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
    if (dom.themeColorMeta) {
      dom.themeColorMeta.setAttribute('content', theme === 'dark' ? '#0b1018' : '#f3f5f9');
    }
  }

  function setMobileTab(tab) {
    const valid = ['watch', 'rules', 'logs', 'settings'];
    const target = valid.includes(tab) ? tab : 'watch';
    valid.forEach((t) => document.body.classList.remove(`mobile-tab-${t}`));
    document.body.classList.add(`mobile-tab-${target}`);
    document.querySelectorAll('.mobile-tabbar .tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === target);
    });
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  async function openMobileModal() {
    dom.mobileModal.classList.remove('hidden');
    dom.lanUrlsList.innerHTML = `<div class="lan-url-item">正在检测可访问地址...</div>`;

    let urls = [];
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      try {
        const res = await fetch('/api/network-info', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.urls)) urls = data.urls;
        }
      } catch {
        // ignore if deployed as pure static site
      }
      if (urls.length === 0 && !['localhost', '127.0.0.1'].includes(location.hostname)) {
        urls = [location.origin + location.pathname];
      }
    }

    if (urls.length === 0) {
      dom.lanUrlsList.innerHTML = `<div class="lan-url-item"><span>未检测到局域网代理地址，请通过 <code>start.bat</code> 启动本地服务后查看，或将 <code>public/</code> 部署到静态托管平台。</span></div>`;
      return;
    }

    dom.lanUrlsList.innerHTML = urls.map((u) => `
      <div class="lan-url-item">
        <span>${escapeHtml(u)}</span>
        <button class="btn btn-xs btn-secondary" type="button" data-copy-url="${escapeHtml(u)}">复制</button>
      </div>
    `).join('');
  }

  function closeMobileModal() {
    dom.mobileModal.classList.add('hidden');
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  function syncSettingsUI() {
    dom.intervalSelect.value = String(state.settings.intervalMs);
    dom.optSound.checked = Boolean(state.settings.sound);
    dom.optDesktopNotify.checked = Boolean(state.settings.desktopNotify);
    dom.optTitleBlink.checked = Boolean(state.settings.titleBlink);
    dom.optTradingOnly.checked = Boolean(state.settings.tradingOnly);
    dom.soundIcon.textContent = state.settings.sound ? '🔔' : '🔕';
    applyTheme(state.settings.theme || 'dark');
    updateNotifyButton();

    const wc = getWechatConfig();
    dom.optWechatEnabled.checked = Boolean(wc.enabled);
    dom.wechatProviderSelect.value = wc.provider || 'pushplus';
    dom.wxPushplusToken.value = wc.pushplusToken || '';
    dom.wxPushplusTopic.value = wc.pushplusTopic || '';
    dom.wxServerchanKey.value = wc.serverchanKey || '';
    dom.wxWecomWebhook.value = wc.wecomWebhook || '';
    dom.wxWxpAppToken.value = wc.wxpusherAppToken || '';
    dom.wxWxpUids.value = wc.wxpusherUids || '';
    dom.wechatStatusBadge.textContent = wc.enabled ? '已启用' : '未启用';
    dom.wechatStatusBadge.className = wc.enabled ? 'badge badge-live' : 'badge badge-outline';
    document.querySelectorAll('.wechat-provider-group').forEach((grp) => {
      grp.classList.toggle('hidden', grp.dataset.provider !== (wc.provider || 'pushplus'));
    });
  }

  function saveWechatFromUI() {
    state.settings.wechat = {
      enabled: dom.optWechatEnabled.checked,
      provider: dom.wechatProviderSelect.value,
      pushplusToken: dom.wxPushplusToken.value.trim(),
      pushplusTopic: dom.wxPushplusTopic.value.trim(),
      serverchanKey: dom.wxServerchanKey.value.trim(),
      wecomWebhook: dom.wxWecomWebhook.value.trim(),
      wxpusherAppToken: dom.wxWxpAppToken.value.trim(),
      wxpusherUids: dom.wxWxpUids.value.trim(),
    };
    saveState();
    syncSettingsUI();
  }

  function toggleDemoMode() {
    demoMode = !demoMode;
    bannerDismissed = false;
    if (demoMode) {
      showBanner('当前处于模拟演示模式：每轮刷新会模拟真实涨跌波动，方便在休市时间测试自动提醒、声音与弹窗。', false);
      historyMap.clear();
    } else {
      dom.statusBanner.classList.add('hidden');
      historyMap.clear();
    }
    fetchQuotes(true);
    renderHeaderAndKpis();
  }

  // ---------- 事件绑定 ----------

  function bindEvents() {
    // 任意用户交互解锁 Web Audio
    document.addEventListener('pointerdown', () => ensureAudioCtx(), { once: true });
    window.addEventListener('focus', stopTitleBlink);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) stopTitleBlink();
    });

    dom.demoToggleBtn.addEventListener('click', toggleDemoMode);
    dom.bannerDemoBtn.addEventListener('click', () => { if (!demoMode) toggleDemoMode(); });
    dom.bannerCloseBtn.addEventListener('click', () => {
      bannerDismissed = true;
      dom.statusBanner.classList.add('hidden');
    });

    dom.refreshNowBtn.addEventListener('click', () => fetchQuotes(true));

    dom.mobileAccessBtn.addEventListener('click', openMobileModal);
    dom.closeMobileModalBtn.addEventListener('click', closeMobileModal);
    dom.okMobileModalBtn.addEventListener('click', closeMobileModal);
    dom.mobileModal.addEventListener('click', (e) => {
      if (e.target === dom.mobileModal) closeMobileModal();
    });
    dom.lanUrlsList.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-copy-url]');
      if (!btn) return;
      const ok = await copyText(btn.dataset.copyUrl);
      showToast(ok ? '已复制链接' : '复制失败', ok ? btn.dataset.copyUrl : '请长按或手动选中链接复制。', ok ? 'up' : 'warn');
    });

    document.querySelectorAll('.mobile-tabbar .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        setMobileTab(btn.dataset.tab);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    dom.soundToggleBtn.addEventListener('click', () => {
      state.settings.sound = !state.settings.sound;
      saveState();
      syncSettingsUI();
      if (state.settings.sound) playAlertSound('up');
    });

    dom.themeToggleBtn.addEventListener('click', () => {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      saveState();
      syncSettingsUI();
    });

    dom.notifyPermBtn.addEventListener('click', async () => {
      if (!('Notification' in window)) return;
      if (Notification.permission === 'default') {
        const res = await Notification.requestPermission();
        state.settings.desktopNotify = res === 'granted';
      } else if (Notification.permission === 'granted') {
        state.settings.desktopNotify = !state.settings.desktopNotify;
      } else {
        showToast('桌面通知已被浏览器屏蔽', '请在浏览器地址栏左侧“站点设置”中允许通知。', 'warn');
      }
      saveState();
      syncSettingsUI();
    });

    dom.intervalSelect.addEventListener('change', () => {
      state.settings.intervalMs = Number(dom.intervalSelect.value) || 5000;
      saveState();
      restartPolling();
    });

    dom.optSound.addEventListener('change', () => {
      state.settings.sound = dom.optSound.checked;
      saveState();
      syncSettingsUI();
    });
    dom.optDesktopNotify.addEventListener('change', async () => {
      if (dom.optDesktopNotify.checked && 'Notification' in window && Notification.permission === 'default') {
        const res = await Notification.requestPermission();
        state.settings.desktopNotify = res === 'granted';
      } else {
        state.settings.desktopNotify = dom.optDesktopNotify.checked;
      }
      saveState();
      syncSettingsUI();
    });
    dom.optTitleBlink.addEventListener('change', () => {
      state.settings.titleBlink = dom.optTitleBlink.checked;
      saveState();
    });
    dom.optTradingOnly.addEventListener('change', () => {
      state.settings.tradingOnly = dom.optTradingOnly.checked;
      saveState();
    });

    // 微信推送设置
    [
      dom.optWechatEnabled, dom.wechatProviderSelect,
      dom.wxPushplusToken, dom.wxPushplusTopic, dom.wxServerchanKey,
      dom.wxWecomWebhook, dom.wxWxpAppToken, dom.wxWxpUids,
    ].forEach((el) => {
      el.addEventListener('change', saveWechatFromUI);
    });
    dom.testWechatBtn.addEventListener('click', async () => {
      saveWechatFromUI();
      dom.testWechatBtn.disabled = true;
      dom.testWechatBtn.textContent = '发送中...';
      try {
        await sendWechatPush(
          'A股监控微信推送测试',
          `这是一条测试提醒，说明你的微信推送已连通！\n当前时间：${new Date().toLocaleString('zh-CN', { hour12: false })}\n提示：数据仅供参考，不构成投资建议。`,
          { isTest: true }
        );
      } finally {
        dom.testWechatBtn.disabled = false;
        dom.testWechatBtn.textContent = '发送测试推送';
      }
    });
    dom.exportCloudBtn.addEventListener('click', () => {
      saveWechatFromUI();
      const cloudConfig = {
        rules: state.rules.map((r) => ({
          id: r.id,
          code: r.code,
          type: r.type,
          target: r.target,
          repeat: r.repeat || 'once',
          cooldownMin: r.cooldownMin || 5,
          enabled: true,
          note: r.note || '',
        })),
        wechat: getWechatConfig(),
      };
      const blob = new Blob([JSON.stringify(cloudConfig, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'config.json';
      a.click();
      URL.revokeObjectURL(url);
      showToast('已导出云端规则 config.json', '请注意保密其中的 Token / Webhook；如需自动运行，建议放到私有仓库并使用 GitHub Secrets。', 'up');
    });

    // 搜索与添加
    dom.stockSearchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => searchStocks(dom.stockSearchInput.value), 180);
    });
    dom.stockSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const first = dom.searchDropdown.querySelector('.search-item[data-code]');
        if (first) addStockToWatchlist(first.dataset.code);
        else addStockToWatchlist(dom.stockSearchInput.value);
      } else if (e.key === 'Escape') {
        dom.searchDropdown.classList.add('hidden');
      }
    });
    dom.addStockBtn.addEventListener('click', () => {
      const first = dom.searchDropdown.querySelector('.search-item[data-code]');
      if (!dom.searchDropdown.classList.contains('hidden') && first && !normalizeCode(dom.stockSearchInput.value)) {
        addStockToWatchlist(first.dataset.code);
      } else {
        addStockToWatchlist(dom.stockSearchInput.value);
      }
    });
    dom.searchDropdown.addEventListener('click', (e) => {
      const item = e.target.closest('.search-item[data-code]');
      if (item) addStockToWatchlist(item.dataset.code);
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.search-wrap')) {
        dom.searchDropdown.classList.add('hidden');
      }
    });

    // 表格操作委托
    dom.watchlistBody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const code = btn.dataset.code;
      if (btn.dataset.action === 'add-rule') openRuleModal({ code });
      if (btn.dataset.action === 'remove-stock') removeStock(code);
    });

    // 规则列表操作委托
    dom.newRuleGlobalBtn.addEventListener('click', () => openRuleModal());
    dom.rulesList.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const id = btn.dataset.id;
      const rule = state.rules.find((r) => r.id === id);
      if (!rule) return;

      if (btn.dataset.action === 'toggle-rule') {
        rule.enabled = !rule.enabled;
        if (rule.enabled) {
          rule.triggered = false;
          rule.lastTriggeredAt = 0;
        }
        saveState();
        renderAll();
      } else if (btn.dataset.action === 'edit-rule') {
        openRuleModal({ rule });
      } else if (btn.dataset.action === 'delete-rule') {
        state.rules = state.rules.filter((r) => r.id !== id);
        saveState();
        renderAll();
      }
    });

    // 日志操作
    dom.testAlertBtn.addEventListener('click', () => {
      ensureAudioCtx();
      playAlertSound('up');
      showToast('↑ 测试提醒：贵州茅台 (600519)', '当前声音、弹窗通知工作正常！你可以点击任意股票设置真实涨跌阈值。', 'up');
      sendDesktopNotification('A股行情监控提醒（测试）', '桌面通知已就绪，触发涨跌阈值时将自动弹出。');
    });
    dom.clearLogsBtn.addEventListener('click', () => {
      state.logs = [];
      saveState();
      renderAll();
    });

    // 弹窗事件
    dom.closeRuleModalBtn.addEventListener('click', closeRuleModal);
    dom.cancelRuleModalBtn.addEventListener('click', closeRuleModal);
    dom.ruleModal.addEventListener('click', (e) => {
      if (e.target === dom.ruleModal) closeRuleModal();
    });
    dom.ruleStockSelect.addEventListener('change', updateRuleModalHints);
    dom.ruleTypeSelect.addEventListener('change', updateRuleModalHints);
    dom.ruleTargetInput.addEventListener('input', updateRuleModalHints);
    dom.ruleRepeatSelect.addEventListener('change', updateRuleModalHints);
    dom.quickPresets.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip[data-pct]');
      if (!chip) return;
      const pct = Number(chip.dataset.pct);
      const q = quotesMap.get(dom.ruleStockSelect.value);
      const type = dom.ruleTypeSelect.value;
      if (type === 'pct_gte' || type === 'pct_lte') {
        dom.ruleTypeSelect.value = pct >= 0 ? 'pct_gte' : 'pct_lte';
        dom.ruleTargetInput.value = String(pct);
      } else if (q) {
        dom.ruleTypeSelect.value = pct >= 0 ? 'price_gte' : 'price_lte';
        dom.ruleTargetInput.value = (q.price * (1 + pct / 100)).toFixed(2);
      }
      updateRuleModalHints();
    });
    dom.ruleForm.addEventListener('submit', handleRuleSubmit);

    // 导出 / 导入配置
    dom.exportBtn.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ashare-monitor-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
    dom.importBtn.addEventListener('click', () => dom.importFileInput.click());
    dom.importFileInput.addEventListener('change', async () => {
      const file = dom.importFileInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!Array.isArray(data.watchlist)) throw new Error('invalid');
        const mergedSettings = { ...DEFAULT_STATE.settings, ...(data.settings || {}) };
        mergedSettings.wechat = { ...DEFAULT_STATE.settings.wechat, ...((data.settings && data.settings.wechat) || {}) };
        state = {
          watchlist: data.watchlist,
          rules: Array.isArray(data.rules) ? data.rules : [],
          logs: Array.isArray(data.logs) ? data.logs : [],
          settings: mergedSettings,
        };
        saveState();
        syncSettingsUI();
        restartPolling();
        renderAll();
        fetchQuotes(true);
        showToast('配置已导入', '自选股、提醒规则与偏好设置已恢复。', 'up');
      } catch {
        showToast('导入失败', '请选择正确的 JSON 备份文件。', 'warn');
      } finally {
        dom.importFileInput.value = '';
      }
    });
  }

  // ---------- 启动 ----------

  function init() {
    cacheDom();
    setMobileTab('watch');
    syncSettingsUI();
    bindEvents();
    renderAll();
    registerServiceWorker();
    fetchQuotes(true);
    restartPolling();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

import widgetCss from './widget.css';
import { escapeHtml, renderMarkdown } from '../../shared/markdown.js';

(() => {
  'use strict';
  const script = document.currentScript;
  if (!script) return;
  let scriptUrl;
  try { scriptUrl = new URL(script.src, location.href); } catch { return; }
  const widgetId = script.dataset.botId || script.dataset.widgetId || '';
  if (!widgetId) return;
  const registry = window.__chatStudioWidgets = window.__chatStudioWidgets || Object.create(null);
  if (registry[widgetId]) return;
  registry[widgetId] = true;
  let apiBase;
  try {
    apiBase = script.dataset.apiUrl ? new URL(script.dataset.apiUrl, location.href).href.replace(/\/+$/, '') : scriptUrl.origin;
  } catch { return; }
  const api = `${apiBase}/api/public/widget/${encodeURIComponent(widgetId)}`;
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const safeColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
  const clampInt = (value, min, max, fallback) => { const n = Number(value); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback; };
  const randomHex = bytes => { const a = new Uint8Array(bytes); if (window.crypto?.getRandomValues) window.crypto.getRandomValues(a); else for (let i = 0; i < bytes; i++) a[i] = Math.floor(Math.random() * 256); return Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); };
  const localId = () => `m_${randomHex(8)}`;

  const ICON = {
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    reset: '<path d="M4 4v6h6"/><path d="M5.5 15a7 7 0 1 0 .7-6.9L4 10"/>',
    send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    chat: '<path d="M4 5h16v11H9l-5 4V5z"/><path d="M8 9.5h8M8 12.5h5"/>',
    copy: '<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    up: '<path d="M7 10v10H4V10h3zm0 0 4-7a2 2 0 0 1 3.6 1.2L14 9h4.2a2 2 0 0 1 1.9 2.6l-1.6 6A2 2 0 0 1 16.6 19H7"/>',
    down: '<path d="M17 14V4h3v10h-3zm0 0-4 7a2 2 0 0 1-3.6-1.2L10 15H5.8a2 2 0 0 1-1.9-2.6l1.6-6A2 2 0 0 1 7.4 5H17"/>',
    retry: '<path d="M4 4v6h6"/><path d="M5.5 15a7 7 0 1 0 .7-6.9L4 10"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.1.1l2-2A5 5 0 0 0 12 4.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 19.9l1.1-1.1"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    message: '<path d="M4 5h16v11H9l-5 4V5z"/><path d="M8 9h.01M12 9h.01M16 9h.01"/>',
    zalo: '<path d="M5 5h14v11H9l-4 3V5z"/><path d="M8 9h8M8 12h5"/>',
    messenger: '<path d="M12 3C6.5 3 2 7 2 12c0 2.8 1.4 5.3 3.8 7V22l3.5-2c.9.2 1.8.4 2.7.4 5.5 0 10-4 10-8.4S17.5 3 12 3z"/><path d="m7 14 4-4 2 2 4-4"/>',
    whatsapp: '<path d="M20 11.8a8 8 0 0 1-11.8 7L3 20l1.3-5A8 8 0 1 1 20 11.8z"/><path d="M8.5 8.5c0 4 3 6.5 6.8 7l1-1.8-2.3-1-1 1c-1.2-.6-2-1.5-2.6-2.8l1-.9-1-2.3-1.9 1z"/>',
    headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13" width="4" height="6" rx="1.5"/><rect x="17" y="13" width="4" height="6" rx="1.5"/><path d="M19 19a4 4 0 0 1-4 3h-3"/>'
  };
  const channelIconName = name => {
    if (name === 'zalo') return 'zalo'; if (name === 'messenger' || name === 'facebook') return 'messenger';
    if (name === 'whatsapp') return 'whatsapp'; if (name === 'hotline' || name === 'phone') return 'phone';
    if (name === 'email' || name === 'mail') return 'mail'; if (name === 'chat' || name === 'message-circle') return 'message';
    if (name === 'headset') return 'headset'; return 'link';
  };
  const icon = (name, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] || ICON.link}</svg>`;
  const safeHttpUrl = value => { try { const u = new URL(value, location.href); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
  const resolveAsset = value => { if (!value || typeof value !== 'string') return ''; try { const u = new URL(value, apiBase + '/'); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
  const safeChannelHref = value => { try { const u = new URL(value); return ['http:', 'https:', 'tel:', 'mailto:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
  const contrastText = hex => { const v = hex.replace('#', ''); const r = parseInt(v.slice(0, 2), 16), g = parseInt(v.slice(2, 4), 16), b = parseInt(v.slice(4, 6), 16); return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? '#17191d' : '#ffffff'; };
  const cardStyle = (a, b) => ({ background: `color-mix(in srgb, ${a} 6%, ${b})` });

  function inBusinessHours(hours, date = new Date()) {
    if (!hours?.enabled) return true;
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: hours.timezone || 'Asia/Ho_Chi_Minh', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
      const get = type => parts.find(p => p.type === type)?.value || '';
      const weekday = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 })[get('weekday')];
      const minutes = Number(get('hour')) * 60 + Number(get('minute'));
      const [sh, sm] = String(hours.start || '08:00').split(':').map(Number); const [eh, em] = String(hours.end || '17:00').split(':').map(Number);
      const start = sh * 60 + sm, end = eh * 60 + em; const days = Array.isArray(hours.days) ? hours.days.map(Number) : [];
      if (start <= end) return days.includes(weekday) && minutes >= start && minutes < end;
      return (days.includes(weekday) && minutes >= start) || (days.includes((weekday + 6) % 7) && minutes < end);
    } catch { return true; }
  }
  function urlMatches(pattern, loc = location) {
    const value = String(pattern || '').trim(); if (!value) return false;
    let target;
    if (/^https?:\/\//i.test(value)) target = loc.href;
    else if (value.startsWith('/')) target = loc.pathname + loc.search;
    else target = loc.host + loc.pathname + loc.search;
    const escaped = value.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    try { return new RegExp(`^${escaped}$`).test(target); } catch { return false; }
  }
  function allowedByRules(cfg) {
    const rules = cfg.displayRules || {};
    const device = window.innerWidth <= 767 ? 'mobile' : 'desktop';
    const devices = Array.isArray(rules.devices) && rules.devices.length ? rules.devices : ['desktop', 'mobile'];
    if (!devices.includes(device)) return false;
    const urls = Array.isArray(rules.urls) ? rules.urls : [];
    if (rules.urlMode === 'include' && !urls.some(p => urlMatches(p))) return false;
    if (rules.urlMode === 'exclude' && urls.some(p => urlMatches(p))) return false;
    if (rules.onlyBusinessHours && cfg.businessHours?.enabled && !inBusinessHours(cfg.businessHours)) return false;
    return true;
  }

  async function load() {
    let response;
    try { response = await fetch(`${api}/config`, { method: 'GET', credentials: 'omit', cache: 'no-store', mode: 'cors' }); }
    catch { return; }
    if (!response.ok) return;
    let cfg; try { cfg = await response.json(); } catch { return; }
    if (!cfg || typeof cfg !== 'object') return;
    if (!allowedByRules(cfg)) return;
    if (!document.body) { await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true })); }
    mount(cfg);
  }

  function mount(rawCfg) {
    const cfg = {
      ...rawCfg,
      title: String(rawCfg.title || 'Trợ lý tư vấn').slice(0, 80),
      subtitle: String(rawCfg.subtitle || 'Hỗ trợ trực tuyến').slice(0, 120),
      primaryColor: safeColor(rawCfg.primaryColor, '#1f4ed8'),
      backgroundColor: safeColor(rawCfg.backgroundColor, '#ffffff'),
      textColor: safeColor(rawCfg.textColor, '#17191d'),
      borderRadius: clampInt(rawCfg.borderRadius, 0, 24, 10),
      width: clampInt(rawCfg.width, 320, 460, 380),
      height: clampInt(rawCfg.height, 460, 760, 600),
      offsetX: clampInt(rawCfg.offsetX, 8, 60, 20),
      offsetY: clampInt(rawCfg.offsetY, 8, 60, 20),
      placeholder: String(rawCfg.placeholder || 'Nhập tin nhắn...').slice(0, 100),
      contactChannels: Array.isArray(rawCfg.contactChannels) ? rawCfg.contactChannels : [],
      suggestedQuestions: Array.isArray(rawCfg.suggestedQuestions) ? rawCfg.suggestedQuestions.filter(x => typeof x === 'string' && x.trim()).slice(0, 6) : [],
      quickReplies: Array.isArray(rawCfg.quickReplies) ? rawCfg.quickReplies.filter(x => x && typeof x.label === 'string').slice(0, 8) : [],
      displayRules: rawCfg.displayRules || {},
      assets: rawCfg.assets || {}
    };
    const avatarUrl = resolveAsset(cfg.assets.avatar || cfg.assets.logo);
    const launcherUrl = resolveAsset(cfg.assets.launcher);
    const initial = (cfg.title.trim()[0] || 'A').toUpperCase();
    const host = document.createElement('div');
    host.id = `chat-studio-${widgetId}`;
    host.setAttribute('data-chat-studio', widgetId);
    host.style.setProperty('all', 'initial', 'important');
    host.style.setProperty('position', 'fixed', 'important'); host.style.setProperty('inset', '0', 'important');
    host.style.setProperty('width', '100%', 'important'); host.style.setProperty('height', '100%', 'important');
    host.style.setProperty('z-index', '2147483000', 'important'); host.style.setProperty('pointer-events', 'none', 'important');
    host.style.setProperty('display', 'block', 'important');
    const shadow = host.attachShadow({ mode: 'open' });
    const fontFaces = `@font-face{font-family:'CSInter';src:url('${apiBase}/fonts/inter-latin.woff2') format('woff2');font-weight:100 900;font-style:normal;font-display:swap;unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}@font-face{font-family:'CSInter';src:url('${apiBase}/fonts/inter-vietnamese.woff2') format('woff2');font-weight:100 900;font-style:normal;font-display:swap;unicode-range:U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB;}`;
    shadow.innerHTML = `<style>${fontFaces}${widgetCss}</style>`;

    const root = document.createElement('div');
    root.className = 'cs-root';
    root.dataset.position = cfg.position === 'left' ? 'left' : 'right';
    root.dataset.open = 'false';
    const font = cfg.font === 'serif' ? 'Georgia, "Times New Roman", serif' : cfg.font === 'system' ? '"Segoe UI", system-ui, sans-serif' : '"CSInter", "Inter Variable", Inter, "Segoe UI", system-ui, sans-serif';
    root.style.setProperty('--cs-primary', cfg.primaryColor);
    root.style.setProperty('--cs-bg', cfg.backgroundColor);
    root.style.setProperty('--cs-text', cfg.textColor);
    root.style.setProperty('--cs-on-primary', contrastText(cfg.primaryColor));
    root.style.setProperty('--cs-radius', `${cfg.borderRadius}px`);
    root.style.setProperty('--cs-width', `${cfg.width}px`);
    root.style.setProperty('--cs-height', `${cfg.height}px`);
    root.style.setProperty('--cs-offset-x', `${cfg.offsetX}px`);
    root.style.setProperty('--cs-offset-y', `${cfg.offsetY}px`);
    root.style.setProperty('--cs-font', font);
    root.innerHTML = `
      <button type="button" class="cs-launcher" data-launcher aria-label="Mở trò chuyện với ${escapeHtml(cfg.title)}" aria-expanded="false">${launcherUrl ? '<img alt="">' : icon('chat', 25)}</button>
      <section class="cs-window" role="dialog" aria-label="${escapeHtml(cfg.title)}" aria-hidden="true">
        <header class="cs-header">
          <span class="cs-avatar" data-avatar>${avatarUrl ? '<img alt="">' : escapeHtml(initial)}</span>
          <div class="cs-headtext"><div class="cs-title">${escapeHtml(cfg.title)}</div><div class="cs-subtitle">${escapeHtml(cfg.subtitle)}</div></div>
          <div class="cs-head-actions">
            <button type="button" class="cs-header-btn" data-reset aria-label="Bắt đầu cuộc trò chuyện mới" title="Cuộc trò chuyện mới">${icon('reset', 17)}</button>
            <button type="button" class="cs-header-btn" data-close aria-label="Đóng trò chuyện" title="Đóng">${icon('close', 18)}</button>
          </div>
        </header>
        <div class="cs-offline" data-offline hidden></div>
        <div class="cs-messages" data-messages role="log" aria-live="polite" aria-relevant="additions text" aria-label="Nội dung trò chuyện"></div>
        <footer class="cs-footer">
          <div class="cs-local-notice" data-notice hidden role="status"></div>
          <div class="cs-reset-confirm" data-reset-confirm hidden><span>Bắt đầu cuộc trò chuyện mới?</span><div><button type="button" class="cs-confirm-btn" data-reset-cancel>Hủy</button><button type="button" class="cs-confirm-btn primary" data-reset-confirm-btn>Bắt đầu lại</button></div></div>
          <form class="cs-form" data-form novalidate>
            <input class="cs-input" data-input type="text" maxlength="1000" autocomplete="off" placeholder="${escapeHtml(cfg.placeholder)}" aria-label="Nhập tin nhắn" />
            <button class="cs-send" data-send type="submit" aria-label="Gửi tin nhắn" disabled>${icon('send', 18)}</button>
          </form>
          ${cfg.showBranding ? '<div class="cs-branding">Được vận hành bởi Chat Studio</div>' : ''}
        </footer>
      </section>`;
    shadow.append(root);

    const launcher = root.querySelector('[data-launcher]');
    const windowEl = root.querySelector('.cs-window');
    const messagesEl = root.querySelector('[data-messages]');
    const offlineEl = root.querySelector('[data-offline]');
    const noticeEl = root.querySelector('[data-notice]');
    const input = root.querySelector('[data-input]');
    const sendBtn = root.querySelector('[data-send]');
    const form = root.querySelector('[data-form]');
    const resetBtn = root.querySelector('[data-reset]');
    const resetConfirm = root.querySelector('[data-reset-confirm]');
    if (launcherUrl) root.querySelector('[data-launcher] img').src = launcherUrl;
    if (avatarUrl) root.querySelector('[data-avatar] img').src = avatarUrl;

    let visitorId = '';
    try { visitorId = localStorage.getItem(`cs_visitor_${widgetId}`) || ''; } catch {}
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(visitorId)) { visitorId = `v_${randomHex(16)}`; try { localStorage.setItem(`cs_visitor_${widgetId}`, visitorId); } catch {} }
    const sessionKey = `cs_chat_${widgetId}`;
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(sessionKey) || 'null'); } catch {}
    const restoredMessages = Array.isArray(saved?.messages) ? saved.messages.filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string').slice(-80).map(m => {
      if (m.role === 'assistant' && m.pending) return { ...m, pending: false, content: '', error: { code: 'STREAM_INTERRUPTED', message: 'Kết nối bị ngắt trước khi trợ lý trả lời xong. Bạn có thể thử lại.' }, retryQuestion: m.retryQuestion || '' };
      return m;
    }) : [];
    const state = {
      conversationId: typeof saved?.conversationId === 'string' ? saved.conversationId : null,
      token: typeof saved?.token === 'string' ? saved.token : null,
      messages: restoredMessages,
      open: Boolean(saved?.open),
      autoOpened: Boolean(saved?.autoOpened),
      feedbackBusy: false
    };
    let sending = false;
    let autoTimer = null;
    let noticeTimer = null;
    let framePending = null;

    function persist() {
      try { sessionStorage.setItem(sessionKey, JSON.stringify({ conversationId: state.conversationId, token: state.token, messages: state.messages.slice(-80), open: state.open, autoOpened: state.autoOpened })); } catch {}
    }
    function showNotice(text) {
      noticeEl.textContent = text; noticeEl.hidden = false;
      if (noticeTimer) clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => { noticeEl.hidden = true; }, 2600);
    }
    function scrollBottom() { requestAnimationFrame(() => { messagesEl.scrollTop = messagesEl.scrollHeight; }); }
    function isOpen() { return root.dataset.open === 'true'; }
    function updateAutoTimer() {
      const seconds = clampInt(cfg.displayRules.autoOpenSeconds, 0, 120, 0);
      if (state.open || state.autoOpened || seconds <= 0) return;
      autoTimer = setTimeout(() => {
        if (state.open || state.autoOpened) return;
        state.autoOpened = true; persist(); openChat('auto'); trackEvent('auto_open', { seconds });
      }, seconds * 1000);
    }
    function openChat(source = 'user') {
      if (source === 'user') { state.autoOpened = true; if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } }
      if (root.dataset.open === 'true') return;
      state.open = true; root.dataset.open = 'true';
      windowEl.setAttribute('aria-hidden', 'false'); launcher.setAttribute('aria-expanded', 'true');
      windowEl.style.pointerEvents = 'auto';
      persist();
      if (source !== 'auto') setTimeout(() => { try { input.focus({ preventScroll: true }); } catch { input.focus(); } }, 60);
      if (source === 'user') trackEvent('widget_open');
    }
    function closeChat() {
      if (!state.open) return;
      state.open = false; root.dataset.open = 'false';
      windowEl.setAttribute('aria-hidden', 'true'); launcher.setAttribute('aria-expanded', 'false');
      windowEl.style.pointerEvents = '';
      resetConfirm.hidden = true; persist();
      try { launcher.focus({ preventScroll: true }); } catch {}
    }
    function fillAvatar(el) {
      el.replaceChildren();
      if (avatarUrl) { const img = document.createElement('img'); img.src = avatarUrl; img.alt = ''; el.append(img); }
      else el.textContent = initial;
    }
    function createAvatar() { const el = document.createElement('span'); el.className = 'cs-msg-avatar'; fillAvatar(el); return el; }
    function makeChannelLink(channel) {
      const href = safeChannelHref(channel.href); if (!href) return null;
      const a = document.createElement('a'); a.className = 'cs-channel'; a.href = href; a.rel = 'noopener noreferrer';
      if (/^https?:/i.test(href)) a.target = '_blank';
      if (channel.iconUrl) { const src = resolveAsset(channel.iconUrl); if (src) { const img = document.createElement('img'); img.src = src; img.alt = ''; a.append(img); } }
      if (!a.querySelector('img')) { const holder = document.createElement('span'); holder.innerHTML = icon(channelIconName(channel.icon || channel.type), 15); a.append(holder.firstElementChild || holder); }
      const label = document.createElement('span'); label.textContent = String(channel.label || 'Liên hệ').slice(0, 60); a.append(label);
      a.addEventListener('click', () => trackEvent('contact_click', { channel: channel.id, channelType: channel.type, label: channel.label }));
      return a;
    }
    function makeWelcome() {
      const intro = document.createElement('div'); intro.className = 'cs-intro';
      if (cfg.welcomeMessage) {
        const row = document.createElement('div'); row.className = 'cs-row assistant';
        row.append(createAvatar());
        const stack = document.createElement('div'); stack.className = 'cs-msg-stack';
        const bubble = document.createElement('div'); bubble.className = 'cs-bubble'; bubble.innerHTML = renderMarkdown(String(cfg.welcomeMessage));
        stack.append(bubble); row.append(stack); intro.append(row);
      }
      if (cfg.suggestedQuestions.length) {
        const block = document.createElement('div'); block.className = 'cs-suggestion-block';
        const label = document.createElement('div'); label.className = 'cs-suggestions-label'; label.textContent = 'Bạn có thể hỏi'; block.append(label);
        for (const question of cfg.suggestedQuestions) {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'cs-chip'; b.textContent = question;
          b.addEventListener('click', () => sendQuestion(question)); block.append(b);
        }
        intro.append(block);
      }
      if (cfg.quickReplies.length) {
        const block = document.createElement('div'); block.className = 'cs-suggestion-block';
        const label = document.createElement('div'); label.className = 'cs-suggestions-label'; label.textContent = 'Trả lời nhanh'; block.append(label);
        for (const reply of cfg.quickReplies) {
          const labelText = String(reply.label || '').trim().slice(0, 60); if (!labelText) continue;
          const url = safeHttpUrl(reply.url);
          if (url) { const a = document.createElement('a'); a.className = 'cs-chip reply'; a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = labelText; block.append(a); }
          else { const text = String(reply.reply || reply.label || '').trim().slice(0, 500); if (!text) continue; const b = document.createElement('button'); b.type = 'button'; b.className = 'cs-chip reply'; b.textContent = labelText; b.addEventListener('click', () => sendQuestion(text)); block.append(b); }
        }
        if (block.childElementCount > 1) intro.append(block);
      }
      if (cfg.contactChannels.length) {
        const block = document.createElement('div'); block.className = 'cs-channel-block';
        const label = document.createElement('div'); label.className = 'cs-suggestions-label'; label.textContent = 'Cần trao đổi với nhân viên?'; block.append(label);
        for (const channel of cfg.contactChannels) { const a = makeChannelLink(channel); if (a) block.append(a); }
        if (block.childElementCount > 1) intro.append(block);
      }
      return intro;
    }
    function createSources(sources) {
      const details = document.createElement('details'); details.className = 'cs-sources';
      const summary = document.createElement('summary'); summary.textContent = `Nguồn tham khảo (${sources.length})`; details.append(summary);
      for (const source of sources.slice(0, 5)) {
        const url = safeHttpUrl(source.url); const el = document.createElement(url ? 'a' : 'span');
        if (url) { el.href = url; el.target = '_blank'; el.rel = 'noopener noreferrer'; }
        el.textContent = String(source.title || 'Nguồn kiến thức').slice(0, 160); details.append(el);
      }
      return details;
    }
    function createFallbackChannels() {
      if (!cfg.contactChannels.length) return null;
      const block = document.createElement('div'); block.className = 'cs-channel-block';
      for (const channel of cfg.contactChannels) { const a = makeChannelLink(channel); if (a) block.append(a); }
      return block.childElementCount ? block : null;
    }
    async function copyResponse(text) {
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
        else { const area = document.createElement('textarea'); area.value = text; area.style.cssText = 'position:fixed;opacity:0;pointer-events:none'; document.body.append(area); area.select(); const ok = document.execCommand('copy'); area.remove(); if (!ok) throw new Error('copy_failed'); }
        showNotice('Đã sao chép câu trả lời.');
      } catch { showNotice('Không thể sao chép. Hãy chọn nội dung và sao chép thủ công.'); }
    }
    async function rateMessage(msg, rating, btnUp, btnDown) {
      if (!msg.serverId || !state.conversationId || !state.token || state.feedbackBusy) return;
      state.feedbackBusy = true;
      try {
        const res = await fetch(`${api}/feedback`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversationId: state.conversationId, token: state.token, messageId: msg.serverId, rating }) });
        if (!res.ok) throw new Error('feedback_failed');
        msg.feedback = rating; persist();
        btnUp.classList.toggle('active', rating === 1); btnDown.classList.toggle('active', rating === -1);
        btnUp.setAttribute('aria-pressed', String(rating === 1)); btnDown.setAttribute('aria-pressed', String(rating === -1));
        showNotice(rating === 1 ? 'Cảm ơn phản hồi của bạn.' : 'Cảm ơn phản hồi. Chúng tôi sẽ ghi nhận để cải thiện hỗ trợ.');
      } catch { showNotice('Không thể gửi đánh giá lúc này. Vui lòng thử lại.'); }
      finally { state.feedbackBusy = false; }
    }
    function createMessageNode(msg) {
      const row = document.createElement('div'); row.className = `cs-row ${msg.role === 'assistant' ? 'assistant' : 'user'}`; row.dataset.id = msg.id;
      if (msg.role === 'user') {
        const bubble = document.createElement('div'); bubble.className = 'cs-bubble'; bubble.textContent = msg.content; row.append(bubble); return row;
      }
      row.append(createAvatar());
      const stack = document.createElement('div'); stack.className = 'cs-msg-stack';
      const bubble = document.createElement('div'); bubble.className = 'cs-bubble'; bubble.dataset.bubble = '';
      stack.append(bubble); row.append(stack);
      if (msg.pending) {
        bubble.innerHTML = '<span class="cs-typing" role="status" aria-label="Đang soạn trả lời"><i></i><i></i><i></i></span>';
        return row;
      }
      if (msg.error) {
        bubble.classList.add('cs-error-bubble');
        const strong = document.createElement('strong'); strong.textContent = msg.error.code === 'AI_NOT_CONFIGURED' ? 'Trợ lý chưa được cấu hình' : 'Chưa thể trả lời';
        const text = document.createElement('span'); text.textContent = msg.error.message || 'Đã xảy ra lỗi. Vui lòng thử lại.';
        bubble.append(strong, text);
        if (msg.retryQuestion) {
          const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'cs-retry'; retry.innerHTML = `${icon('retry', 13)}<span>Thử lại</span>`;
          retry.addEventListener('click', () => { if (!sending) sendQuestion(msg.retryQuestion, { addUser: false, retryOf: msg.id }); });
          bubble.append(document.createElement('br'), retry);
        }
        return row;
      }
      bubble.innerHTML = renderMarkdown(msg.content || '');
      if (msg.sources?.length) stack.append(createSources(msg.sources));
      if (msg.unanswered) { const fallback = createFallbackChannels(); if (fallback) stack.append(fallback); }
      const tools = document.createElement('div'); tools.className = 'cs-tools';
      if (msg.content) {
        const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'cs-tool'; copy.setAttribute('aria-label', 'Sao chép câu trả lời'); copy.title = 'Sao chép câu trả lời'; copy.innerHTML = icon('copy', 14); copy.addEventListener('click', () => copyResponse(msg.content)); tools.append(copy);
        const up = document.createElement('button'); up.type = 'button'; up.className = `cs-tool${msg.feedback === 1 ? ' active' : ''}`; up.setAttribute('aria-label', 'Phản hồi hữu ích'); up.setAttribute('aria-pressed', String(msg.feedback === 1)); up.title = 'Hữu ích'; up.innerHTML = icon('up', 14);
        const down = document.createElement('button'); down.type = 'button'; down.className = `cs-tool${msg.feedback === -1 ? ' active' : ''}`; down.setAttribute('aria-label', 'Phản hồi chưa hữu ích'); down.setAttribute('aria-pressed', String(msg.feedback === -1)); down.title = 'Chưa hữu ích'; down.innerHTML = icon('down', 14);
        up.disabled = !msg.serverId; down.disabled = !msg.serverId; up.style.opacity = msg.serverId ? '1' : '.45'; down.style.opacity = msg.serverId ? '1' : '.45';
        up.addEventListener('click', () => rateMessage(msg, 1, up, down)); down.addEventListener('click', () => rateMessage(msg, -1, up, down));
        tools.append(up, down);
      }
      if (tools.childElementCount) stack.append(tools);
      return row;
    }
    function renderAll() {
      messagesEl.replaceChildren();
      if (!state.messages.length) { const welcome = makeWelcome(); if (welcome.childElementCount) messagesEl.append(welcome); }
      for (const msg of state.messages) messagesEl.append(createMessageNode(msg));
      scrollBottom();
    }
    function scheduleStreamRender(msg, row) {
      if (framePending) return;
      framePending = requestAnimationFrame(() => {
        framePending = null;
        const bubble = row?.querySelector('[data-bubble]');
        if (bubble) bubble.innerHTML = renderMarkdown(msg.content || '');
        scrollBottom();
      });
    }
    function updateComposer() {
      sendBtn.disabled = sending || !input.value.trim() || navigator.onLine === false;
      resetBtn.disabled = sending;
    }
    function updateConnectivity() {
      const networkOffline = navigator.onLine === false;
      const hours = cfg.businessHours || {};
      const hoursOffline = Boolean(hours.enabled) && !inBusinessHours(hours);
      let text = '';
      if (networkOffline) text = 'Bạn đang mất kết nối mạng. Kiểm tra kết nối và thử lại.';
      else if (hoursOffline && cfg.offlineMessage) text = String(cfg.offlineMessage);
      offlineEl.textContent = text; offlineEl.hidden = !text;
      updateComposer();
    }
    function trackEvent(event, extra = {}) {
      try {
        const payload = { event, visitorId, pageUrl: location.href, ...(state.conversationId ? { conversationId: state.conversationId } : {}), ...(state.token ? { token: state.token } : {}), ...extra };
        fetch(`${api}/events`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), keepalive: true }).catch(() => {});
      } catch {}
    }
    function resetConversation() {
      if (sending) return;
      state.messages = []; state.conversationId = null; state.token = null;
      resetConfirm.hidden = true; persist(); renderAll(); updateComposer();
      setTimeout(() => { try { input.focus({ preventScroll: true }); } catch {} }, 30);
    }
    async function sendQuestion(questionInput, options = {}) {
      const question = String(questionInput || '').trim().replace(/\u0000/g, '');
      if (sending) return;
      if (navigator.onLine === false) { updateConnectivity(); return; }
      if (question.length < 2) return;
      if (options.retryOf) { const idx = state.messages.findIndex(m => m.id === options.retryOf); if (idx >= 0) state.messages.splice(idx, 1); }
      if (options.addUser !== false) state.messages.push({ id: localId(), role: 'user', content: question.slice(0, 1000) });
      const assistant = { id: localId(), role: 'assistant', content: '', pending: true, sources: [], feedback: 0, serverId: null, retryQuestion: question.slice(0, 1000) };
      state.messages.push(assistant);
      sending = true; updateComposer(); resetConfirm.hidden = true; renderAll();
      const row = messagesEl.querySelector(`.cs-row[data-id="${assistant.id}"]`);
      let retriedConversation = false;
      const fail = (code, message) => { assistant.pending = false; assistant.content = ''; assistant.error = { code: code || 'ERROR', message: message || 'Đã xảy ra lỗi. Vui lòng thử lại.' }; assistant.retryQuestion = question.slice(0, 1000); };
      try {
        while (true) {
          let res;
          try {
            const body = { message: question.slice(0, 1000), visitorId, pageUrl: location.href, stream: true };
            if (state.conversationId) body.conversationId = state.conversationId;
            if (state.token) body.token = state.token;
            res = await fetch(`${api}/chat`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          } catch { fail('NETWORK_ERROR', 'Không thể kết nối tới trợ lý. Vui lòng kiểm tra mạng và thử lại.'); break; }
          if (!res.ok) {
            let data = null; try { data = await res.json(); } catch {}
            const code = data?.code || `HTTP_${res.status}`;
            if (code === 'INVALID_CONVERSATION' && !retriedConversation) { retriedConversation = true; state.conversationId = null; state.token = null; persist(); continue; }
            fail(code, data?.error || 'Không thể gửi tin nhắn. Vui lòng thử lại.');
            break;
          }
          if (!res.body) { fail('STREAM_UNAVAILABLE', 'Trình duyệt không hỗ trợ phản hồi dạng stream. Vui lòng thử lại.'); break; }
          const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; let finished = false;
          const handleBlock = block => {
            let event = 'message'; const dataLines = [];
            for (const line of block.split('\n')) { if (line.startsWith('event:')) event = line.slice(6).trim(); else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart()); }
            if (!dataLines.length) return;
            let payload; try { payload = JSON.parse(dataLines.join('\n')); } catch { return; }
            if (event === 'start') {
              if (payload.conversationId) state.conversationId = String(payload.conversationId);
              if (payload.token) state.token = String(payload.token);
              if (Array.isArray(payload.sources)) assistant.sources = payload.sources;
              persist(); return;
            }
            if (event === 'delta' && typeof payload.text === 'string' && payload.text) {
              assistant.pending = false; assistant.content += payload.text; scheduleStreamRender(assistant, row); return;
            }
            if (event === 'done') {
              assistant.pending = false; assistant.serverId = payload.messageId || null; assistant.unanswered = Boolean(payload.unanswered);
              if (!assistant.content) assistant.content = cfg.fallbackMessage || 'Xin lỗi, tôi chưa thể trả lời lúc này.';
              persist(); return;
            }
            if (event === 'error') {
              assistant.pending = false; assistant.content = ''; assistant.error = { code: payload.code || 'AI_ERROR', message: payload.message || 'Trợ lý tạm thời chưa thể trả lời. Vui lòng thử lại.' }; assistant.retryQuestion = question.slice(0, 1000); persist();
            }
          };
          try {
            while (!finished && !assistant.error) {
              const chunk = await reader.read();
              if (chunk.done) { finished = true; buffer += decoder.decode(); } else { buffer += decoder.decode(chunk.value, { stream: true }); }
              buffer = buffer.replace(/\r\n/g, '\n');
              let boundary;
              while (!assistant.error && (boundary = buffer.indexOf('\n\n')) >= 0) { const block = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2); handleBlock(block); }
              if (assistant.error) { try { await reader.cancel(); } catch {} break; }
            }
            if (!assistant.error && buffer.trim()) handleBlock(buffer);
          } catch { if (!assistant.error) fail('STREAM_INTERRUPTED', 'Kết nối bị ngắt trước khi trợ lý trả lời xong. Vui lòng thử lại.'); }
          break;
        }
      } finally {
        if (assistant.pending && !assistant.error) fail('STREAM_INTERRUPTED', 'Kết nối bị ngắt trước khi trợ lý trả lời xong. Vui lòng thử lại.');
        if (assistant.error) assistant.content = '';
        sending = false; persist(); renderAll(); updateComposer(); scrollBottom();
        if (isOpen()) { try { input.focus({ preventScroll: true }); } catch {} }
      }
    }

    form.addEventListener('submit', event => { event.preventDefault(); const q = input.value.trim(); if (!q || sending) return; input.value = ''; updateComposer(); sendQuestion(q); });
    input.addEventListener('input', updateComposer);
    launcher.addEventListener('click', () => openChat('user'));
    root.querySelector('[data-close]').addEventListener('click', closeChat);
    resetBtn.addEventListener('click', () => { if (sending) return; resetConfirm.hidden = !resetConfirm.hidden; });
    root.querySelector('[data-reset-cancel]').addEventListener('click', () => { resetConfirm.hidden = true; });
    root.querySelector('[data-reset-confirm-btn]').addEventListener('click', resetConversation);
    root.querySelector('[data-close]').addEventListener('keydown', event => { if (event.key === 'Escape') closeChat(); });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && isOpen()) { if (!resetConfirm.hidden) { resetConfirm.hidden = true; return; } closeChat(); return; }
      if (event.key !== 'Tab' || !isOpen()) return;
      const focusable = [...windowEl.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), summary')].filter(el => !el.closest('[hidden]') && el.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    window.addEventListener('offline', updateConnectivity);
    window.addEventListener('online', updateConnectivity);
    renderAll(); updateConnectivity(); updateAutoTimer(); document.body.append(host);
    if (state.open) openChat('restore');
  }

  load();
})();

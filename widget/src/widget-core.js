import { escapeHtml, renderMarkdown } from '../../shared/markdown.js';
import { makeLeadSubmissionId, validateLeadValues } from '../../shared/lead-capture.js';

const ICONS = {
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  reset: '<path d="M4 4v6h6"/><path d="M5.5 15a7 7 0 1 0 .7-6.9L4 10"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 11"/>',
  chat: '<path d="M4 5h16v11H9l-5 4V5z"/><path d="M8 9.5h8M8 12.5h5"/>',
  copy: '<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  up: '<path d="M7 10v10H4V10h3zm0 0 4-7a2 2 0 0 1 3.6 1.2L14 9h4.2a2 2 0 0 1 1.9 2.6l-1.6 6A2 2 0 0 1 16.6 19H7"/>',
  down: '<path d="M17 14V4h3v10h-3zm0 0-4 7a2 2 0 0 1-3.6-1.2L10 15H5.8a2 2 0 0 1-1.9-2.6l1.6-6A2 2 0 0 1 7.4 5H17"/>',
  retry: '<path d="M4 4v6h6"/><path d="M5.5 15a7 7 0 1 0 .7-6.9L4 10"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.1.1l2-2A5 5 0 0 0 12 4.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 19.9l1.1-1.1"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  message: '<path d="M4 5h16v11H9l-5 4V5z"/><path d="M8 9h.01M12 9h.01M16 9h.01"/>',
  headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13" width="4" height="6" rx="1.5"/><rect x="17" y="13" width="4" height="6" rx="1.5"/><path d="M19 19a4 4 0 0 1-4 3h-3"/>',
  zalo: '<path d="M5 5h14v11H9l-4 3V5z"/><path d="M8 9h8M8 12h5"/>',
  messenger: '<path d="M12 3C6.5 3 2 7 2 12c0 2.8 1.4 5.3 3.8 7V22l3.5-2c.9.2 1.8.4 2.7.4 5.5 0 10-4 10-8.4S17.5 3 12 3z"/><path d="m7 14 4-4 2 2 4-4"/>',
  whatsapp: '<path d="M20 11.8a8 8 0 0 1-11.8 7L3 20l1.3-5A8 8 0 1 1 20 11.8z"/><path d="M8.5 8.5c0 4 3 6.5 6.8 7l1-1.8-2.3-1-1 1c-1.2-.6-2-1.5-2.6-2.8l1-.9-1-2.3-1.9 1z"/>',
  facebook: '<path d="M14 8h3V4h-3c-2.8 0-5 2.2-5 5v3H6v4h3v5h4v-5h3l1-4h-4V9c0-.6.4-1 1-1z"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".8" fill="currentColor" stroke="none"/>',
  telegram: '<path d="m21 3-3 18-6-5-4 3 1-6L20 5 7 10l-4-2z"/>',
  tiktok: '<path d="M14 3c.6 3 2.6 4.8 5 5v3c-2 .1-4-.5-5-1.5V15a6 6 0 1 1-6-6v3.2a2.8 2.8 0 1 0 2.8 2.8V3z"/>',
  x: '<path d="M5 4l14 16M19 4 5 20"/>',
  youtube: '<rect x="2.5" y="6" width="19" height="12" rx="4"/><path d="m10 9 5 3-5 3V9z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 4.5 6.5 4.5 9S15 17.8 12 21c-3-3.2-4.5-6.5-4.5-9S9 6.2 12 3z"/>',
  location: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/>'
  ,lead: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M16 11h6"/>'
  ,check: '<path d="M20 6 9 17l-5-5"/>'
};
const SHADOWS = { none: 'none', soft: '0 5px 18px rgba(15,23,42,.2),0 1px 4px rgba(15,23,42,.12)', medium: '0 10px 28px rgba(15,23,42,.26),0 2px 6px rgba(15,23,42,.15)', strong: '0 18px 44px rgba(15,23,42,.34),0 3px 9px rgba(15,23,42,.2)' };
const DEFAULT_LAUNCHER = { icon: 'phone', iconAssetId: null, openIcon: 'close', openAssetId: null, imageMode: 'icon_with_background', iconSize: 28, iconAlign: 'center', backgroundColor: '#16181d', backgroundOpacity: 1, hoverBackgroundColor: '#272b33', iconColor: '#ffffff', width: 64, height: 64, borderRadius: 9999, borderWidth: 0, borderColor: '#ffffff', shadow: 'soft', hoverEffect: 'scale', hoverScale: 1.04, clickAnimation: true, openEffect: 'scale', changeIconOnOpen: true, autoCollapse: true, autoCollapseDelayMs: 5000, zIndex: 2147483000, cornerDesktop: 'right', offsetDesktopX: 32, offsetDesktopY: 32, cornerMobile: 'right', offsetMobileX: 16, offsetMobileY: 16 };
const DEFAULT_CHANNEL_STYLE = { buttonSize: 56, borderRadius: 9999, fontSize: 13.5, fontWeight: 600, textColor: '#ffffff', backgroundColor: '#17191d', hoverBackgroundColor: '#2b3038', iconColor: '#ffffff', logoSize: 30, logoPadding: 8, labelPaddingX: 16, shadow: 'soft', hoverEffect: 'expand', gap: 12 };
const DEFAULT_ANIMATION = { enabled: true, durationMs: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };

const clampInt = (value, min, max, fallback) => { const n = Number(value); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback; };
const randomHex = bytes => { const a = new Uint8Array(bytes); if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(a); else for (let i = 0; i < bytes; i++) a[i] = Math.floor(Math.random() * 256); return Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); };
const localId = () => `m_${randomHex(8)}`;
const hexToRgba = (hex, opacity = 1) => { const value = String(hex || '#000000').replace('#', ''); const r = parseInt(value.slice(0, 2), 16), g = parseInt(value.slice(2, 4), 16), b = parseInt(value.slice(4, 6), 16); return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, Number(opacity)))})`; };
const icon = (name, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.link}</svg>`;

// Dùng chung @font-face cho widget thật và Live Preview để phép đo/nhãn pill không lệch font.
export function contactFontFaces(apiBase) {
  const base = String(apiBase || '').replace(/\/+$/, '');
  const latinRange = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
  const vietnameseRange = 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';
  return `@font-face{font-family:'CSInter';src:url('${base}/fonts/inter-latin.woff2') format('woff2');font-weight:100 900;font-style:normal;font-display:swap;unicode-range:${latinRange};}@font-face{font-family:'CSInter';src:url('${base}/fonts/inter-vietnamese.woff2') format('woff2');font-weight:100 900;font-style:normal;font-display:swap;unicode-range:${vietnameseRange};}`;
}
// @font-face trong Shadow DOM không được Chromium nạp ổn định; đăng ký ở document head
// để font thật sự tải (self-host) và Live Preview đo nhãn pill cùng một font với website.
export function ensureContactFontFaces(doc, apiBase) {
  if (!doc?.head) return;
  const id = 'chat-studio-font-faces';
  if (doc.getElementById(id)) return;
  const style = doc.createElement('style');
  style.id = id;
  style.textContent = contactFontFaces(apiBase);
  doc.head.append(style);
}

export function inBusinessHours(hours, date = new Date()) {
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

export function urlMatches(pattern, loc) {
  const value = String(pattern || '').trim(); if (!value) return false;
  let target;
  if (/^https?:\/\//i.test(value)) target = loc.href;
  else if (value.startsWith('/')) target = loc.pathname + loc.search;
  else target = loc.host + loc.pathname + loc.search;
  const escaped = value.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  try { return new RegExp(`^${escaped}$`).test(target); } catch { return false; }
}
export function allowedByDisplayRules(cfg, loc = location, width = window.innerWidth) {
  const rules = cfg.displayRules || {};
  const device = width <= 767 ? 'mobile' : 'desktop';
  const devices = Array.isArray(rules.devices) && rules.devices.length ? rules.devices : ['desktop', 'mobile'];
  if (!devices.includes(device)) return false;
  const urls = Array.isArray(rules.urls) ? rules.urls : [];
  if (rules.urlMode === 'include' && !urls.some(pattern => urlMatches(pattern, loc))) return false;
  if (rules.urlMode === 'exclude' && urls.some(pattern => urlMatches(pattern, loc))) return false;
  if (rules.onlyBusinessHours && cfg.businessHours?.enabled && !inBusinessHours(cfg.businessHours)) return false;
  return true;
}

export function mountContactWidget(rawCfg, options) {
  const { apiBase, host, cssText, fontFaces = '', preview = false, previewCompact = null, onEvent = null, previewLeadOpen = false } = options;
  if (!host) throw new Error('Thiếu host cho widget.');
  const cfg = { ...rawCfg };
  const cw = cfg.contactWidget || {};
  const mode = ['multi_channel', 'ai_chat', 'contact_only'].includes(cw.mode) ? cw.mode : 'ai_chat';
  const launcherCfg = { ...DEFAULT_LAUNCHER, ...(cw.launcher || {}) };
  const defaults = { ...DEFAULT_CHANNEL_STYLE, ...(cw.channelDefaults || {}) };
  const animation = { ...DEFAULT_ANIMATION, ...(cw.animation || {}) };
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const motionEnabled = animation.enabled && !reduceMotion;
  const resolveAsset = value => { if (!value || typeof value !== 'string') return ''; try { const u = new URL(value, apiBase + '/'); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
  const safeHttpUrl = value => { try { const u = new URL(value, location.href); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
  const safeHref = value => { try { const u = new URL(value, location.href); if (['http:', 'https:'].includes(u.protocol)) return !u.username && !u.password ? u.href : ''; if (u.protocol === 'tel:' || u.protocol === 'mailto:') return u.href; return ['whatsapp:', 'zalo:', 'fb-messenger:', 'tg:', 'sms:', 'viber:', 'line:', 'weixin:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
  const avatarUrl = resolveAsset(cfg.assets?.avatar || cfg.assets?.logo);
  const initial = (String(cfg.title || 'A').trim()[0] || 'A').toUpperCase();
  const channelsAll = (cw.channels || []).map(channel => ({ ...channel, style: { ...defaults, ...(channel.style || {}) } }));
  const hasAi = mode !== 'contact_only' && (mode === 'ai_chat' || channelsAll.some(ch => ch.enabled && ch.action?.type === 'ai_chat'));
  const leadCfg = hasAi && cfg.leadCapture?.enabled ? cfg.leadCapture : null;

  let compact = previewCompact !== null ? previewCompact === 'mobile' : window.innerWidth <= 767;
  let device = compact ? 'mobile' : 'desktop';
  const visibleChannels = () => channelsAll.filter(ch => {
    if (!ch.enabled || ch.visibility?.[device] === false) return false;
    if (ch.action?.type === 'ai_chat') return hasAi;
    return Boolean(safeHref(ch.action?.url));
  });

  const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${fontFaces}${cssText}</style>`;
  const root = document.createElement('div'); root.className = 'cs-root';
  root.dataset.open = 'false'; root.dataset.menu = 'false'; root.dataset.compact = String(compact); root.dataset.position = launcherCfg.cornerDesktop;
  root.style.setProperty('--cs-primary', cfg.primaryColor || '#1f4ed8');
  root.style.setProperty('--cs-bg', cfg.backgroundColor || '#ffffff');
  root.style.setProperty('--cs-text', cfg.textColor || '#17191d');
  root.style.setProperty('--cs-radius', `${clampInt(cfg.borderRadius, 0, 24, 10)}px`);
  root.style.setProperty('--cs-width', `${clampInt(cfg.width, 320, 460, 380)}px`);
  root.style.setProperty('--cs-height', `${clampInt(cfg.height, 460, 760, 600)}px`);
  root.style.setProperty('--cs-font', cfg.font === 'serif' ? 'Georgia, "Times New Roman", serif' : cfg.font === 'system' ? '"Segoe UI", system-ui, sans-serif' : '"CSInter", "Inter Variable", Inter, "Segoe UI", system-ui, sans-serif');
  root.style.setProperty('--cs-dur', `${motionEnabled ? animation.durationMs : 0}ms`); root.style.setProperty('--cs-ease', animation.easing);
  root.style.setProperty('--cs-gap', `${clampInt(defaults.gap, 2, 40, 12)}px`);
  root.style.setProperty('--cs-launcher-w', `${clampInt(launcherCfg.width, 36, 104, 64)}px`); root.style.setProperty('--cs-launcher-h', `${clampInt(launcherCfg.height, 36, 104, 64)}px`);
  root.style.setProperty('--cs-launcher-radius', `${clampInt(launcherCfg.borderRadius, 0, 9999, 9999)}px`);
  root.style.setProperty('--cs-launcher-icon-size', `${clampInt(launcherCfg.iconSize, 14, 52, 28)}px`); root.style.setProperty('--cs-launcher-icon-color', launcherCfg.iconColor || '#ffffff');
  root.style.setProperty('--cs-launcher-border-w', `${clampInt(launcherCfg.borderWidth, 0, 10, 0)}px`); root.style.setProperty('--cs-launcher-border-color', launcherCfg.borderColor || '#ffffff');
  root.style.setProperty('--cs-hover-scale', String(Number(launcherCfg.hoverScale) || 1.04));
  root.dataset.hoverEffect = launcherCfg.hoverEffect || 'scale'; root.dataset.clickAnimation = String(launcherCfg.clickAnimation !== false);
  root.dataset.openEffect = launcherCfg.openEffect || 'scale'; root.dataset.motion = motionEnabled ? 'on' : 'off';
  root.dataset.mobileMode = 'icon_only';
  root.style.setProperty('--cs-channel-gap', `${clampInt(defaults.gap, 2, 40, 12)}px`);

  const content = `
    <button type="button" class="cs-launcher" data-launcher aria-expanded="false"></button>
    <div class="cs-channel-list" data-channel-list role="menu" aria-label="Kênh liên hệ"></div>
    ${hasAi ? `<section class="cs-window" role="dialog" aria-label="${escapeHtml(cfg.title || 'Trợ lý tư vấn')}" aria-hidden="true">
      <header class="cs-header">
        <span class="cs-avatar" data-avatar></span>
        <div class="cs-headtext"><div class="cs-title"></div><div class="cs-subtitle"></div></div>
        <div class="cs-head-actions"><button type="button" class="cs-header-btn" data-reset aria-label="Bắt đầu cuộc trò chuyện mới" title="Cuộc trò chuyện mới">${icon('reset', 17)}</button><button type="button" class="cs-header-btn" data-close aria-label="Đóng trò chuyện" title="Đóng">${icon('close', 18)}</button></div>
      </header>
      <div class="cs-offline" data-offline hidden></div>
      ${leadCfg ? '<section class="cs-lead-panel" data-lead-panel hidden aria-label="Biểu mẫu để lại thông tin"></section>' : ''}
      <div class="cs-messages" data-messages role="log" aria-live="polite" aria-relevant="additions text" aria-label="Nội dung trò chuyện"></div>
      <footer class="cs-footer">
        <div class="cs-local-notice" data-notice hidden role="status"></div>
        ${leadCfg ? `<div class="cs-lead-launcher" data-lead-launcher><button type="button" class="cs-lead-trigger" data-lead-open aria-haspopup="dialog" aria-expanded="false">${icon('lead', 14)}<span>${escapeHtml(leadCfg.buttonText || 'Để lại thông tin tư vấn')}</span></button></div>` : ''}
        <div class="cs-reset-confirm" data-reset-confirm hidden><span>Bắt đầu cuộc trò chuyện mới?</span><div><button type="button" class="cs-confirm-btn" data-reset-cancel>Hủy</button><button type="button" class="cs-confirm-btn primary" data-reset-confirm-btn>Bắt đầu lại</button></div></div>
        <form class="cs-form" data-form novalidate><input class="cs-input" data-input type="text" maxlength="1000" autocomplete="off" placeholder="${escapeHtml(cfg.placeholder || 'Nhập tin nhắn...')}" aria-label="Nhập tin nhắn" /><button class="cs-send" data-send type="submit" aria-label="Gửi tin nhắn" disabled>${icon('send', 18)}</button></form>
        ${cfg.showBranding ? '<div class="cs-branding">Được vận hành bởi Chat Studio</div>' : ''}
      </footer>
    </section>` : ''}`;
  root.innerHTML = content;
  shadow.append(root);
  if (!preview) host.style.setProperty('z-index', String(clampInt(launcherCfg.zIndex, 1, 2147483647, 2147483000)), 'important');
  else host.style.setProperty('z-index', '5');

  const launcher = root.querySelector('[data-launcher]');
  const channelListEl = root.querySelector('[data-channel-list]');
  const windowEl = root.querySelector('.cs-window');
  const messagesEl = root.querySelector('[data-messages]');
  const offlineEl = root.querySelector('[data-offline]');
  const noticeEl = root.querySelector('[data-notice]');
  const footerEl = root.querySelector('.cs-footer');
  const leadPanelEl = root.querySelector('[data-lead-panel]');
  const leadLauncherEl = root.querySelector('[data-lead-launcher]');
  const leadOpenBtn = root.querySelector('[data-lead-open]');
  const input = root.querySelector('[data-input]');
  const sendBtn = root.querySelector('[data-send]');
  const form = root.querySelector('[data-form]');
  const resetBtn = root.querySelector('[data-reset]');
  const resetConfirm = root.querySelector('[data-reset-confirm]');
  const titleEl = root.querySelector('.cs-title'); if (titleEl) titleEl.textContent = String(cfg.title || 'Trợ lý tư vấn').slice(0, 80);
  const subtitleEl = root.querySelector('.cs-subtitle'); if (subtitleEl) subtitleEl.textContent = String(cfg.subtitle || '').slice(0, 120);
  const avatarEl = root.querySelector('[data-avatar]');
  if (avatarEl) { if (avatarUrl) { const img = document.createElement('img'); img.src = avatarUrl; img.alt = ''; avatarEl.append(img); } else avatarEl.textContent = initial; }

  let visitorId = '';
  if (!preview) {
    try { visitorId = localStorage.getItem(`cs_visitor_${options.widgetId}`) || ''; } catch {}
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(visitorId)) { visitorId = `v_${randomHex(16)}`; try { localStorage.setItem(`cs_visitor_${options.widgetId}`, visitorId); } catch {} }
  }
  const sessionKey = `cs_chat_${options.widgetId}`;
  let saved = null;
  if (!preview) { try { saved = JSON.parse(sessionStorage.getItem(sessionKey) || 'null'); } catch {} }
  const restoredMessages = !preview && Array.isArray(saved?.messages) ? saved.messages.filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string').slice(-80).map(m => {
    if (m.role === 'assistant' && m.pending) return { ...m, pending: false, content: '', error: { code: 'STREAM_INTERRUPTED', message: 'Kết nối bị ngắt trước khi trợ lý trả lời xong. Bạn có thể thử lại.' }, retryQuestion: m.retryQuestion || '' };
    return m;
  }) : [];
  const state = { conversationId: typeof saved?.conversationId === 'string' ? saved.conversationId : null, token: typeof saved?.token === 'string' ? saved.token : null, messages: restoredMessages, open: Boolean(saved?.open), autoOpened: Boolean(saved?.autoOpened), menuOpen: false, feedbackBusy: false };
  const leadState = { open: false, values: {}, consent: false, submissionId: null, errors: {}, error: '', sending: false, success: false, successMessage: '' };
  if (leadCfg) {
    for (const field of leadCfg.fields || []) {
      const savedValue = saved?.lead?.values?.[field.id];
      if (Array.isArray(savedValue) && field.type === 'checkbox') leadState.values[field.id] = savedValue.filter(value => typeof value === 'string').slice(0, 40);
      else if (typeof savedValue === 'string') leadState.values[field.id] = savedValue.slice(0, 5000);
    }
    if (typeof saved?.lead?.submissionId === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(saved.lead.submissionId)) leadState.submissionId = saved.lead.submissionId;
  }
  let sending = false, autoTimer = null, collapseTimer = null, noticeTimer = null, framePending = null, destroyed = false;

  function persist() { if (preview) return; try { sessionStorage.setItem(sessionKey, JSON.stringify({ conversationId: state.conversationId, token: state.token, messages: state.messages.slice(-80), open: state.open, autoOpened: state.autoOpened, lead: leadCfg ? { values: leadState.values, submissionId: leadState.submissionId } : undefined })); } catch {} }
  function emit(event, extra = {}) {
    if (preview) return;
    try {
      if (typeof onEvent === 'function') onEvent(event, {
        device, visitorId, pageUrl: location.href,
        ...(state.conversationId ? { conversationId: state.conversationId } : {}),
        ...(state.token ? { token: state.token } : {}),
        ...extra
      });
    } catch {}
  }
  function showNotice(text) { if (!noticeEl) return; noticeEl.textContent = text; noticeEl.hidden = false; if (noticeTimer) clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { noticeEl.hidden = true; }, 2600); }
  function scrollBottom() { requestAnimationFrame(() => { if (messagesEl) messagesEl.scrollTop = messagesEl.scrollHeight; }); }
  function isChatOpen() { return root.dataset.open === 'true'; }
  function isMenuOpen() { return root.dataset.menu === 'true'; }
  function effectiveMode() { return launcherCfg.imageMode !== 'icon_with_background' && launcherCfg.iconAssetId ? launcherCfg.imageMode : 'icon_with_background'; }
  function launcherCss(openForIcon = false) {
    const bg = hexToRgba(launcherCfg.backgroundColor, launcherCfg.backgroundOpacity);
    const hoverBg = hexToRgba(launcherCfg.hoverBackgroundColor, launcherCfg.backgroundOpacity);
    const imageMode = launcherCfg.imageMode !== 'icon_with_background' && launcherCfg.iconAssetId ? launcherCfg.imageMode : 'icon_with_background';
    root.style.setProperty('--cs-launcher-bg', bg); root.style.setProperty('--cs-launcher-hover-bg', hoverBg);
    root.style.setProperty('--cs-launcher-shadow', SHADOWS[launcherCfg.shadow] || SHADOWS.soft);
    root.style.setProperty('--cs-launcher-image-mode', imageMode);
    root.style.setProperty('--cs-launcher-image', `url("${(resolveAsset(launcherCfg.iconUrl) || '').replace(/"/g, '%22')}")`);
    root.style.setProperty('--cs-launcher-open-image', `url("${(resolveAsset(launcherCfg.openIconUrl) || '').replace(/"/g, '%22')}")`);
    root.dataset.launcherImage = imageMode;
    root.dataset.launcherIconAlign = launcherCfg.iconAlign || 'center';
    root.dataset.launcherIconColor = launcherCfg.iconColor || '#ffffff';
    root.style.setProperty('--cs-launcher-icon-color', launcherCfg.iconColor || '#ffffff');
  }
  function renderLauncherVisual() {
    const menuOpen = isMenuOpen();
    const useOpen = menuOpen && launcherCfg.changeIconOnOpen;
    const openAsset = resolveAsset(launcherCfg.openIconUrl || '');
    const defaultAsset = resolveAsset(launcherCfg.iconUrl || '');
    const imageMode = !useOpen && launcherCfg.imageMode !== 'icon_with_background' && launcherCfg.iconAssetId ? launcherCfg.imageMode : 'icon_with_background';
    root.dataset.launcherImage = imageMode;
    root.dataset.launcherIconAlign = launcherCfg.iconAlign || 'center';
    root.style.setProperty('--cs-launcher-shadow', SHADOWS[launcherCfg.shadow] || SHADOWS.soft);
    root.style.setProperty('--cs-launcher-bg', hexToRgba(launcherCfg.backgroundColor, launcherCfg.backgroundOpacity));
    root.style.setProperty('--cs-launcher-hover-bg', hexToRgba(launcherCfg.hoverBackgroundColor, launcherCfg.backgroundOpacity));
    if (imageMode === 'full_image') { launcher.innerHTML = ''; }
    else if (useOpen) {
      launcher.innerHTML = openAsset ? `<img class="cs-launcher-icon-img" alt="" src="${escapeHtml(openAsset)}">` : icon(launcherCfg.openIcon || 'close', clampInt(launcherCfg.iconSize, 14, 52, 28));
    } else if (defaultAsset) launcher.innerHTML = `<img class="cs-launcher-icon-img" alt="" src="${escapeHtml(defaultAsset)}">`;
    else launcher.innerHTML = icon(launcherCfg.icon || 'phone', clampInt(launcherCfg.iconSize, 14, 52, 28));
    launcher.setAttribute('aria-label', mode === 'ai_chat' ? `Mở trò chuyện với ${cfg.title || 'Trợ lý'}` : (menuOpen ? 'Đóng danh sách kênh liên hệ' : 'Mở danh sách kênh liên hệ'));
    launcher.setAttribute('aria-expanded', String(menuOpen));
  }
  function applyViewport() {
    const nextCompact = previewCompact !== null ? previewCompact === 'mobile' : window.innerWidth <= 767;
    const changed = nextCompact !== compact;
    compact = nextCompact; device = compact ? 'mobile' : 'desktop';
    root.dataset.compact = String(compact); root.dataset.mobileMode = 'icon_only';
    root.dataset.position = compact ? launcherCfg.cornerMobile : launcherCfg.cornerDesktop;
    root.style.setProperty('--cs-offset-x', `${clampInt(compact ? launcherCfg.offsetMobileX : launcherCfg.offsetDesktopX, 0, 200, compact ? 16 : 32)}px`);
    root.style.setProperty('--cs-offset-y', `${clampInt(compact ? launcherCfg.offsetMobileY : launcherCfg.offsetDesktopY, 0, 200, compact ? 16 : 32)}px`);
    const viewportW = preview ? Math.max(280, host.clientWidth || window.innerWidth) : window.innerWidth;
    const viewportH = preview ? Math.max(360, host.clientHeight || window.innerHeight) : window.innerHeight;
    root.style.setProperty('--cs-viewport-width', `${viewportW}px`);
    root.style.setProperty('--cs-viewport-height', `${viewportH}px`);
    if (changed) { closeMenu(false); buildChannelList(); }
  }
  function getChannels() { return mode === 'ai_chat' ? [] : visibleChannels(); }
  function channelClick(channel) {
    if (channel.action?.type === 'ai_chat') {
      emit('contact_click', { channelId: channel.id, channelName: channel.name || channel.label, label: channel.label || channel.name, actionType: 'ai_chat', channelType: 'ai_chat' });
      closeMenu(false); openChat('channel'); return;
    }
    emit('contact_click', { channelId: channel.id, channelName: channel.name || channel.label, label: channel.label || channel.name, actionType: channel.action?.type || '', channelType: channel.action?.type || '' });
  }
  function buildChannelList() {
    channelListEl.replaceChildren(); const channels = getChannels();
    root.dataset.channelCount = String(channels.length);
    channels.forEach((channel, index) => {
      const isAi = channel.action?.type === 'ai_chat'; const href = isAi ? '' : safeHref(channel.action?.url);
      if (!isAi && !href) return;
      const el = document.createElement(isAi ? 'button' : 'a');
      if (isAi) el.type = 'button'; else { el.href = href; el.rel = 'noopener noreferrer'; if (channel.action?.openInNewTab !== false && /^https?:/i.test(href)) el.target = '_blank'; }
      el.className = 'cs-channel-btn'; el.dataset.channelId = channel.id; el.dataset.iconMode = channel.icon?.mode || 'with_background'; el.setAttribute('role', 'menuitem');
      el.title = channel.label || channel.name || 'Liên hệ';
      el.setAttribute('aria-label', channel.label || channel.name || 'Liên hệ');
      const style = channel.style || {};
      const bg = style.backgroundColor || defaults.backgroundColor, hoverBg = style.hoverBackgroundColor || defaults.hoverBackgroundColor;
      el.style.setProperty('--ch-bg', bg); el.style.setProperty('--ch-hover-bg', hoverBg); el.style.setProperty('--ch-text', style.textColor || defaults.textColor);
      el.style.setProperty('--ch-icon-color', style.iconColor || style.textColor || defaults.iconColor);
      el.style.setProperty('--ch-size', `${clampInt(style.buttonSize, 32, 96, 56)}px`); el.style.setProperty('--ch-radius', `${clampInt(style.borderRadius, 0, 9999, 9999)}px`);
      el.style.setProperty('--ch-font-size', `${Number(style.fontSize) || 13.5}px`); el.style.setProperty('--ch-weight', String(clampInt(style.fontWeight, 400, 800, 600)));
      el.style.setProperty('--ch-logo-size', `${clampInt(channel.icon?.size ?? style.logoSize, 12, 64, 30)}px`); el.style.setProperty('--ch-logo-padding', `${clampInt(channel.icon?.padding ?? style.logoPadding, 0, 28, 8)}px`);
      el.style.setProperty('--ch-label-pad-x', `${clampInt(style.labelPaddingX, 4, 48, 16)}px`);
      el.style.setProperty('--ch-shadow', SHADOWS[style.shadow] || SHADOWS.soft); el.dataset.hoverEffect = style.hoverEffect || 'expand';
      const iconUrl = resolveAsset(channel.icon?.url || '');
      if (iconUrl) {
        const cssUrl = `url("${iconUrl.replace(/"/g, '%22')}")`;
        el.style.setProperty('--ch-image', cssUrl); el.style.setProperty('--ch-icon-url', cssUrl);
      }
      const iconWrap = document.createElement('span'); iconWrap.className = 'cs-channel-icon';
      if (iconUrl && channel.icon?.colorMode === 'monochrome') {
        const mask = document.createElement('span'); mask.className = 'cs-channel-icon-mask'; mask.setAttribute('aria-hidden', 'true'); iconWrap.append(mask);
      } else if (iconUrl) {
        const img = document.createElement('img'); img.src = iconUrl; img.alt = ''; img.draggable = false; img.decoding = 'async'; iconWrap.append(img);
      } else iconWrap.innerHTML = icon(channel.icon?.icon || 'link', clampInt(channel.icon?.size ?? style.logoSize, 12, 64, 30));
      const label = document.createElement('span'); label.className = 'cs-channel-label'; label.textContent = String(channel.label || channel.name || 'Liên hệ').slice(0, 120);
      el.append(iconWrap, label);
      // Thứ tự animation từ dưới lên: kênh cuối (gần launcher nhất) xuất hiện trước.
      el.style.setProperty('--ch-delay', `${(motionEnabled ? Math.max(0, channels.length - 1 - index) * 35 : 0)}ms`);
      el.addEventListener('click', event => {
        if (preview) { event.preventDefault(); channelClick(channel); return; }
        channelClick(channel);
      });
      channelListEl.append(el);
    });
  }
  function updateAutoTimer() {
    if (preview) return;
    const seconds = clampInt(cfg.displayRules?.autoOpenSeconds, 0, 120, 0);
    if (state.open || state.autoOpened || seconds <= 0) return;
    autoTimer = setTimeout(() => {
      if (state.open || state.autoOpened) return;
      state.autoOpened = true; persist(); emit('auto_open', { seconds });
      if (mode === 'ai_chat') openChat('auto'); else openMenu('auto');
    }, seconds * 1000);
  }
  function scheduleAutoCollapse() {
    if (collapseTimer) { clearTimeout(collapseTimer); collapseTimer = null; }
    if (preview || !launcherCfg.autoCollapse || !isMenuOpen()) return;
    collapseTimer = setTimeout(() => { if (isMenuOpen()) closeMenu(false); }, clampInt(launcherCfg.autoCollapseDelayMs, 1000, 60000, 5000));
  }
  function openMenu(source = 'user') {
    if (mode === 'ai_chat' || isChatOpen()) return;
    if (!getChannels().length) return;
    if (source === 'user') { state.autoOpened = true; if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } }
    if (isMenuOpen()) return;
    state.menuOpen = true; root.dataset.menu = 'true'; renderLauncherVisual(); emit('contact_menu_open'); scheduleAutoCollapse();
  }
  function closeMenu(restoreFocus = false) {
    if (collapseTimer) { clearTimeout(collapseTimer); collapseTimer = null; }
    if (root.dataset.menu !== 'true') return;
    state.menuOpen = false; root.dataset.menu = 'false'; renderLauncherVisual();
    if (restoreFocus) { try { launcher.focus({ preventScroll: true }); } catch {} }
  }
  function openChat(source = 'user') {
    if (!hasAi || !windowEl) return;
    if (source === 'user') { state.autoOpened = true; if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } }
    closeMenu(false);
    if (root.dataset.open === 'true') return;
    state.open = true; root.dataset.open = 'true'; windowEl.setAttribute('aria-hidden', 'false'); windowEl.style.pointerEvents = 'auto'; persist();
    if (source !== 'auto') setTimeout(() => { try { input?.focus({ preventScroll: true }); } catch { input?.focus?.(); } }, 60);
    if (!['restore'].includes(source)) { emit('ai_chat_open'); if (source === 'user' && mode === 'ai_chat') { /* ai_chat_open là sự kiện chính */ } }
    renderLauncherVisual();
  }
  function closeChat() {
    if (!hasAi || !windowEl || !isChatOpen()) return;
    if (leadState.sending) return;
    if (leadState.open) closeLeadForm({ focus: false });
    state.open = false; root.dataset.open = 'false'; windowEl.setAttribute('aria-hidden', 'true'); windowEl.style.pointerEvents = ''; resetConfirm && (resetConfirm.hidden = true); persist();
    try { launcher.focus({ preventScroll: true }); } catch {}
  }
  function fillAvatar(el) { el.replaceChildren(); if (avatarUrl) { const img = document.createElement('img'); img.src = avatarUrl; img.alt = ''; el.append(img); } else el.textContent = initial; }
  function createAvatar() { const el = document.createElement('span'); el.className = 'cs-msg-avatar'; fillAvatar(el); return el; }
  function externalChannels() { return visibleChannels().filter(channel => channel.action?.type !== 'ai_chat' && safeHref(channel.action?.url)); }
  function makeChannelLink(channel) {
    const href = safeHref(channel.action?.url); if (!href) return null;
    const a = document.createElement('a'); a.className = 'cs-channel'; a.href = href; a.rel = 'noopener noreferrer'; if (/^https?:/i.test(href)) a.target = '_blank';
    const iconUrl = resolveAsset(channel.icon?.url || ''); if (iconUrl) { const img = document.createElement('img'); img.src = iconUrl; img.alt = ''; a.append(img); } else { const holder = document.createElement('span'); holder.innerHTML = icon(channel.icon?.icon || 'link', 15); a.append(holder.firstElementChild || holder); }
    const label = document.createElement('span'); label.textContent = String(channel.label || 'Liên hệ').slice(0, 80); a.append(label);
    a.addEventListener('click', event => { if (preview) event.preventDefault(); channelClick(channel); });
    return a;
  }
  function makeWelcome() {
    const intro = document.createElement('div'); intro.className = 'cs-intro';
    if (cfg.welcomeMessage) { const row = document.createElement('div'); row.className = 'cs-row assistant'; row.append(createAvatar()); const stack = document.createElement('div'); stack.className = 'cs-msg-stack'; const bubble = document.createElement('div'); bubble.className = 'cs-bubble'; bubble.innerHTML = renderMarkdown(String(cfg.welcomeMessage)); stack.append(bubble); row.append(stack); intro.append(row); }
    if (cfg.suggestedQuestions?.length) { const block = document.createElement('div'); block.className = 'cs-suggestion-block'; const label = document.createElement('div'); label.className = 'cs-suggestions-label'; label.textContent = 'Bạn có thể hỏi'; block.append(label); for (const question of cfg.suggestedQuestions.slice(0, 6)) { const b = document.createElement('button'); b.type = 'button'; b.className = 'cs-chip'; b.textContent = String(question).slice(0, 120); b.addEventListener('click', () => sendQuestion(question)); block.append(b); } intro.append(block); }
    if (cfg.quickReplies?.length) { const block = document.createElement('div'); block.className = 'cs-suggestion-block'; const label = document.createElement('div'); label.className = 'cs-suggestions-label'; label.textContent = 'Trả lời nhanh'; block.append(label); for (const reply of cfg.quickReplies.slice(0, 8)) { const labelText = String(reply.label || '').trim().slice(0, 60); if (!labelText) continue; const url = safeHttpUrl(reply.url); if (url) { const a = document.createElement('a'); a.className = 'cs-chip reply'; a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = labelText; block.append(a); } else { const text = String(reply.reply || reply.label || '').trim().slice(0, 500); if (!text) continue; const b = document.createElement('button'); b.type = 'button'; b.className = 'cs-chip reply'; b.textContent = labelText; b.addEventListener('click', () => sendQuestion(text)); block.append(b); } } if (block.childElementCount > 1) intro.append(block); }
    const extras = externalChannels(); if (extras.length) { const block = document.createElement('div'); block.className = 'cs-channel-block'; const label = document.createElement('div'); label.className = 'cs-suggestions-label'; label.textContent = 'Cần trao đổi với nhân viên?'; block.append(label); for (const channel of extras) { const a = makeChannelLink(channel); if (a) block.append(a); } if (block.childElementCount > 1) intro.append(block); }
    return intro;
  }
  function createSources(sourceList) { const seen = new Set(); const sources = (sourceList || []).filter(source => { const key = `${source.title || ''}|${source.url || ''}`; if (seen.has(key)) return false; seen.add(key); return true; }); const details = document.createElement('details'); details.className = 'cs-sources'; const summary = document.createElement('summary'); summary.textContent = `Nguồn tham khảo (${sources.length})`; details.append(summary); for (const source of sources.slice(0, 5)) { const url = safeHttpUrl(source.url); const el = document.createElement(url ? 'a' : 'span'); if (url) { el.href = url; el.target = '_blank'; el.rel = 'noopener noreferrer'; } el.textContent = String(source.title || 'Nguồn kiến thức').slice(0, 160); details.append(el); } return details; }
  function createFallbackChannels() { const extras = externalChannels(); if (!extras.length) return null; const block = document.createElement('div'); block.className = 'cs-channel-block'; for (const channel of extras) { const a = makeChannelLink(channel); if (a) block.append(a); } return block.childElementCount ? block : null; }
  async function copyResponse(text) { try { if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text); else { const area = document.createElement('textarea'); area.value = text; area.style.cssText = 'position:fixed;opacity:0;pointer-events:none'; document.body.append(area); area.select(); const ok = document.execCommand('copy'); area.remove(); if (!ok) throw new Error('copy_failed'); } showNotice('Đã sao chép câu trả lời.'); } catch { showNotice('Không thể sao chép. Hãy chọn nội dung và sao chép thủ công.'); } }
  async function rateMessage(msg, rating, btnUp, btnDown) {
    if (preview || !msg.serverId || !state.conversationId || !state.token || state.feedbackBusy) return;
    state.feedbackBusy = true;
    try { const res = await fetch(`${apiBase}/api/public/widget/${encodeURIComponent(options.widgetId)}/feedback`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversationId: state.conversationId, token: state.token, messageId: msg.serverId, rating }) }); if (!res.ok) throw new Error('feedback_failed'); msg.feedback = rating; persist(); btnUp.classList.toggle('active', rating === 1); btnDown.classList.toggle('active', rating === -1); btnUp.setAttribute('aria-pressed', String(rating === 1)); btnDown.setAttribute('aria-pressed', String(rating === -1)); showNotice(rating === 1 ? 'Cảm ơn phản hồi của bạn.' : 'Cảm ơn phản hồi. Chúng tôi sẽ ghi nhận để cải thiện hỗ trợ.'); }
    catch { showNotice('Không thể gửi đánh giá lúc này. Vui lòng thử lại.'); }
    finally { state.feedbackBusy = false; }
  }
  function createMessageNode(msg) {
    const row = document.createElement('div'); row.className = `cs-row ${msg.role === 'assistant' ? 'assistant' : 'user'}`; row.dataset.id = msg.id;
    if (msg.role === 'user') { const bubble = document.createElement('div'); bubble.className = 'cs-bubble'; bubble.textContent = msg.content; row.append(bubble); return row; }
    row.append(createAvatar()); const stack = document.createElement('div'); stack.className = 'cs-msg-stack'; const bubble = document.createElement('div'); bubble.className = 'cs-bubble'; bubble.dataset.bubble = ''; stack.append(bubble); row.append(stack);
    if (msg.pending) { bubble.innerHTML = '<span class="cs-typing" role="status" aria-label="Đang soạn trả lời"><i></i><i></i><i></i></span>'; return row; }
    if (msg.error) { bubble.classList.add('cs-error-bubble'); const strong = document.createElement('strong'); strong.textContent = msg.error.code === 'AI_NOT_CONFIGURED' ? 'Trợ lý chưa được cấu hình' : 'Chưa thể trả lời'; const text = document.createElement('span'); text.textContent = msg.error.message || 'Đã xảy ra lỗi. Vui lòng thử lại.'; bubble.append(strong, text); if (msg.retryQuestion) { const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'cs-retry'; retry.innerHTML = `${icon('retry', 13)}<span>Thử lại</span>`; retry.addEventListener('click', () => { if (!sending) sendQuestion(msg.retryQuestion, { addUser: false, retryOf: msg.id }); }); bubble.append(document.createElement('br'), retry); } return row; }
    bubble.innerHTML = renderMarkdown(msg.content || ''); if (cfg.showSources !== false && msg.sources?.length) stack.append(createSources(msg.sources)); if (msg.unanswered) { const fallback = createFallbackChannels(); if (fallback) stack.append(fallback); }
    const tools = document.createElement('div'); tools.className = 'cs-tools';
    if (msg.content) { const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'cs-tool'; copy.setAttribute('aria-label', 'Sao chép câu trả lời'); copy.title = 'Sao chép câu trả lời'; copy.innerHTML = icon('copy', 14); copy.addEventListener('click', () => copyResponse(msg.content)); tools.append(copy); const up = document.createElement('button'); up.type = 'button'; up.className = `cs-tool${msg.feedback === 1 ? ' active' : ''}`; up.setAttribute('aria-label', 'Phản hồi hữu ích'); up.setAttribute('aria-pressed', String(msg.feedback === 1)); up.title = 'Hữu ích'; up.innerHTML = icon('up', 14); const down = document.createElement('button'); down.type = 'button'; down.className = `cs-tool${msg.feedback === -1 ? ' active' : ''}`; down.setAttribute('aria-label', 'Phản hồi chưa hữu ích'); down.setAttribute('aria-pressed', String(msg.feedback === -1)); down.title = 'Chưa hữu ích'; down.innerHTML = icon('down', 14); up.disabled = !msg.serverId || preview; down.disabled = !msg.serverId || preview; up.style.opacity = msg.serverId && !preview ? '1' : '.45'; down.style.opacity = msg.serverId && !preview ? '1' : '.45'; up.addEventListener('click', () => rateMessage(msg, 1, up, down)); down.addEventListener('click', () => rateMessage(msg, -1, up, down)); tools.append(up, down); }
    if (tools.childElementCount) stack.append(tools); return row;
  }
  function renderAll() { if (!messagesEl) return; messagesEl.replaceChildren(); if (!state.messages.length) { const welcome = makeWelcome(); if (welcome.childElementCount) messagesEl.append(welcome); } for (const msg of state.messages) messagesEl.append(createMessageNode(msg)); scrollBottom(); }
  function scheduleStreamRender(msg, row) { if (framePending) return; framePending = requestAnimationFrame(() => { framePending = null; const bubble = row?.querySelector('[data-bubble]'); if (bubble) bubble.innerHTML = renderMarkdown(msg.content || ''); scrollBottom(); }); }
  function updateComposer() {
    if (leadPanelEl && leadState.open) updateLeadFormUI();
    if (leadOpenBtn) leadOpenBtn.disabled = sending || leadState.sending;
    if (!sendBtn || !input) return; sendBtn.disabled = sending || !input.value.trim() || navigator.onLine === false; if (resetBtn) resetBtn.disabled = sending || leadState.sending;
  }
  function updateConnectivity() {
    if (!offlineEl) return; const networkOffline = navigator.onLine === false; const hours = cfg.businessHours || {}; const hoursOffline = Boolean(hours.enabled) && !inBusinessHours(hours);
    let text = ''; if (networkOffline) text = 'Bạn đang mất kết nối mạng. Kiểm tra kết nối và thử lại.'; else if (hoursOffline && cfg.offlineMessage) text = String(cfg.offlineMessage);
    offlineEl.textContent = text; offlineEl.hidden = !text; updateComposer();
  }

  function leadFieldControlHtml(field) {
    const fid = escapeHtml(field.id);
    const id = `cs-lead-field-${fid}`;
    const errorId = `cs-lead-error-${fid}`;
    const helpId = field.helpText ? `cs-lead-help-${fid}` : '';
    const describedBy = [errorId, helpId].filter(Boolean).join(' ');
    const label = escapeHtml(field.label || 'Trường thông tin');
    const requiredMark = field.required ? '<span class="cs-lead-required" aria-hidden="true">*</span>' : '';
    const placeholder = escapeHtml(field.placeholder || '');
    const help = field.helpText ? `<div class="cs-lead-help" id="${helpId}">${escapeHtml(field.helpText)}</div>` : '';
    const error = `<div class="cs-lead-error" id="${errorId}" data-lead-error="${fid}" role="alert" hidden></div>`;
    if (field.type === 'radio' || field.type === 'checkbox') {
      const options = (field.options || []).map(option => `<label class="cs-lead-option"><input type="${field.type}" name="lead-${fid}" value="${escapeHtml(option.id)}" data-lead-field="${fid}" /><span>${escapeHtml(option.label)}</span></label>`).join('');
      return `<fieldset class="cs-lead-group cs-lead-field" aria-describedby="${describedBy}"><legend class="cs-lead-label">${label}${requiredMark}</legend><div class="cs-lead-options">${options}</div>${help}${error}</fieldset>`;
    }
    let control = '';
    if (field.type === 'textarea') {
      control = `<textarea class="cs-lead-textarea" id="${id}" data-lead-field="${fid}" rows="3" maxlength="5000" placeholder="${placeholder}" aria-describedby="${describedBy}"></textarea>`;
    } else if (field.type === 'select') {
      const options = (field.options || []).map(option => `<option value="${escapeHtml(option.id)}">${escapeHtml(option.label)}</option>`).join('');
      control = `<select class="cs-lead-select" id="${id}" data-lead-field="${fid}" aria-describedby="${describedBy}"><option value="">${escapeHtml(field.placeholder || 'Chọn một lựa chọn')}</option>${options}</select>`;
    } else {
      const inputType = field.type === 'phone' ? 'tel' : ['email', 'date', 'number'].includes(field.type) ? field.type : 'text';
      const inputMode = field.type === 'phone' ? ' inputmode="tel"' : field.type === 'email' ? ' inputmode="email"' : field.type === 'number' ? ' inputmode="decimal"' : '';
      const autoComplete = field.id === 'full_name' ? ' name' : field.type === 'phone' ? ' tel' : field.type === 'email' ? ' email' : ' off';
      const maxlength = field.type === 'text' ? ' maxlength="300"' : field.type === 'phone' ? ' maxlength="40"' : field.type === 'email' ? ' maxlength="254"' : '';
      control = `<input class="cs-lead-input" id="${id}" data-lead-field="${fid}" type="${inputType}"${inputMode}${maxlength} autocomplete="${autoComplete}" placeholder="${placeholder}" aria-describedby="${describedBy}" />`;
    }
    return `<div class="cs-lead-field"><label class="cs-lead-label" for="${id}">${label}${requiredMark}</label>${control}${help}${error}</div>`;
  }

  function renderLeadPanel() {
    if (!leadPanelEl || !leadCfg) return;
    const consent = leadCfg.consent || {};
    if (leadState.success) {
      leadPanelEl.innerHTML = `<div class="cs-lead-success" role="status"><div class="cs-lead-success-icon">${icon('check', 24)}</div><h2 class="cs-lead-title">${escapeHtml(leadCfg.successMessage || 'Cảm ơn bạn!')}</h2><button type="button" class="cs-lead-continue" data-lead-continue>Tiếp tục trò chuyện</button></div>`;
      return;
    }
    const privacyUrl = safeHttpUrl(leadCfg.privacyPolicyUrl || '');
    const fields = (leadCfg.fields || []).map(leadFieldControlHtml).join('');
    leadPanelEl.innerHTML = `<div class="cs-lead-head"><div><h2 class="cs-lead-title">${escapeHtml(leadCfg.title || 'Để lại thông tin')}</h2>${leadCfg.description ? `<p class="cs-lead-desc">${escapeHtml(leadCfg.description)}</p>` : ''}</div><button type="button" class="cs-lead-close" data-lead-close aria-label="Đóng biểu mẫu thông tin">${icon('close', 18)}</button></div>
      <form class="cs-lead-form" data-lead-form novalidate>
        <div class="cs-lead-fields">${fields}</div>
        <div class="cs-lead-consent"><div class="cs-lead-consent-title">${escapeHtml(consent.title || '')}</div><div class="cs-lead-consent-text">${escapeHtml(consent.text || '')}</div>${privacyUrl ? `<a class="cs-lead-privacy" href="${escapeHtml(privacyUrl)}" target="_blank" rel="noopener noreferrer">Xem chính sách bảo mật</a>` : ''}<label class="cs-lead-consent-check"><input type="checkbox" data-lead-consent autocomplete="off" /><span>${escapeHtml(consent.checkboxLabel || '')}</span></label><div class="cs-lead-error" data-lead-consent-error role="alert" hidden></div></div>
        <div class="cs-lead-error" data-lead-form-error role="alert" hidden></div>
        <div class="cs-lead-actions"><button type="button" class="cs-lead-cancel" data-lead-cancel>Đóng</button><button type="submit" class="cs-lead-submit" data-lead-submit disabled><span class="cs-lead-spinner" aria-hidden="true"></span><span data-lead-submit-label>${escapeHtml(leadCfg.submitText || 'Gửi thông tin')}</span></button></div>
      </form>`;
    const leadFormEl = leadPanelEl.querySelector('[data-lead-form]');
    for (const control of leadPanelEl.querySelectorAll('[data-lead-field]')) {
      const field = (leadCfg.fields || []).find(item => item.id === control.dataset.leadField);
      const value = leadState.values[control.dataset.leadField];
      if (!field) continue;
      if (field.type === 'checkbox') control.checked = Array.isArray(value) && value.includes(control.value);
      else if (field.type === 'radio') control.checked = value === control.value;
      else control.value = typeof value === 'string' ? value : '';
    }
    const consentInput = leadPanelEl.querySelector('[data-lead-consent]'); if (consentInput) consentInput.checked = leadState.consent;
    if (leadFormEl) { for (const message of Object.entries(leadState.errors || {})) setLeadFieldError(message[0], message[1]); setLeadGeneralError(leadState.error || ''); }
    updateLeadFormUI();
  }

  function setLeadFieldError(fieldId, message) {
    if (!leadPanelEl) return;
    const errorEl = leadPanelEl.querySelector(`[data-lead-error="${fieldId}"]`);
    if (errorEl) { errorEl.textContent = message || ''; errorEl.hidden = !message; }
    for (const control of leadPanelEl.querySelectorAll(`[data-lead-field="${fieldId}"]`)) {
      if (message) control.setAttribute('aria-invalid', 'true'); else control.removeAttribute('aria-invalid');
    }
  }
  function setLeadGeneralError(message) {
    if (!leadPanelEl) return;
    const errorEl = leadPanelEl.querySelector('[data-lead-form-error]');
    if (errorEl) { errorEl.textContent = message || ''; errorEl.hidden = !message; }
  }
  function setLeadConsentError(message) {
    if (!leadPanelEl) return;
    const errorEl = leadPanelEl.querySelector('[data-lead-consent-error]');
    if (errorEl) { errorEl.textContent = message || ''; errorEl.hidden = !message; }
  }
  function clearLeadFieldError(fieldId) {
    if (!leadState.errors[fieldId]) return;
    delete leadState.errors[fieldId]; setLeadFieldError(fieldId, '');
  }
  function updateLeadFormUI() {
    if (!leadPanelEl) return;
    const submit = leadPanelEl.querySelector('[data-lead-submit]');
    if (submit) { submit.disabled = leadState.sending || !leadState.consent; submit.dataset.loading = String(leadState.sending); submit.setAttribute('aria-busy', String(leadState.sending)); }
    for (const el of leadPanelEl.querySelectorAll('[data-lead-form] input, [data-lead-form] select, [data-lead-form] textarea')) {
      if (el.hasAttribute('data-lead-consent')) el.disabled = leadState.sending;
      else el.disabled = leadState.sending;
    }
    for (const el of leadPanelEl.querySelectorAll('[data-lead-close], [data-lead-cancel]')) el.disabled = leadState.sending;
    if (resetBtn) resetBtn.disabled = sending || leadState.sending;
  }
  function openLeadForm({ focus = true } = {}) {
    if (!leadCfg || !leadPanelEl || leadState.open || sending || leadState.sending) return;
    if (!leadCfg.fields?.length) return;
    if (!leadState.submissionId) leadState.submissionId = makeLeadSubmissionId();
    leadState.open = true; leadState.consent = false; leadState.errors = {}; leadState.error = '';
    renderLeadPanel();
    if (messagesEl) messagesEl.hidden = true; if (footerEl) footerEl.hidden = true; leadPanelEl.hidden = false;
    if (leadOpenBtn) leadOpenBtn.setAttribute('aria-expanded', 'true');
    leadPanelEl.scrollTop = 0;
    if (focus) setTimeout(() => { const first = leadPanelEl.querySelector('input:not([type=checkbox]), textarea, select'); try { first?.focus({ preventScroll: true }); } catch {} }, 30);
  }
  function closeLeadForm({ focus = true } = {}) {
    if (!leadState.open || leadState.sending) return;
    leadState.open = false;
    if (leadState.success) { leadState.success = false; leadState.successMessage = ''; }
    else { leadState.consent = false; leadState.errors = {}; leadState.error = ''; }
    if (leadPanelEl) leadPanelEl.hidden = true;
    if (messagesEl) messagesEl.hidden = false; if (footerEl) footerEl.hidden = false;
    if (leadOpenBtn) leadOpenBtn.setAttribute('aria-expanded', 'false');
    persist(); updateComposer();
    if (focus) setTimeout(() => { try { input?.focus({ preventScroll: true }); } catch {} }, 30);
  }
  function resetLeadDraft() {
    leadState.open = false; leadState.values = {}; leadState.consent = false; leadState.submissionId = null;
    leadState.errors = {}; leadState.error = ''; leadState.success = false; leadState.successMessage = '';
    if (leadPanelEl) leadPanelEl.hidden = true; if (messagesEl) messagesEl.hidden = false; if (footerEl) footerEl.hidden = false;
    if (leadOpenBtn) leadOpenBtn.setAttribute('aria-expanded', 'false');
  }
  function handleLeadInput(event) {
    if (!leadPanelEl || !leadState.open || leadState.sending) return;
    const target = event.target;
    if (target?.matches?.('[data-lead-consent]')) {
      leadState.consent = target.checked;
      if (target.checked) setLeadConsentError('');
      updateLeadFormUI(); return;
    }
    const fieldControl = target?.closest?.('[data-lead-field]'); if (!fieldControl) return;
    const fieldId = fieldControl.dataset.leadField; const field = (leadCfg.fields || []).find(item => item.id === fieldId); if (!field) return;
    if (field.type === 'checkbox') {
      leadState.values[fieldId] = [...leadPanelEl.querySelectorAll(`[data-lead-field="${fieldId}"]:checked`)].map(input => input.value);
    } else if (field.type === 'radio') {
      if (fieldControl.checked) leadState.values[fieldId] = fieldControl.value;
    } else leadState.values[fieldId] = fieldControl.value;
    clearLeadFieldError(fieldId); if (leadState.error) { leadState.error = ''; setLeadGeneralError(''); }
    persist(); updateLeadFormUI();
  }
  async function submitLeadForm() {
    if (!leadState.open || leadState.sending || !leadPanelEl) return;
    leadState.consent = Boolean(leadPanelEl.querySelector('[data-lead-consent]')?.checked);
    leadState.error = ''; setLeadGeneralError(''); setLeadConsentError('');
    const validation = validateLeadValues(leadCfg.fields || [], leadState.values);
    leadState.errors = validation.errors || {};
    for (const el of leadPanelEl.querySelectorAll('[data-lead-field]')) {
      const fieldId = el.dataset.leadField;
      setLeadFieldError(fieldId, leadState.errors[fieldId] || '');
    }
    if (!validation.ok) {
      const firstId = Object.keys(leadState.errors)[0];
      const first = leadPanelEl.querySelector(`[data-lead-field="${firstId}"]`);
      try { first?.focus({ preventScroll: true }); first?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); } catch {}
      return;
    }
    if (!leadState.consent) {
      setLeadConsentError('Bạn cần chủ động đánh dấu đồng ý trước khi gửi thông tin.');
      leadPanelEl.querySelector('[data-lead-consent]')?.focus();
      return;
    }
    if (!preview && navigator.onLine === false) { leadState.error = 'Bạn đang mất kết nối mạng. Vui lòng kiểm tra kết nối và thử lại.'; setLeadGeneralError(leadState.error); return; }
    leadState.sending = true; updateLeadFormUI(); persist();
    try {
      if (preview) {
        await new Promise(resolve => setTimeout(resolve, 350));
        leadState.success = true; leadState.successMessage = leadCfg.successMessage; leadState.values = {}; leadState.consent = false; leadState.submissionId = null;
      } else {
        if (!leadState.submissionId) leadState.submissionId = makeLeadSubmissionId();
        const response = await fetch(`${apiBase}/api/public/widget/${encodeURIComponent(options.widgetId)}/leads`, {
          method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ visitorId, submissionId: leadState.submissionId, consentAccepted: true, consentVersion: leadCfg.version || 0, data: validation.values })
        });
        let data = null; try { data = await response.json(); } catch {}
        if (!response.ok) {
          if (data?.fieldErrors) for (const [fieldId, message] of Object.entries(data.fieldErrors)) { leadState.errors[fieldId] = message; setLeadFieldError(fieldId, message); }
          if (data?.code === 'CONSENT_REQUIRED') setLeadConsentError(data.error || 'Bạn cần đồng ý trước khi gửi.');
          else if (data?.code === 'CONSENT_VERSION_CHANGED') setLeadGeneralError(data.error || 'Nội dung đồng ý đã thay đổi. Vui lòng đóng và tải lại trang.');
          else if (!data?.fieldErrors) { leadState.error = data?.error || 'Không thể gửi thông tin. Vui lòng thử lại.'; setLeadGeneralError(leadState.error); }
          return;
        }
        leadState.success = true; leadState.successMessage = data?.message || leadCfg.successMessage;
        leadState.values = {}; leadState.consent = false; leadState.errors = {}; leadState.submissionId = null;
      }
    } catch {
      leadState.error = 'Không thể gửi thông tin lúc này. Vui lòng kiểm tra mạng và thử lại.'; setLeadGeneralError(leadState.error);
    } finally {
      leadState.sending = false;
      if (leadState.success) { persist(); renderLeadPanel(); }
      else { persist(); updateLeadFormUI(); }
    }
  }
  function resetConversation() {
    if (sending || leadState.sending) return;
    state.messages = []; state.conversationId = null; state.token = null; if (resetConfirm) resetConfirm.hidden = true;
    resetLeadDraft(); persist(); renderAll(); updateComposer(); setTimeout(() => { try { input?.focus({ preventScroll: true }); } catch {} }, 30);
  }
  async function sendQuestion(questionInput, opts = {}) {
    const question = String(questionInput || '').trim().replace(/\0/g, ''); if (sending) return;
    if (!preview && navigator.onLine === false) { updateConnectivity(); return; }
    if (question.length < 2) return;
    if (opts.retryOf) { const idx = state.messages.findIndex(m => m.id === opts.retryOf); if (idx >= 0) state.messages.splice(idx, 1); }
    if (opts.addUser !== false) state.messages.push({ id: localId(), role: 'user', content: question.slice(0, 1000) });
    if (preview) {
      state.messages.push({ id: localId(), role: 'assistant', content: 'Đây là bản xem trước giao diện. Trên website, câu trả lời sẽ được tạo từ AI Provider và Knowledge Base đã publish.', pending: false, sources: [], feedback: 0, serverId: null });
      renderAll(); updateComposer(); return;
    }
    const assistant = { id: localId(), role: 'assistant', content: '', pending: true, sources: [], feedback: 0, serverId: null, retryQuestion: question.slice(0, 1000) };
    state.messages.push(assistant); sending = true; updateComposer(); if (resetConfirm) resetConfirm.hidden = true; renderAll();
    const row = messagesEl.querySelector(`.cs-row[data-id="${assistant.id}"]`); let retriedConversation = false;
    const fail = (code, message) => { assistant.pending = false; assistant.content = ''; assistant.error = { code: code || 'ERROR', message: message || 'Đã xảy ra lỗi. Vui lòng thử lại.' }; assistant.retryQuestion = question.slice(0, 1000); };
    try {
      while (true) {
        let res;
        try { const body = { message: question.slice(0, 1000), visitorId, pageUrl: location.href, stream: true }; if (state.conversationId) body.conversationId = state.conversationId; if (state.token) body.token = state.token; res = await fetch(`${apiBase}/api/public/widget/${encodeURIComponent(options.widgetId)}/chat`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
        catch { fail('NETWORK_ERROR', 'Không thể kết nối tới trợ lý. Vui lòng kiểm tra mạng và thử lại.'); break; }
        if (!res.ok) { let data = null; try { data = await res.json(); } catch {} const code = data?.code || `HTTP_${res.status}`; if (code === 'INVALID_CONVERSATION' && !retriedConversation) { retriedConversation = true; state.conversationId = null; state.token = null; persist(); continue; } fail(code, data?.error || 'Không thể gửi tin nhắn. Vui lòng thử lại.'); break; }
        if (!res.body) { fail('STREAM_UNAVAILABLE', 'Trình duyệt không hỗ trợ phản hồi dạng stream. Vui lòng thử lại.'); break; }
        const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; let finished = false;
        const handleBlock = block => {
          let event = 'message'; const dataLines = [];
          for (const line of block.split('\n')) { if (line.startsWith('event:')) event = line.slice(6).trim(); else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart()); }
          if (!dataLines.length) return; let payload; try { payload = JSON.parse(dataLines.join('\n')); } catch { return; }
          if (event === 'start') { if (payload.conversationId) state.conversationId = String(payload.conversationId); if (payload.token) state.token = String(payload.token); if (Array.isArray(payload.sources)) assistant.sources = payload.sources; persist(); return; }
          if (event === 'delta' && typeof payload.text === 'string' && payload.text) { assistant.pending = false; assistant.content += payload.text; scheduleStreamRender(assistant, row); return; }
          if (event === 'done') { assistant.pending = false; assistant.serverId = payload.messageId || null; assistant.unanswered = Boolean(payload.unanswered); if (!assistant.content) assistant.content = cfg.fallbackMessage || 'Xin lỗi, tôi chưa thể trả lời lúc này.'; persist(); return; }
          if (event === 'error') { assistant.pending = false; assistant.content = ''; assistant.error = { code: payload.code || 'AI_ERROR', message: payload.message || 'Trợ lý tạm thời chưa thể trả lời. Vui lòng thử lại.' }; assistant.retryQuestion = question.slice(0, 1000); persist(); }
        };
        try {
          while (!finished && !assistant.error) {
            const chunk = await reader.read(); if (chunk.done) { finished = true; buffer += decoder.decode(); } else buffer += decoder.decode(chunk.value, { stream: true });
            buffer = buffer.replace(/\r\n/g, '\n'); let boundary;
            while (!assistant.error && (boundary = buffer.indexOf('\n\n')) >= 0) { const block = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2); handleBlock(block); }
            if (assistant.error) { try { await reader.cancel(); } catch {} break; }
          }
          if (!assistant.error && buffer.trim()) handleBlock(buffer);
        } catch { if (!assistant.error) fail('STREAM_INTERRUPTED', 'Kết nối bị ngắt trước khi trợ lý trả lời xong. Vui lòng thử lại.'); }
        break;
      }
    } finally {
      if (assistant.pending && !assistant.error) fail('STREAM_INTERRUPTED', 'Kết nối bị ngắt trước khi trợ lý trả lời xong. Vui lòng thử lại.');
      if (assistant.error) assistant.content = ''; sending = false; persist(); renderAll(); updateComposer(); scrollBottom();
      if (isChatOpen()) { try { input?.focus({ preventScroll: true }); } catch {} }
    }
  }

  launcher.addEventListener('click', () => {
    if (state.open) return;
    if (mode === 'ai_chat') { openChat('user'); return; }
    if (isMenuOpen()) closeMenu(true); else openMenu('user');
  });
  if (hasAi) {
    root.querySelector('[data-close]')?.addEventListener('click', closeChat);
    resetBtn?.addEventListener('click', () => { if (sending || leadState.sending) return; resetConfirm.hidden = !resetConfirm.hidden; });
    root.querySelector('[data-reset-cancel]')?.addEventListener('click', () => { resetConfirm.hidden = true; });
    root.querySelector('[data-reset-confirm-btn]')?.addEventListener('click', resetConversation);
    form?.addEventListener('submit', event => { event.preventDefault(); const q = input.value.trim(); if (!q || sending) return; input.value = ''; updateComposer(); sendQuestion(q); });
    input?.addEventListener('input', updateComposer);
    if (leadOpenBtn) leadOpenBtn.addEventListener('click', () => openLeadForm());
    if (leadPanelEl) {
      leadPanelEl.addEventListener('input', handleLeadInput);
      leadPanelEl.addEventListener('change', handleLeadInput);
      leadPanelEl.addEventListener('submit', event => { if (event.target?.matches?.('[data-lead-form]')) { event.preventDefault(); submitLeadForm(); } });
      leadPanelEl.addEventListener('click', event => {
        if (event.target?.closest?.('[data-lead-close], [data-lead-cancel], [data-lead-continue]')) { event.preventDefault(); closeLeadForm(); }
      });
    }
  }
  channelListEl.addEventListener('pointerenter', () => { if (isMenuOpen() && collapseTimer) { clearTimeout(collapseTimer); collapseTimer = null; } });
  channelListEl.addEventListener('pointerleave', () => { if (isMenuOpen()) scheduleAutoCollapse(); });
  const onDocPointerDown = event => { if (isMenuOpen() && !event.composedPath().includes(host)) closeMenu(false); };
  const onDocKeyDown = event => {
    if (event.key === 'Escape') {
      if (leadState.open) { if (!leadState.sending) closeLeadForm(); return; }
      if (isChatOpen()) { if (resetConfirm && !resetConfirm.hidden) { resetConfirm.hidden = true; return; } closeChat(); return; }
      if (isMenuOpen()) { closeMenu(true); return; }
    }
    if (event.key !== 'Tab' || !hasAi || !isChatOpen() || !windowEl) return;
    const focusable = [...windowEl.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), summary')].filter(el => !el.closest('[hidden]') && el.getClientRects().length > 0);
    if (!focusable.length) return; const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  document.addEventListener('pointerdown', onDocPointerDown);
  document.addEventListener('keydown', onDocKeyDown);
  const onResize = () => { if (!preview && !destroyed) applyViewport(); };
  window.addEventListener('resize', onResize);
  const resizeObserver = preview && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (!destroyed) applyViewport(); }) : null;
  if (resizeObserver) resizeObserver.observe(host);
  const onOffline = () => updateConnectivity(), onOnline = () => updateConnectivity();
  window.addEventListener('offline', onOffline); window.addEventListener('online', onOnline);

  launcherCss(); applyViewport(); buildChannelList(); renderLauncherVisual();
  if (hasAi) { renderAll(); updateConnectivity(); updateAutoTimer(); if (state.open) openChat('restore'); }
  if (preview && options.previewOpenChat && hasAi) openChat('auto');
  if (preview && previewLeadOpen && leadCfg && hasAi) { if (!isChatOpen()) openChat('auto'); openLeadForm({ focus: false }); }
  if (root.dataset.channelCount === '0' && mode !== 'ai_chat') { root.dataset.hidden = 'true'; root.style.display = 'none'; }
  if (!preview && root.dataset.hidden !== 'true') emit('widget_impression');
  if (preview) { launcherCss(); }
  return {
    root, destroy() {
      destroyed = true;
      if (autoTimer) clearTimeout(autoTimer); if (collapseTimer) clearTimeout(collapseTimer); if (noticeTimer) clearTimeout(noticeTimer);
      document.removeEventListener('pointerdown', onDocPointerDown); document.removeEventListener('keydown', onDocKeyDown);
      window.removeEventListener('resize', onResize); window.removeEventListener('offline', onOffline); window.removeEventListener('online', onOnline);
      if (resizeObserver) resizeObserver.disconnect();
      if (host.parentNode) host.parentNode.removeChild(host);
    }
  };
}

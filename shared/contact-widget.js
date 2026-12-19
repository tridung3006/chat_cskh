// Cấu hình, mặc định và phép chuẩn hóa cho Floating Contact Widget.
// Module thuần JavaScript, dùng chung cho backend (bot-config) và Admin Portal (Live Preview).
// Không import module Node để Vite có thể bundle trực tiếp.

export const CONTACT_MODES = [
  { value: 'multi_channel', label: 'Multi-channel Contact', description: 'Nút nổi mở danh sách kênh liên hệ, bao gồm AI Chatbot nếu được bật.' },
  { value: 'ai_chat', label: 'AI Chat Only', description: 'Click nút nổi mở trực tiếp cửa sổ chatbot AI.' },
  { value: 'contact_only', label: 'Contact Only', description: 'Chỉ hiển thị các kênh liên hệ; không gọi AI, không cần API key.' }
];
export const CONTACT_MODE_VALUES = CONTACT_MODES.map(item => item.value);

export const CONTACT_ACTION_TYPES = [
  { value: 'ai_chat', label: 'Mở AI Chatbot' },
  { value: 'external_url', label: 'Mở URL bên ngoài' },
  { value: 'messenger', label: 'Mở Messenger' },
  { value: 'zalo', label: 'Mở Zalo' },
  { value: 'whatsapp', label: 'Mở WhatsApp' },
  { value: 'phone', label: 'Gọi điện' },
  { value: 'email', label: 'Gửi email' },
  { value: 'custom_url', label: 'URL tùy chỉnh' },
  { value: 'deep_link', label: 'Deep Link' }
];
export const CONTACT_ACTION_VALUES = CONTACT_ACTION_TYPES.map(item => item.value);

export const CONTACT_ICON_NAMES = [
  'phone', 'chat', 'message', 'headset', 'close', 'link', 'mail', 'globe', 'location', 'calendar',
  'zalo', 'messenger', 'facebook', 'instagram', 'whatsapp', 'telegram', 'tiktok', 'x', 'youtube', 'send'
];
export const EASING_OPTIONS = [
  { value: 'cubic-bezier(0.22, 1, 0.36, 1)', label: 'Mượt (mặc định)' },
  { value: 'ease-out', label: 'Ease out' },
  { value: 'ease-in-out', label: 'Ease in-out' },
  { value: 'ease', label: 'Ease' },
  { value: 'linear', label: 'Linear' }
];
export const SHADOW_OPTIONS = [
  { value: 'none', label: 'Không đổ bóng' }, { value: 'soft', label: 'Nhẹ' }, { value: 'medium', label: 'Vừa' }, { value: 'strong', label: 'Đậm' }
];
export const HOVER_EFFECT_OPTIONS = [
  { value: 'expand', label: 'Mở rộng thành viên thuốc' }, { value: 'lift', label: 'Nâng nhẹ lên' }, { value: 'none', label: 'Không hiệu ứng' }
];
export const LAUNCHER_HOVER_OPTIONS = [
  { value: 'scale', label: 'Phóng to nhẹ' }, { value: 'lift', label: 'Nâng lên' }, { value: 'none', label: 'Không hiệu ứng' }
];
export const OPEN_EFFECT_OPTIONS = [
  { value: 'scale', label: 'Scale + fade' }, { value: 'fade', label: 'Fade' }, { value: 'none', label: 'Không hiệu ứng' }
];
export const IMAGE_MODE_OPTIONS = [
  { value: 'icon_with_background', label: 'Icon trên nền màu', description: 'Logo/icon nằm giữa nút có màu nền.' },
  { value: 'full_image', label: 'Full Image', description: 'Dùng toàn bộ ảnh làm nút; nền màu không hiển thị.' },
  { value: 'transparent', label: 'Transparent', description: 'Logo/icon trên nền trong suốt; không có nền màu.' }
];
export const CHANNEL_ICON_MODES = [
  { value: 'with_background', label: 'Icon with Background', description: 'Logo nằm giữa button có màu nền.' },
  { value: 'full_image', label: 'Full Image', description: 'Dùng toàn bộ ảnh upload làm button.' },
  { value: 'transparent', label: 'Transparent', description: 'Logo trên nền trong suốt.' }
];
export const CHANNEL_ICON_COLOR_MODES = [
  { value: 'original', label: 'Giữ màu gốc của ảnh' },
  { value: 'monochrome', label: 'Đơn sắc bằng CSS mask' }
];
export const DEEP_LINK_PROTOCOLS = ['tel:', 'mailto:', 'sms:', 'whatsapp:', 'zalo:', 'fb-messenger:', 'tg:', 'viber:', 'line:', 'weixin:'];

const HEX = /^#[0-9a-f]{6}$/i;
export const deepClone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const txt = (value, max, fallback = '') => typeof value === 'string' ? value.replace(/\0/g, '').trim().slice(0, max) : fallback;
const intIn = (value, min, max, fallback) => { const n = Number(value); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback; };
const numIn = (value, min, max, fallback) => { const n = Number(value); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback; };
const boolIn = (value, fallback) => typeof value === 'boolean' ? value : fallback;
const color = (value, fallback) => HEX.test(value || '') ? String(value).toLowerCase() : fallback;
const has = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);
export const makeContactId = prefix => `${prefix}_${(globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`).replace(/-/g, '').slice(0, 20)}`;

export function hexToRgb(hex) {
  const value = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return { r: 0, g: 0, b: 0 };
  return { r: parseInt(value.slice(0, 2), 16), g: parseInt(value.slice(2, 4), 16), b: parseInt(value.slice(4, 6), 16) };
}
export function rgbToHex({ r, g, b }) {
  return `#${[r, g, b].map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('')}`;
}
export function mixHex(a, b, weight = 0.5) {
  const x = hexToRgb(a), y = hexToRgb(b);
  return rgbToHex({ r: x.r * (1 - weight) + y.r * weight, g: x.g * (1 - weight) + y.g * weight, b: x.b * (1 - weight) + y.b * weight });
}
export function contrastRatio(a, b) {
  const lum = hex => { const { r, g, b: blue } = hexToRgb(hex); const channels = [r, g, blue].map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]; };
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
export function pickTextColor(backgroundColor) {
  const bg = HEX.test(backgroundColor || '') ? backgroundColor : '#17191d';
  return contrastRatio(bg, '#ffffff') >= contrastRatio(bg, '#111827') ? '#ffffff' : '#111827';
}
export function darkenColor(value, amount = 0.12) { return mixHex(color(value, '#17191d'), '#000000', amount); }
export function lightenColor(value, amount = 0.12) { return mixHex(color(value, '#17191d'), '#ffffff', amount); }

export const DEFAULT_LAUNCHER = {
  icon: 'phone', iconAssetId: null, openIcon: 'close', openAssetId: null, imageMode: 'icon_with_background',
  iconSize: 28, iconAlign: 'center', backgroundColor: '#16181d', backgroundOpacity: 1, hoverBackgroundColor: '#272b33', iconColor: '#ffffff',
  width: 64, height: 64, borderRadius: 9999, borderWidth: 0, borderColor: '#ffffff', shadow: 'soft',
  hoverEffect: 'scale', hoverScale: 1.04, clickAnimation: true, openEffect: 'scale', changeIconOnOpen: true,
  autoCollapse: true, autoCollapseDelayMs: 5000, zIndex: 2147483000,
  cornerDesktop: 'right', offsetDesktopX: 32, offsetDesktopY: 32, cornerMobile: 'right', offsetMobileX: 16, offsetMobileY: 16
};
export const DEFAULT_CHANNEL_DEFAULTS = {
  buttonSize: 56, borderRadius: 9999, fontSize: 13.5, fontWeight: 600, textColor: '#ffffff',
  backgroundColor: '#17191d', hoverBackgroundColor: '#2b3038', iconColor: '#ffffff',
  logoSize: 30, logoPadding: 8, labelPaddingX: 16, shadow: 'soft', hoverEffect: 'expand', gap: 12
};
export const DEFAULT_ANIMATION = { enabled: true, durationMs: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
// Mobile luôn hiển thị icon tròn và chạm một lần để hành động. Giữ khóa để tương thích
// cấu hình cũ nhưng chuẩn hóa mọi giá trị cũ (show_labels/tap_to_reveal) về icon_only.
export const DEFAULT_MOBILE = { labelMode: 'icon_only' };

const template = ({ id, name, label, description, actionType, icon, backgroundColor, hoverBackgroundColor, textColor, urlPlaceholder = '' }) => ({
  id, name, label, description, actionType, icon, backgroundColor, hoverBackgroundColor: hoverBackgroundColor || darkenColor(backgroundColor, 0.14),
  textColor: textColor || pickTextColor(backgroundColor), urlPlaceholder
});
export const CHANNEL_TEMPLATES = [
  template({ id: 'ai_chat', name: 'AI Chatbot', label: 'Trợ lý AI', description: 'Mở cửa sổ chatbot AI của website', actionType: 'ai_chat', icon: 'chat', backgroundColor: '#1f4ed8', hoverBackgroundColor: '#173fa8', textColor: '#ffffff', urlPlaceholder: 'Không cần URL — mở cửa sổ chatbot AI' }),
  template({ id: 'messenger', name: 'Messenger', label: 'Messenger', description: 'Mở hội thoại Messenger', actionType: 'messenger', icon: 'messenger', backgroundColor: '#0064c8', hoverBackgroundColor: '#004f9f', urlPlaceholder: 'https://m.me/your-page' }),
  template({ id: 'zalo', name: 'Zalo', label: 'Zalo', description: 'Mở Zalo OA hoặc số Zalo', actionType: 'zalo', icon: 'zalo', backgroundColor: '#0056b8', hoverBackgroundColor: '#004494', urlPlaceholder: 'https://zalo.me/0901234567' }),
  template({ id: 'facebook', name: 'Facebook', label: 'Facebook', description: 'Mở Facebook Page', actionType: 'external_url', icon: 'facebook', backgroundColor: '#1666d6', hoverBackgroundColor: '#1154b3', urlPlaceholder: 'https://facebook.com/your-page' }),
  template({ id: 'instagram', name: 'Instagram', label: 'Instagram', description: 'Mở trang Instagram', actionType: 'external_url', icon: 'instagram', backgroundColor: '#b83267', hoverBackgroundColor: '#972756', urlPlaceholder: 'https://instagram.com/your-profile' }),
  template({ id: 'whatsapp', name: 'WhatsApp', label: 'WhatsApp', description: 'Mở hội thoại WhatsApp', actionType: 'whatsapp', icon: 'whatsapp', backgroundColor: '#0f7a45', hoverBackgroundColor: '#0b6237', urlPlaceholder: 'https://wa.me/84901234567' }),
  template({ id: 'telegram', name: 'Telegram', label: 'Telegram', description: 'Mở Telegram', actionType: 'external_url', icon: 'telegram', backgroundColor: '#1f78a8', hoverBackgroundColor: '#185f87', urlPlaceholder: 'https://t.me/your-username' }),
  template({ id: 'hotline', name: 'Hotline', label: 'Hotline', description: 'Gọi điện thoại', actionType: 'phone', icon: 'phone', backgroundColor: '#b42318', hoverBackgroundColor: '#941c13', urlPlaceholder: '0901234567' }),
  template({ id: 'email', name: 'Email', label: 'Email', description: 'Gửi email', actionType: 'email', icon: 'mail', backgroundColor: '#475569', hoverBackgroundColor: '#334155', urlPlaceholder: 'hotro@example.com' }),
  template({ id: 'tiktok', name: 'TikTok', label: 'TikTok', description: 'Mở trang TikTok', actionType: 'external_url', icon: 'tiktok', backgroundColor: '#111827', hoverBackgroundColor: '#000000', textColor: '#ffffff', urlPlaceholder: 'https://tiktok.com/@username' }),
  template({ id: 'x', name: 'X (Twitter)', label: 'Liên hệ qua X', description: 'Mở trang X', actionType: 'external_url', icon: 'x', backgroundColor: '#000000', hoverBackgroundColor: '#27272a', textColor: '#ffffff', urlPlaceholder: 'https://x.com/username' }),
  template({ id: 'custom', name: 'Custom Channel', label: 'Liên hệ', description: 'Kênh hoàn toàn tùy chỉnh: tự nhập tên, logo, màu và hành động', actionType: 'external_url', icon: 'link', backgroundColor: '#17191d', hoverBackgroundColor: '#2b3036', urlPlaceholder: 'https://example.com/lien-he' })
];
export const TEMPLATE_BY_ID = Object.fromEntries(CHANNEL_TEMPLATES.map(item => [item.id, item]));

export function actionOpenInNewTab(type) {
  return !['ai_chat', 'phone', 'email', 'deep_link'].includes(type);
}
export function templateToChannel(templateId, { title = 'Trợ lý AI' } = {}) {
  const t = TEMPLATE_BY_ID[templateId] || TEMPLATE_BY_ID.custom;
  return {
    id: makeContactId('ch'), name: t.id === 'ai_chat' ? 'Trợ lý AI' : t.name, label: t.id === 'ai_chat' ? (title || t.label) : t.label, enabled: true,
    action: { type: t.actionType, url: '', openInNewTab: actionOpenInNewTab(t.actionType) },
    icon: { source: 'builtin', icon: t.icon, assetId: null, url: '', fit: 'contain', size: null, padding: null, mode: 'with_background', colorMode: 'original' },
    style: { backgroundColor: t.backgroundColor, hoverBackgroundColor: t.hoverBackgroundColor, textColor: t.textColor, iconColor: t.textColor },
    visibility: { desktop: true, mobile: true }
  };
}
export function defaultAiChannel({ title = 'Trợ lý AI', primaryColor = '#1f4ed8', avatarAssetId = null } = {}) {
  const bg = color(primaryColor, '#1f4ed8');
  return {
    id: makeContactId('ch'), name: 'Trợ lý AI', label: title || 'Trợ lý AI', enabled: true,
    action: { type: 'ai_chat', url: '', openInNewTab: false },
    icon: { source: avatarAssetId ? 'upload' : 'builtin', icon: 'chat', assetId: avatarAssetId || null, url: '', fit: 'contain', size: null, padding: null, mode: 'with_background', colorMode: 'original' },
    style: { backgroundColor: bg, hoverBackgroundColor: darkenColor(bg, 0.14), textColor: pickTextColor(bg), iconColor: pickTextColor(bg) },
    visibility: { desktop: true, mobile: true }
  };
}
export function buildDefaultContactWidget({ title = 'Trợ lý AI', primaryColor = '#1f4ed8', avatarAssetId = null, launcherAssetId = null } = {}) {
  const launcher = deepClone(DEFAULT_LAUNCHER);
  if (launcherAssetId) launcher.iconAssetId = launcherAssetId;
  return {
    mode: 'multi_channel', launcher, channelDefaults: deepClone(DEFAULT_CHANNEL_DEFAULTS), animation: deepClone(DEFAULT_ANIMATION), mobile: deepClone(DEFAULT_MOBILE),
    channels: [defaultAiChannel({ title, primaryColor, avatarAssetId })]
  };
}

function legacyTypeToTemplate(type) {
  return ({ zalo: 'zalo', messenger: 'messenger', whatsapp: 'whatsapp', hotline: 'hotline', email: 'email', custom: 'custom' })[type] || 'custom';
}
export function legacyChannelToContactChannel(channel) {
  const t = TEMPLATE_BY_ID[legacyTypeToTemplate(channel.type)] || TEMPLATE_BY_ID.custom;
  const ch = templateToChannel(t.id, {});
  ch.id = /^[A-Za-z0-9_-]{3,80}$/.test(channel.id || '') ? channel.id : makeContactId('ch');
  ch.name = channel.label || t.name; ch.label = channel.label || t.label; ch.enabled = channel.enabled !== false;
  ch.action = { type: t.actionType, url: channel.href || '', openInNewTab: actionOpenInNewTab(t.actionType) };
  if (channel.iconUrl) {
    ch.icon = { source: 'url', icon: channel.icon || t.icon, assetId: null, url: channel.iconUrl, fit: 'contain', size: null, padding: null, mode: 'with_background', colorMode: 'original' };
  } else {
    ch.icon = { source: 'builtin', icon: CONTACT_ICON_NAMES.includes(channel.icon) ? channel.icon : t.icon, assetId: null, url: '', fit: 'contain', size: null, padding: null, mode: 'with_background', colorMode: 'original' };
  }
  if (!channel.href) ch.enabled = false;
  return ch;
}
export function buildContactWidgetFromAppearance(appearance, { mode = 'ai_chat' } = {}) {
  const app = appearance || {};
  const assets = app.assets || {};
  const base = buildDefaultContactWidget({ title: app.title || 'Trợ lý AI', primaryColor: app.primaryColor || '#1f4ed8', avatarAssetId: assets.avatar || assets.logo || null });
  base.mode = CONTACT_MODE_VALUES.includes(mode) ? mode : 'ai_chat';
  if (mode === 'ai_chat') {
    base.launcher.icon = 'chat';
    base.launcher.iconAssetId = assets.launcher || null;
    base.launcher.iconSize = 25;
    base.launcher.width = 56; base.launcher.height = 56;
    base.launcher.backgroundColor = color(app.primaryColor, '#1f4ed8');
    base.launcher.hoverBackgroundColor = darkenColor(app.primaryColor || '#1f4ed8', 0.12);
    base.launcher.iconColor = '#ffffff';
    base.launcher.cornerDesktop = app.position === 'left' ? 'left' : 'right';
    base.launcher.offsetDesktopX = intIn(app.offsetX, 0, 200, 20);
    base.launcher.offsetDesktopY = intIn(app.offsetY, 0, 200, 20);
    base.launcher.cornerMobile = app.position === 'left' ? 'left' : 'right';
    base.launcher.offsetMobileX = 16; base.launcher.offsetMobileY = 16;
  } else if (assets.launcher) {
    base.launcher.iconAssetId = assets.launcher;
  }
  const legacy = Array.isArray(app.contactChannels) ? app.contactChannels : [];
  for (const oldChannel of legacy) base.channels.push(legacyChannelToContactChannel(oldChannel));
  return base;
}

function cleanAction(raw, prev) {
  const source = isObject(raw) ? raw : {};
  const type = CONTACT_ACTION_VALUES.includes(source.type) ? source.type : prev.type;
  let url = txt(source.url, 1500, prev.url);
  let openInNewTab = boolIn(source.openInNewTab, type === 'ai_chat' ? false : actionOpenInNewTab(type));
  if (type === 'ai_chat') url = '';
  return { type, url, openInNewTab: type === 'ai_chat' ? false : openInNewTab };
}

export function normalizeActionDestination(type, raw) {
  const value = txt(raw, 1500);
  if (type === 'ai_chat') return '';
  if (!value) return '';
  const httpUrl = value => { try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
  if (type === 'phone') {
    const phone = value.replace(/^tel:/i, '').replace(/[^\d+]/g, '');
    return phone.length >= 4 ? `tel:${phone.slice(0, 24)}` : '';
  }
  if (type === 'email') {
    const email = value.replace(/^mailto:/i, '').trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? `mailto:${email}` : '';
  }
  if (type === 'deep_link') {
    try { const u = new URL(value); return DEEP_LINK_PROTOCOLS.includes(u.protocol) ? u.href : ''; } catch { return ''; }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    const direct = httpUrl(value);
    if (direct) return direct;
    if (type === 'deep_link') { try { const u = new URL(value); return DEEP_LINK_PROTOCOLS.includes(u.protocol) ? u.href : ''; } catch {} }
    return '';
  }
  const digits = value.replace(/[^\d]/g, '');
  const handle = value.replace(/^@/, '').replace(/[^A-Za-z0-9._-]/g, '');
  if (type === 'whatsapp') return digits.length >= 6 ? `https://wa.me/${digits}` : '';
  if (type === 'zalo') return digits.length >= 5 ? `https://zalo.me/${digits}` : (handle ? `https://zalo.me/${handle}` : '');
  if (type === 'messenger') return handle ? `https://m.me/${handle}` : '';
  return '';
}

function cleanAction2(raw, prev) {
  const action = cleanAction(raw, prev);
  action.url = normalizeActionDestination(action.type, action.url);
  return action;
}

function parseStyleOverrides(raw) {
  if (!isObject(raw)) return {};
  const out = {};
  for (const key of ['backgroundColor', 'hoverBackgroundColor', 'textColor', 'iconColor']) if (HEX.test(raw[key] || '')) out[key] = raw[key].toLowerCase();
  if (Number.isFinite(Number(raw.fontSize))) out.fontSize = numIn(raw.fontSize, 10, 20, 13.5);
  if (Number.isFinite(Number(raw.fontWeight))) out.fontWeight = intIn(raw.fontWeight, 400, 800, 600);
  if (Number.isFinite(Number(raw.buttonSize))) out.buttonSize = intIn(raw.buttonSize, 32, 96, 56);
  if (Number.isFinite(Number(raw.borderRadius))) out.borderRadius = intIn(raw.borderRadius, 0, 9999, 9999);
  if (Number.isFinite(Number(raw.labelPaddingX))) out.labelPaddingX = intIn(raw.labelPaddingX, 4, 48, 16);
  if (SHADOW_OPTIONS.some(item => item.value === raw.shadow)) out.shadow = raw.shadow;
  if (HOVER_EFFECT_OPTIONS.some(item => item.value === raw.hoverEffect)) out.hoverEffect = raw.hoverEffect;
  return out;
}
function cleanIcon(raw, prev) {
  const source = isObject(raw) ? raw : {};
  const base = prev || { source: 'builtin', icon: 'link', assetId: null, url: '', fit: 'contain', size: null, padding: null, mode: 'with_background', colorMode: 'original' };
  const nextSource = ['builtin', 'upload', 'url'].includes(source.source) ? source.source : base.source;
  let url = txt(source.url, 1000, base.url || '');
  if (nextSource === 'url') { try { const u = new URL(url); url = ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { url = ''; } }
  else if (nextSource !== 'url') url = '';
  const optionalNumber = (value, fallback, min, max) => {
    if (value === null || value === undefined || value === '') return fallback === undefined ? null : fallback;
    if (!Number.isFinite(Number(value))) return fallback === undefined ? null : fallback;
    return intIn(value, min, max, fallback === undefined ? null : fallback);
  };
  return {
    source: nextSource,
    icon: CONTACT_ICON_NAMES.includes(source.icon) ? source.icon : base.icon || 'link',
    assetId: source.assetId === null ? null : (txt(source.assetId, 80, base.assetId || '') || null),
    url: nextSource === 'url' ? url : '',
    fit: source.fit === 'cover' ? 'cover' : 'contain',
    size: optionalNumber(source.size, base.size ?? null, 12, 64),
    padding: optionalNumber(source.padding, base.padding ?? null, 0, 28),
    mode: CHANNEL_ICON_MODES.some(item => item.value === source.mode) ? source.mode : base.mode || 'with_background',
    colorMode: CHANNEL_ICON_COLOR_MODES.some(item => item.value === source.colorMode)
      ? source.colorMode : (CHANNEL_ICON_COLOR_MODES.some(item => item.value === base.colorMode) ? base.colorMode : 'original')
  };
}
function cleanChannel(raw, prev, usedIds) {
  const source = isObject(raw) ? raw : {};
  const base = prev || templateToChannel('custom', {});
  const action = cleanAction2(source.action, base.action);
  const icon = cleanIcon(source.icon, base.icon);
  const style = has(source, 'style') ? parseStyleOverrides(source.style) : deepClone(base.style || {});
  const visibility = { desktop: boolIn(source.visibility?.desktop, base.visibility?.desktop !== false), mobile: boolIn(source.visibility?.mobile, base.visibility?.mobile !== false) };
  let id = /^[A-Za-z0-9_-]{3,80}$/.test(source.id || '') ? source.id : base.id || makeContactId('ch');
  if (usedIds.has(id)) id = makeContactId('ch');
  usedIds.add(id);
  const name = txt(source.name, 80, base.name || 'Kênh liên hệ') || txt(source.label, 120) || 'Kênh liên hệ';
  return {
    id, name, label: txt(source.label, 120, base.label || name) || name,
    enabled: boolIn(source.enabled, base.enabled !== false),
    action, icon, style, visibility
  };
}

function cleanLauncher(raw, prev) {
  const source = isObject(raw) ? raw : {};
  const base = prev || DEFAULT_LAUNCHER;
  const pickStr = (key, max) => txt(source[key], max, base[key]);
  const pickNum = (key, min, max) => numIn(source[key], min, max, base[key]);
  const pickInt = (key, min, max) => intIn(source[key], min, max, base[key]);
  const pickBool = key => boolIn(source[key], base[key]);
  const pickColor = key => color(source[key], base[key]);
  const pickEnum = (key, values) => values.includes(source[key]) ? source[key] : base[key];
  return {
    icon: CONTACT_ICON_NAMES.includes(source.icon) ? source.icon : base.icon,
    iconAssetId: has(source, 'iconAssetId') ? (txt(source.iconAssetId, 80) || null) : base.iconAssetId || null,
    openIcon: CONTACT_ICON_NAMES.includes(source.openIcon) ? source.openIcon : base.openIcon,
    openAssetId: has(source, 'openAssetId') ? (txt(source.openAssetId, 80) || null) : base.openAssetId || null,
    imageMode: pickEnum('imageMode', IMAGE_MODE_OPTIONS.map(item => item.value)),
    iconSize: pickInt('iconSize', 14, 52), iconAlign: pickEnum('iconAlign', ['center', 'left', 'right']),
    backgroundColor: pickColor('backgroundColor'), backgroundOpacity: pickNum('backgroundOpacity', 0, 1),
    hoverBackgroundColor: pickColor('hoverBackgroundColor'), iconColor: pickColor('iconColor'),
    width: pickInt('width', 36, 104), height: pickInt('height', 36, 104), borderRadius: pickInt('borderRadius', 0, 9999),
    borderWidth: pickInt('borderWidth', 0, 10), borderColor: pickColor('borderColor'),
    shadow: pickEnum('shadow', SHADOW_OPTIONS.map(item => item.value)),
    hoverEffect: pickEnum('hoverEffect', LAUNCHER_HOVER_OPTIONS.map(item => item.value)), hoverScale: pickNum('hoverScale', 1, 1.3),
    clickAnimation: pickBool('clickAnimation'), openEffect: pickEnum('openEffect', OPEN_EFFECT_OPTIONS.map(item => item.value)),
    changeIconOnOpen: pickBool('changeIconOnOpen'), autoCollapse: pickBool('autoCollapse'), autoCollapseDelayMs: pickInt('autoCollapseDelayMs', 1000, 60000),
    zIndex: pickInt('zIndex', 1, 2147483647), cornerDesktop: pickEnum('cornerDesktop', ['left', 'right']), offsetDesktopX: pickInt('offsetDesktopX', 0, 200),
    offsetDesktopY: pickInt('offsetDesktopY', 0, 200), cornerMobile: pickEnum('cornerMobile', ['left', 'right']), offsetMobileX: pickInt('offsetMobileX', 0, 200), offsetMobileY: pickInt('offsetMobileY', 0, 200)
  };
}
function cleanChannelDefaults(raw, prev) {
  const source = isObject(raw) ? raw : {};
  const base = prev || DEFAULT_CHANNEL_DEFAULTS;
  const pickColor = key => color(source[key], base[key]);
  const pickStr = (key, values) => values.includes(source[key]) ? source[key] : base[key];
  return {
    buttonSize: intIn(source.buttonSize, 32, 96, base.buttonSize), borderRadius: intIn(source.borderRadius, 0, 9999, base.borderRadius),
    fontSize: numIn(source.fontSize, 10, 20, base.fontSize), fontWeight: intIn(source.fontWeight, 400, 800, base.fontWeight),
    textColor: pickColor('textColor'), backgroundColor: pickColor('backgroundColor'), hoverBackgroundColor: pickColor('hoverBackgroundColor'),
    // Cấu hình cũ chưa có iconColor dùng màu chữ để icon thư viện giữ nguyên màu đã cấu hình.
    iconColor: has(source, 'iconColor') ? pickColor('iconColor') : color(source.textColor, base.iconColor),
    logoSize: intIn(source.logoSize, 12, 64, base.logoSize), logoPadding: intIn(source.logoPadding, 0, 28, base.logoPadding),
    labelPaddingX: intIn(source.labelPaddingX, 4, 48, base.labelPaddingX),
    shadow: pickStr('shadow', SHADOW_OPTIONS.map(item => item.value)), hoverEffect: pickStr('hoverEffect', HOVER_EFFECT_OPTIONS.map(item => item.value)),
    gap: intIn(source.gap, 2, 40, base.gap)
  };
}
function cleanAnimation(raw, prev) {
  const source = isObject(raw) ? raw : {};
  const base = prev || DEFAULT_ANIMATION;
  return {
    enabled: boolIn(source.enabled, base.enabled), durationMs: intIn(source.durationMs, 0, 1200, base.durationMs),
    easing: EASING_OPTIONS.some(item => item.value === source.easing) ? source.easing : base.easing
  };
}
function cleanMobile(raw, prev) {
  return { labelMode: 'icon_only' };
}

export function normalizeContactWidget(raw, base, { title = 'Trợ lý AI', primaryColor = '#1f4ed8', avatarAssetId = null } = {}) {
  const prev = base || buildDefaultContactWidget({ title, primaryColor, avatarAssetId });
  const source = isObject(raw) ? raw : {};
  const used = new Set();
  const prevById = new Map((prev.channels || []).map(channel => [channel.id, channel]));
  const rawChannels = Array.isArray(source.channels) ? source.channels : (prev.channels || []);
  const channels = rawChannels.map(channel => cleanChannel(channel, prevById.get(channel?.id) || null, used));
  return {
    mode: CONTACT_MODE_VALUES.includes(source.mode) ? source.mode : prev.mode,
    launcher: cleanLauncher(has(source, 'launcher') ? source.launcher : prev.launcher, prev.launcher),
    channelDefaults: cleanChannelDefaults(has(source, 'channelDefaults') ? source.channelDefaults : prev.channelDefaults, prev.channelDefaults),
    animation: cleanAnimation(has(source, 'animation') ? source.animation : prev.animation, prev.animation),
    mobile: cleanMobile(has(source, 'mobile') ? source.mobile : prev.mobile, prev.mobile),
    channels
  };
}

// Trả về cấu hình runtime đã resolve inheritance: channel.style = widget defaults + channel overrides.
export function resolveContactWidget(raw, { assetUrl = id => '' } = {}) {
  const widget = deepClone(raw || buildDefaultContactWidget({}));
  const storedDefaults = widget.channelDefaults && typeof widget.channelDefaults === 'object' ? widget.channelDefaults : {};
  const defaults = { ...deepClone(DEFAULT_CHANNEL_DEFAULTS), ...storedDefaults };
  if (!has(storedDefaults, 'iconColor')) defaults.iconColor = color(storedDefaults.textColor, DEFAULT_CHANNEL_DEFAULTS.iconColor);
  widget.launcher = { ...deepClone(DEFAULT_LAUNCHER), ...(widget.launcher || {}) };
  widget.launcher.iconUrl = widget.launcher.iconAssetId ? assetUrl(widget.launcher.iconAssetId) : '';
  widget.launcher.openIconUrl = widget.launcher.openAssetId ? assetUrl(widget.launcher.openAssetId) : '';
  widget.channelDefaults = defaults;
  widget.animation = { ...deepClone(DEFAULT_ANIMATION), ...(widget.animation || {}) };
  widget.mobile = deepClone(DEFAULT_MOBILE);
  widget.channels = (widget.channels || []).map(channel => {
    const icon = { colorMode: 'original', ...(channel.icon || {}) };
    if (icon.source === 'upload') icon.url = icon.assetId ? assetUrl(icon.assetId) : '';
    icon.size = icon.size ?? defaults.logoSize;
    icon.padding = icon.padding ?? defaults.logoPadding;
    const rawStyle = channel.style && typeof channel.style === 'object' ? channel.style : {};
    const style = { ...defaults, ...rawStyle };
    if (!has(rawStyle, 'iconColor') && rawStyle.textColor) style.iconColor = rawStyle.textColor;
    return {
      ...channel,
      icon,
      style
    };
  });
  return widget;
}

export function resolvedExternalChannels(widget, device = null) {
  if (!widget?.channels) return [];
  return widget.channels.filter(ch => ch.enabled && ch.action?.type !== 'ai_chat' && ch.action?.url && (!device || ch.visibility?.[device] !== false));
}

export function channelDestination(channel) {
  return channel?.action?.type === 'ai_chat' ? '' : normalizeActionDestination(channel?.action?.type, channel?.action?.url);
}

export function validateContactWidgetForPublish(widget) {
  const errors = [];
  const channels = widget.channels || [];
  const enabledAll = channels.filter(ch => ch.enabled);
  const enabled = widget.mode === 'contact_only' ? enabledAll.filter(ch => ch.action?.type !== 'ai_chat') : enabledAll;
  if (widget.mode !== 'ai_chat') {
    if (!enabled.length) errors.push('Cần ít nhất một kênh liên hệ đang bật cho chế độ đã chọn.');
    for (const channel of enabled) {
      if (channel.action.type === 'ai_chat') continue;
      if (!channelDestination(channel)) errors.push(`Kênh “${channel.label || channel.name}” đang bật nhưng chưa có đích liên hệ hợp lệ.`);
      if (channel.visibility.desktop === false && channel.visibility.mobile === false) errors.push(`Kênh “${channel.label || channel.name}” đang tắt trên cả desktop và mobile.`);
    }
  }
  return errors;
}

export function contactWidgetNeedsAi(widget) {
  if (!widget) return false;
  if (widget.mode === 'ai_chat') return true;
  if (widget.mode === 'contact_only') return false;
  return (widget.channels || []).some(channel => channel.enabled && channel.action?.type === 'ai_chat');
}

export function contactWidgetAiAllowed(widget) {
  if (!widget || widget.mode === 'contact_only') return false;
  if (widget.mode === 'ai_chat') return true;
  return (widget.channels || []).some(channel => channel.enabled && channel.action?.type === 'ai_chat');
}

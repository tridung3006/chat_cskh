import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LAUNCHER, DEFAULT_CHANNEL_DEFAULTS, DEFAULT_ANIMATION, DEFAULT_MOBILE, CHANNEL_TEMPLATES,
  buildDefaultContactWidget, buildContactWidgetFromAppearance, normalizeContactWidget, resolveContactWidget,
  templateToChannel, normalizeActionDestination, validateContactWidgetForPublish, contactWidgetNeedsAi,
  contactWidgetAiAllowed, contrastRatio, pickTextColor, makeContactId, deepClone
} from '../shared/contact-widget.js';

test('Contact Widget defaults: multi-channel launcher, AI channel and three-level inheritance', () => {
  assert.equal(DEFAULT_LAUNCHER.icon, 'phone');
  assert.equal(DEFAULT_LAUNCHER.iconSize, 28);
  assert.equal(DEFAULT_LAUNCHER.width, 64);
  assert.equal(DEFAULT_LAUNCHER.backgroundColor, '#16181d');
  assert.equal(DEFAULT_CHANNEL_DEFAULTS.buttonSize, 56);
  assert.equal(DEFAULT_ANIMATION.durationMs, 300);
  assert.equal(DEFAULT_ANIMATION.easing, 'cubic-bezier(0.22, 1, 0.36, 1)');
  assert.equal(DEFAULT_MOBILE.labelMode, 'show_labels');
  const base = buildDefaultContactWidget({ title: 'Trợ lý Alpha', primaryColor: '#1f4ed8' });
  assert.equal(base.mode, 'multi_channel');
  assert.equal(base.channels.length, 1);
  assert.equal(base.channels[0].action.type, 'ai_chat');
  assert.equal(base.channels[0].label, 'Trợ lý Alpha');
  assert.equal(base.channels[0].style.backgroundColor, '#1f4ed8');
  assert.deepEqual(Object.keys(base).sort(), ['animation', 'channelDefaults', 'channels', 'launcher', 'mobile', 'mode']);
});

test('Contact Widget normalization preserves old channels, unlimited channel list and overrides inheritance', () => {
  const legacyAppearance = {
    title: 'Shop cũ', primaryColor: '#0f766e', position: 'left', offsetX: 24, offsetY: 28,
    assets: { logo: null, avatar: 'avatar-asset', launcher: 'launcher-asset', old: 'ignored' },
    contactChannels: [
      { id: 'legacy-zalo-id', type: 'zalo', label: 'Zalo Shop', href: 'https://zalo.me/0901234567', enabled: true, icon: 'zalo' },
      { id: 'legacy-mess', type: 'messenger', label: 'Messenger Shop', href: 'https://m.me/shoph', enabled: false, icon: 'messenger', iconUrl: '/api/public/assets/w_demo/abc' },
      { id: 'legacy-phone', type: 'hotline', label: 'Hotline', href: '0901234567', enabled: true, icon: 'phone' }
    ]
  };
  const legacy = buildContactWidgetFromAppearance(legacyAppearance, { mode: 'ai_chat' });
  assert.equal(legacy.mode, 'ai_chat');
  assert.equal(legacy.launcher.icon, 'chat');
  assert.equal(legacy.launcher.iconAssetId, 'launcher-asset');
  assert.equal(legacy.launcher.cornerDesktop, 'left');
  assert.equal(legacy.launcher.offsetDesktopX, 24);
  assert.equal(legacy.launcher.offsetDesktopY, 28);
  assert.equal(legacy.channels.length, 4); // AI + 3 legacy contact channels
  assert.equal(legacy.channels[0].icon.assetId, 'avatar-asset');
  assert.deepEqual(legacy.channels.map(channel => channel.label), ['Shop cũ', 'Zalo Shop', 'Messenger Shop', 'Hotline']);
  assert.equal(legacy.channels[1].action.type, 'zalo');
  assert.equal(legacy.channels[1].action.url, 'https://zalo.me/0901234567');
  assert.equal(legacy.channels[2].enabled, false);
  assert.equal(legacy.channels[2].icon.source, 'url');
  assert.equal(legacy.channels[2].icon.url, '/api/public/assets/w_demo/abc');

  // Add 20 arbitrary channels; no hard slice(0, 10) cap may remain.
  const raw = deepClone(legacy);
  raw.mode = 'multi_channel';
  raw.channelDefaults.buttonSize = 48;
  raw.channels.push(...Array.from({ length: 20 }, (_, index) => {
    const channel = templateToChannel('custom', {});
    channel.id = `many-${index}`; channel.name = `Kênh ${index}`; channel.label = `Liên hệ ${index}`;
    channel.action = { type: 'external_url', url: `https://example.com/contact-${index}`, openInNewTab: true };
    if (index === 0) { channel.style.buttonSize = 64; channel.icon.size = 30; channel.icon.padding = 4; channel.style.textColor = '#111827'; }
    else { channel.style = {}; channel.icon.size = null; channel.icon.padding = null; }
    return channel;
  }));
  const normalized = normalizeContactWidget(raw, legacy, { title: 'Shop cũ', primaryColor: '#0f766e' });
  assert.equal(normalized.channels.length, 24);
  assert.equal(new Set(normalized.channels.map(channel => channel.id)).size, 24, 'duplicate IDs are never produced');
  assert.equal(normalized.channelDefaults.buttonSize, 48);
  const resolved = resolveContactWidget(normalized, { assetUrl: id => `/api/public/assets/w_demo/${id}` });
  const inherited = resolved.channels.find(channel => channel.id === 'many-1');
  const custom = resolved.channels.find(channel => channel.id === 'many-0');
  assert.equal(inherited.style.buttonSize, 48, 'channel without override follows changed widget setting');
  assert.equal(inherited.style.fontSize, DEFAULT_CHANNEL_DEFAULTS.fontSize);
  assert.equal(inherited.icon.size, resolved.channelDefaults.logoSize);
  assert.equal(inherited.icon.padding, resolved.channelDefaults.logoPadding);
  assert.equal(custom.style.buttonSize, 64, 'channel-level override survives widget change');
  assert.equal(custom.style.textColor, '#111827');
  assert.equal(custom.icon.size, 30);
  assert.equal(custom.icon.padding, 4);
  assert.equal(resolved.channels[0].icon.url, '/api/public/assets/w_demo/avatar-asset');
  const uploaded = normalized.channels.find(channel => channel.id === 'many-2');
  uploaded.icon = { source: 'upload', assetId: 'asset-xyz', url: '', fit: 'contain', size: null, padding: null, mode: 'with_background' };
  assert.equal(resolveContactWidget(normalized, { assetUrl: id => `/asset/${id}` }).channels.find(channel => channel.id === 'many-2').icon.url, '/asset/asset-xyz');
});

test('Contact action destinations are scheme-safe and support every required action type', () => {
  assert.equal(normalizeActionDestination('phone', '0901 234 567'), 'tel:0901234567');
  assert.equal(normalizeActionDestination('email', 'hotro@example.com'), 'mailto:hotro@example.com');
  assert.equal(normalizeActionDestination('messenger', '@qa-page'), 'https://m.me/qa-page');
  assert.equal(normalizeActionDestination('messenger', 'https://m.me/already'), 'https://m.me/already');
  assert.equal(normalizeActionDestination('zalo', '0901234567'), 'https://zalo.me/0901234567');
  assert.equal(normalizeActionDestination('whatsapp', '84 901 234 567'), 'https://wa.me/84901234567');
  assert.equal(normalizeActionDestination('external_url', 'https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(normalizeActionDestination('custom_url', 'http://example.org/custom'), 'http://example.org/custom');
  assert.equal(normalizeActionDestination('deep_link', 'zalo://conversation'), 'zalo://conversation');
  assert.equal(normalizeActionDestination('deep_link', 'javascript:alert(1)'), '');
  assert.equal(normalizeActionDestination('external_url', 'javascript:alert(1)'), '');
  assert.equal(normalizeActionDestination('external_url', 'data:text/html,<script>'), '');
  assert.equal(normalizeActionDestination('external_url', ''), '');
  assert.equal(normalizeActionDestination('ai_chat', 'https://ignored.example'), '');
  assert.equal(templateToChannel('custom').action.type, 'external_url');
  assert.ok(CHANNEL_TEMPLATES.some(item => item.actionType === 'phone') && CHANNEL_TEMPLATES.some(item => item.actionType === 'email'));
  assert.ok(CHANNEL_TEMPLATES.some(item => item.actionType === 'deep_link') === false, 'no unsafe deep link preset is required');
});

test('Contact publish rules distinguish Contact Only, Multi-channel and AI Chat Only', () => {
  const external = templateToChannel('custom', {});
  external.action.url = 'https://example.com/contact';
  const ai = templateToChannel('ai_chat', { title: 'Bot' });
  const contactOnly = { ...buildDefaultContactWidget({}), mode: 'contact_only', channels: [ai, external] };
  assert.deepEqual(validateContactWidgetForPublish(contactOnly), []);
  assert.equal(contactWidgetNeedsAi(contactOnly), false, 'contact-only never requires AI');
  assert.equal(contactWidgetAiAllowed(contactOnly), false, 'contact-only never allows the public AI endpoint');

  const onlyAiContact = { ...buildDefaultContactWidget({}), mode: 'contact_only', channels: [ai] };
  assert.match(validateContactWidgetForPublish(onlyAiContact).join(' '), /ít nhất một kênh/);
  assert.equal(contactWidgetAiAllowed(onlyAiContact), false);

  const multi = { ...buildDefaultContactWidget({}), mode: 'multi_channel', channels: [ai, external] };
  assert.deepEqual(validateContactWidgetForPublish(multi), []);
  assert.equal(contactWidgetNeedsAi(multi), true);
  assert.equal(contactWidgetAiAllowed(multi), true);
  const multiWithoutAiChannel = { ...multi, channels: [external] };
  assert.equal(contactWidgetNeedsAi(multiWithoutAiChannel), false, 'externally-hosted channels may run without a provider');
  assert.equal(contactWidgetAiAllowed(multiWithoutAiChannel), false);
  const broken = deepClone(multiWithoutAiChannel); broken.channels[0].action.url = 'javascript:alert(1)';
  assert.match(validateContactWidgetForPublish(broken).join(' '), /chưa có đích liên hệ hợp lệ/);
  const empty = { ...multiWithoutAiChannel, channels: [] };
  assert.match(validateContactWidgetForPublish(empty).join(' '), /ít nhất một kênh/);

  const aiOnly = { ...buildDefaultContactWidget({}), mode: 'ai_chat', channels: [ai] };
  assert.deepEqual(validateContactWidgetForPublish(aiOnly), []);
  assert.equal(contactWidgetNeedsAi(aiOnly), true);
  assert.equal(contactWidgetAiAllowed(aiOnly), true);
});

test('Contrast helpers reject low contrast and color analysis keeps readable text', () => {
  assert.ok(Math.abs(contrastRatio('#ffffff', '#000000') - 21) < 0.01);
  assert.equal(pickTextColor('#16181d'), '#ffffff');
  assert.equal(pickTextColor('#ffffff'), '#111827');
  assert.equal(pickTextColor('#facc15'), '#111827');
  assert.ok(contrastRatio('#1f4ed8', pickTextColor('#1f4ed8')) >= 4.5);
  assert.ok(contrastRatio('#0f7a45', pickTextColor('#0f7a45')) >= 4.5);
  assert.ok(makeContactId('ch').startsWith('ch_'));
});

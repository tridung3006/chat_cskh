import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Copy, GripVertical, Layers, Palette, Pencil, Plus, RefreshCw,
  Settings2, Smartphone, Sparkles, Trash2, Upload, X
} from 'lucide-react';
import { api, apiUpload } from '../api';
import type { AssetImageAnalysis, BotDetail, ContactActionType, ContactIconConfig, ContactStyleOverrides, ContactWidgetChannel, ContactWidgetConfig, ContactWidgetMode } from '../types';
import {
  CONTACT_ACTION_TYPES, CONTACT_ICON_NAMES, CONTACT_MODES, CHANNEL_TEMPLATES, CHANNEL_ICON_MODES, IMAGE_MODE_OPTIONS,
  CHANNEL_ICON_COLOR_MODES, EASING_OPTIONS, SHADOW_OPTIONS, HOVER_EFFECT_OPTIONS, LAUNCHER_HOVER_OPTIONS, OPEN_EFFECT_OPTIONS,
  DEFAULT_LAUNCHER, DEFAULT_CHANNEL_DEFAULTS, DEFAULT_ANIMATION, DEFAULT_MOBILE, templateToChannel, normalizeActionDestination,
  actionOpenInNewTab, darkenColor, contrastRatio, makeContactId, deepClone
} from '../../../shared/contact-widget.js';
import { ActionMenu, Button, Drawer, Field, IconButton, Modal, Switch, useToast } from '../ui';
import { cx } from '../utils';

type BuilderGroup = 'mode' | 'launcher' | 'channels' | 'style' | 'motion' | 'position' | 'advanced';
const BUILDER_GROUPS: { id: BuilderGroup; label: string }[] = [
  { id: 'mode', label: 'Chế độ' }, { id: 'launcher', label: 'Nút chính' }, { id: 'channels', label: 'Kênh liên hệ' },
  { id: 'style', label: 'Kiểu dáng kênh' }, { id: 'motion', label: 'Hiệu ứng & Mobile' }, { id: 'position', label: 'Vị trí' }, { id: 'advanced', label: 'Nâng cao' }
];
type UploadAnalysis = AssetImageAnalysis;

const isHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value || '');
const safeFileMime = (file: File) => file.type || (/\.svg$/i.test(file.name) ? 'image/svg+xml' : /\.png$/i.test(file.name) ? 'image/png' : /\.webp$/i.test(file.name) ? 'image/webp' : /\.jpe?g$/i.test(file.name) ? 'image/jpeg' : 'application/octet-stream');
const actionLabel = (type: string) => CONTACT_ACTION_TYPES.find(item => item.value === type)?.label || type;
const destinationHint = (type: ContactActionType) => {
  if (type === 'ai_chat') return 'Không cần URL — bấm kênh sẽ mở cửa sổ chatbot AI.';
  if (type === 'phone') return 'Số điện thoại, ví dụ 0901 234 567. Hệ thống tự tạo liên kết tel:.';
  if (type === 'email') return 'Địa chỉ email, ví dụ hotro@example.com. Hệ thống tự tạo mailto:.';
  if (type === 'messenger') return 'Dán URL Messenger (https://m.me/...) hoặc username để tự tạo liên kết.';
  if (type === 'zalo') return 'Dán URL Zalo (https://zalo.me/...) hoặc số điện thoại.';
  if (type === 'whatsapp') return 'Dán URL WhatsApp hoặc số điện thoại để tự tạo https://wa.me/.';
  if (type === 'deep_link') return 'Chỉ chấp nhận giao thức an toàn: tel:, mailto:, sms:, whatsapp:, zalo:, fb-messenger:, tg:, viber:, line:, weixin:.';
  return 'URL HTTPS đầy đủ, ví dụ https://example.com/lien-he';
};

function ColorInput({ label, value, onChange, disabled = false, hint }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean; hint?: string }) {
  return <Field label={label} hint={hint}><div className="input-affix"><input type="color" value={isHex(value) ? value : '#000000'} disabled={disabled} onChange={event => onChange(event.target.value.toLowerCase())} aria-label={`Chọn ${label.toLowerCase()}`} /><input value={value} maxLength={7} disabled={disabled} onChange={event => onChange(event.target.value.toLowerCase())} aria-label={label} spellCheck={false} /></div></Field>;
}

function AnalysisBox({ analysis, onApplyBackground }: { analysis?: UploadAnalysis | null; onApplyBackground?: () => void }) {
  if (!analysis) return null;
  return (
    <>
      <div className="notice info logo-analysis">
        <Sparkles size={15} aria-hidden />
        <div style={{ minWidth: 0 }}>
          <div><strong>Logo đã được tối ưu:</strong> {analysis.originalWidth}×{analysis.originalHeight} → {analysis.width}×{analysis.height}px{analysis.trimmed ? ' · đã cắt khoảng trống trong suốt thừa' : ''}.</div>
          <div className="row wrap" style={{ gap: 7, marginTop: 5 }}>
            <span className="logo-color-chip"><span className="dot" style={{ background: analysis.suggestedBackgroundColor }} />Nền gợi ý {analysis.suggestedBackgroundColor}</span>
            <span className="logo-color-chip"><span className="dot" style={{ background: analysis.suggestedTextColor }} />Chữ gợi ý {analysis.suggestedTextColor}</span>
            <span className="muted">Tương phản logo/nền {analysis.contrastWithDominant}:1</span>
            {onApplyBackground && <Button variant="secondary" size="xs" onClick={onApplyBackground}>Dùng bộ màu gợi ý</Button>}
          </div>
        </div>
      </div>
      {!analysis.hasTransparency && (
        <div className="notice warning logo-analysis-warning" role="status">
          <AlertTriangle size={15} aria-hidden />
          <div style={{ minWidth: 0 }}>
            <strong>Ảnh upload không có nền trong suốt.</strong>
            <div>Hệ thống giữ nguyên màu và nền của ảnh (không tự xóa màu trắng) để không làm mất chi tiết logo. Nền đục có thể lộ thành hình vuông trên nút tròn; nên thay bằng PNG có nền trong suốt nếu muốn icon hòa vào màu nút, hoặc chủ động dùng chế độ Full Image / đổi màu nền.</div>
          </div>
        </div>
      )}
    </>
  );
}

export function ContactWidgetBuilder({ value, onChange, bot, appearanceTitle, uploadAnalysis, setUploadAnalysis }: {
  value: ContactWidgetConfig; onChange: (next: ContactWidgetConfig) => void; bot: BotDetail; appearanceTitle: string;
  uploadAnalysis: Record<string, UploadAnalysis>; setUploadAnalysis: (updater: (prev: Record<string, UploadAnalysis>) => Record<string, UploadAnalysis>) => void;
}) {
  const toast = useToast();
  const [group, setGroup] = useState<BuilderGroup>('mode');
  const [templateOpen, setTemplateOpen] = useState(false);
  const [channelDraft, setChannelDraft] = useState<ContactWidgetChannel | null>(null);
  const [isNewChannel, setIsNewChannel] = useState(false);
  const [channelError, setChannelError] = useState('');
  const [uploading, setUploading] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [resolvedAssetMeta, setResolvedAssetMeta] = useState<Record<string, UploadAnalysis>>({});
  const requestedAssets = useRef(new Set<string>());
  const launcherFileRef = useRef<HTMLInputElement>(null); const launcherOpenFileRef = useRef<HTMLInputElement>(null); const channelFileRef = useRef<HTMLInputElement>(null);
  const launcher = value.launcher, defaults = value.channelDefaults;
  const set = (patch: Partial<ContactWidgetConfig>) => onChange({ ...value, ...patch });
  const setLauncher = (patch: Partial<typeof launcher>) => onChange({ ...value, launcher: { ...launcher, ...patch } });
  const updateDefaults = (patch: Partial<typeof defaults>) => onChange({ ...value, channelDefaults: { ...defaults, ...patch } });
  const setChannels = (channels: ContactWidgetChannel[]) => onChange({ ...value, channels });
  const assetUrl = (id: string | null | undefined) => id ? `/api/public/assets/${bot.widgetId}/${id}` : '';
  const launcherIconPreview = launcher.iconAssetId ? assetUrl(launcher.iconAssetId) : '';
  const launcherOpenPreview = launcher.openAssetId ? assetUrl(launcher.openAssetId) : '';
  const assetAnalysis = (assetId: string | null | undefined): UploadAnalysis | null => assetId ? (uploadAnalysis[`asset:${assetId}`] || resolvedAssetMeta[assetId] || bot.assetMeta?.[assetId] || null) : null;
  const referencedAssetKey = [...new Set([
    launcher.iconAssetId, launcher.openAssetId,
    ...value.channels.filter(channel => channel.icon?.source === 'upload').map(channel => channel.icon.assetId)
  ].filter((id): id is string => Boolean(id)))].join('|');
  useEffect(() => {
    for (const assetId of referencedAssetKey.split('|').filter(Boolean)) {
      if (assetAnalysis(assetId) || requestedAssets.current.has(assetId)) continue;
      requestedAssets.current.add(assetId);
      api<{ meta: UploadAnalysis }>(`/api/bots/${bot.id}/assets/${assetId}/meta`)
        .then(data => { if (data?.meta) setResolvedAssetMeta(prev => ({ ...prev, [assetId]: data.meta })); })
        .catch(() => {})
        .finally(() => { requestedAssets.current.delete(assetId); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot.id, bot.assetMeta, uploadAnalysis, resolvedAssetMeta, referencedAssetKey]);

  async function uploadProcessed(file: File, kind: string, key: string) {
    const mime = safeFileMime(file);
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(mime)) throw new Error('Chỉ chấp nhận PNG, JPG, JPEG, WebP hoặc SVG.');
    if (file.size > 2 * 1024 * 1024) throw new Error('Ảnh tối đa 2 MB.');
    setUploading(key);
    try {
      const data = await apiUpload<{ assetId: string; url: string; mime: string; width: number; height: number; analysis: UploadAnalysis }>(`/api/bots/${bot.id}/assets/process?kind=${encodeURIComponent(kind)}`, file, { 'Content-Type': 'application/octet-stream', 'x-file-type': mime, 'x-file-name': encodeURIComponent(file.name) });
      setUploadAnalysis(prev => ({ ...prev, [key]: data.analysis, [`asset:${data.assetId}`]: data.analysis }));
      return data;
    } finally { setUploading(null); }
  }
  async function onLauncherFile(file: File | undefined, target: 'main' | 'open') {
    if (!file) return;
    try {
      const data = await uploadProcessed(file, 'contact-launcher', target === 'open' ? 'launcher-open' : 'launcher');
      if (target === 'open') setLauncher({ openAssetId: data.assetId }); else setLauncher({ iconAssetId: data.assetId });
      toast.success('Đã xử lý ảnh và cập nhật nút chính. Bạn có thể đổi màu, kích thước hoặc kiểu hiển thị.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể tải ảnh.'); }
    finally { if (launcherFileRef.current) launcherFileRef.current.value = ''; if (launcherOpenFileRef.current) launcherOpenFileRef.current.value = ''; }
  }
  async function onChannelFile(file: File | undefined) {
    if (!file || !channelDraft) return;
    try {
      const data = await uploadProcessed(file, 'contact-channel', `channel:${channelDraft.id}`);
      setChannelDraft(prev => prev ? ({
        ...prev,
        icon: { ...prev.icon, source: 'upload', assetId: data.assetId, url: '', colorMode: data.analysis.hasTransparency ? (prev.icon.colorMode || 'original') : 'original' }
      }) : prev);
      if (data.analysis.hasTransparency) toast.success('Đã tối ưu logo và giữ nguyên màu gốc/nền trong suốt. Có thể chọn icon đơn sắc bằng CSS mask hoặc dùng bộ màu gợi ý bên dưới.');
      else toast.info('Đã tải ảnh nhưng ảnh không có nền trong suốt. Ảnh được giữ nguyên; xem cảnh báo bên dưới để chọn ảnh phù hợp.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể tải logo.'); }
    finally { if (channelFileRef.current) channelFileRef.current.value = ''; }
  }

  function openAddTemplate(templateId: string) {
    setTemplateOpen(false); setChannelError('');
    if (templateId === 'ai_chat') {
      const existing = value.channels.find(ch => ch.action.type === 'ai_chat');
      if (existing) { toast.info('Đã có kênh AI Chatbot. Đang mở kênh hiện có để chỉnh sửa.'); editChannel(existing); return; }
    }
    const draft = templateToChannel(templateId, { title: appearanceTitle }) as ContactWidgetChannel;
    setChannelDraft(draft); setIsNewChannel(true); setUploadAnalysis(prev => { const next = { ...prev }; delete next[`channel:${draft.id}`]; return next; });
  }
  function editChannel(channel: ContactWidgetChannel) {
    setChannelDraft(deepClone(channel)); setIsNewChannel(false); setChannelError('');
  }
  function closeChannelEditor() { setChannelDraft(null); setChannelError(''); }
  function patchChannelDraft(updater: (prev: ContactWidgetChannel) => ContactWidgetChannel) { setChannelDraft(prev => prev ? updater(prev) : prev); }
  function patchChannelDefaultFields(updater: (prev: ContactWidgetChannel) => ContactWidgetChannel) { patchChannelDraft(updater); }
  function saveChannelDraft() {
    if (!channelDraft) return;
    const draft = deepClone(channelDraft);
    if (!draft.name.trim()) { setChannelError('Nhập tên quản lý cho kênh.'); return; }
    if (!draft.label.trim()) { setChannelError('Nhập tên hiển thị khi hover cho kênh.'); return; }
    if (!draft.visibility.desktop && !draft.visibility.mobile) { setChannelError('Kênh cần hiển thị trên ít nhất một loại thiết bị.'); return; }
    draft.action.url = normalizeActionDestination(draft.action.type, draft.action.url);
    if (draft.enabled && draft.action.type !== 'ai_chat' && !draft.action.url) { setChannelError('Kênh đang bật nhưng chưa có đích liên hệ hợp lệ. Nhập URL/số điện thoại/email đúng định dạng hoặc tắt kênh.'); return; }
    if (draft.action.type === 'ai_chat') { draft.action.url = ''; draft.action.openInNewTab = false; }
    if (draft.icon.source === 'upload' && draft.icon.colorMode === 'monochrome' && analysisForChannel && !analysisForChannel.hasTransparency) {
      setChannelError('Ảnh upload không có nền trong suốt nên không thể tạo icon đơn sắc bằng CSS mask. Chọn PNG nền trong suốt hoặc chuyển hiển thị về “Giữ màu gốc”.'); return;
    }
    const exists = value.channels.some(ch => ch.id === draft.id);
    setChannels(exists ? value.channels.map(ch => ch.id === draft.id ? draft : ch) : [...value.channels, draft]);
    setChannelDraft(null); setChannelError('');
    toast.success(isNewChannel ? `Đã thêm kênh “${draft.label}”. Lưu nháp và publish để áp dụng cho website.` : 'Đã cập nhật kênh liên hệ.');
  }
  function toggleChannel(id: string, enabled: boolean) { setChannels(value.channels.map(ch => ch.id === id ? { ...ch, enabled } : ch)); }
  function duplicateChannel(channel: ContactWidgetChannel) {
    const copy = deepClone(channel); copy.id = makeContactId('ch'); copy.name = `${channel.name} (bản sao)`; copy.label = `${channel.label} (bản sao)`; copy.enabled = false;
    const index = value.channels.findIndex(ch => ch.id === channel.id); const next = [...value.channels]; next.splice(index + 1, 0, copy); setChannels(next); toast.success('Đã nhân bản kênh (ở trạng thái tắt).');
  }
  function removeChannel(channel: ContactWidgetChannel) { setChannels(value.channels.filter(ch => ch.id !== channel.id)); toast.success(`Đã xóa kênh “${channel.label}”.`); }
  function moveChannel(index: number, direction: number) { const target = index + direction; if (target < 0 || target >= value.channels.length) return; const next = [...value.channels]; [next[index], next[target]] = [next[target], next[index]]; setChannels(next); }
  function onDropChannel(targetIndex: number) { if (dragIndex === null || dragIndex === targetIndex) { setDragIndex(null); setDropIndex(null); return; } const next = [...value.channels]; const [moved] = next.splice(dragIndex, 1); next.splice(targetIndex, 0, moved); setChannels(next); setDragIndex(null); setDropIndex(null); }
  function resetLauncher() { onChange({ ...value, launcher: deepClone(DEFAULT_LAUNCHER) }); setUploadAnalysis(prev => { const next = { ...prev }; delete next.launcher; delete next['launcher-open']; return next; }); toast.info('Đã đặt lại nút liên hệ chính về mặc định. Thay đổi mới chỉ trong bản nháp.'); }
  function resetChannelDefaults() { onChange({ ...value, channelDefaults: deepClone(DEFAULT_CHANNEL_DEFAULTS) }); toast.info('Đã đặt lại kiểu dáng kênh mặc định. Các kênh đang kế thừa sẽ dùng giá trị mới.'); }
  function resetAnimation() { onChange({ ...value, animation: deepClone(DEFAULT_ANIMATION), mobile: deepClone(DEFAULT_MOBILE) }); }
  function resetAllContact() { onChange({ mode: 'multi_channel', launcher: deepClone(DEFAULT_LAUNCHER), channelDefaults: deepClone(DEFAULT_CHANNEL_DEFAULTS), animation: deepClone(DEFAULT_ANIMATION), mobile: deepClone(DEFAULT_MOBILE), channels: value.channels.map(ch => ({ ...ch, style: {}, icon: { ...ch.icon, size: null, padding: null, colorMode: 'original' } })) }); toast.info('Đã đặt lại cấu hình chung của Contact Widget. Danh sách kênh được giữ nguyên.'); }

  function updateChannelIcon(patch: Partial<ContactIconConfig>) {
    patchChannelDraft(prev => ({ ...prev, icon: {
      ...prev.icon,
      ...(patch.source && patch.source !== 'upload' ? { colorMode: 'original' as const } : {}),
      ...patch
    } }));
  }
  function updateChannelStyle(patch: Partial<ContactStyleOverrides>) { patchChannelDraft(prev => ({ ...prev, style: { ...prev.style, ...patch } })); }
  function changeChannelActionType(type: ContactActionType) { patchChannelDraft(prev => ({ ...prev, action: { type, url: type === 'ai_chat' ? '' : '', openInNewTab: actionOpenInNewTab(type) } })); }
  const channelOverrides = channelDraft ? (Object.keys(channelDraft.style || {}).length > 0 || channelDraft.icon.size !== null || channelDraft.icon.padding !== null) : false;
  function setChannelOverrides(enabled: boolean) {
    patchChannelDraft(prev => enabled ? ({ ...prev, style: {
      backgroundColor: prev.style.backgroundColor || defaults.backgroundColor, hoverBackgroundColor: prev.style.hoverBackgroundColor || defaults.hoverBackgroundColor,
      textColor: prev.style.textColor || defaults.textColor, iconColor: prev.style.iconColor || prev.style.textColor || defaults.iconColor, fontSize: prev.style.fontSize || defaults.fontSize, fontWeight: prev.style.fontWeight || defaults.fontWeight,
      buttonSize: prev.style.buttonSize || defaults.buttonSize, borderRadius: prev.style.borderRadius ?? defaults.borderRadius, labelPaddingX: prev.style.labelPaddingX ?? defaults.labelPaddingX, shadow: prev.style.shadow || defaults.shadow, hoverEffect: prev.style.hoverEffect || defaults.hoverEffect
    }, icon: { ...prev.icon, size: prev.icon.size ?? defaults.logoSize, padding: prev.icon.padding ?? defaults.logoPadding } }) : ({ ...prev, style: {}, icon: { ...prev.icon, size: null, padding: null } }));
  }
  const channelPreviewUrl = channelDraft ? (channelDraft.icon.source === 'upload' ? assetUrl(channelDraft.icon.assetId) : channelDraft.icon.source === 'url' ? channelDraft.icon.url : '') : '';
  const effectiveChannelBg = channelDraft ? (channelDraft.style.backgroundColor || defaults.backgroundColor) : defaults.backgroundColor;
  const effectiveChannelText = channelDraft ? (channelDraft.style.textColor || defaults.textColor) : defaults.textColor;
  const effectiveChannelIconColor = channelDraft ? (channelDraft.style.iconColor || channelDraft.style.textColor || defaults.iconColor) : defaults.iconColor;
  const channelContrast = contrastRatio(effectiveChannelBg, effectiveChannelText);
  const analysisForChannel = channelDraft?.icon.source === 'upload' ? assetAnalysis(channelDraft.icon.assetId) : null;
  const canMonochrome = Boolean(channelDraft?.icon.source === 'upload' && channelDraft.icon.assetId && analysisForChannel?.hasTransparency && channelDraft.icon.mode !== 'full_image');
  const launcherAnalysis = assetAnalysis(launcher.iconAssetId);
  const launcherOpenAnalysis = assetAnalysis(launcher.openAssetId);

  return (
    <div className="contact-builder">
      <div className="builder-nav" role="tablist" aria-label="Nhóm cấu hình Contact Widget">
        {BUILDER_GROUPS.map(item => <button key={item.id} type="button" role="tab" aria-selected={group === item.id} className={cx('builder-nav-btn', group === item.id && 'active')} onClick={() => setGroup(item.id)}>{item.label}{item.id === 'channels' && <span className="count-badge">{value.channels.length}</span>}</button>)}
      </div>
      <div className="panel-pad builder-panel">
        {group === 'mode' && <div className="stack">
          <div><h3 className="section-title">Chế độ hiển thị widget</h3><p className="section-desc">Chọn hành vi khi khách bấm nút liên hệ nổi. Ba chế độ hoạt động độc lập; thay đổi cần lưu nháp và publish.</p></div>
          <div className="choice-list" role="radiogroup" aria-label="Chế độ hiển thị">
            {CONTACT_MODES.map(item => <button key={item.value} type="button" role="radio" aria-checked={value.mode === item.value} className={cx('choice-item', value.mode === item.value && 'active')} onClick={() => set({ mode: item.value as ContactWidgetMode })}><span className="choice-radio" aria-hidden /> <span><span className="choice-title">{item.label}</span><span className="choice-desc">{item.description}</span></span></button>)}
          </div>
          {value.mode === 'ai_chat' && <div className="notice info"><Sparkles size={15} aria-hidden /><span><strong>AI Chat Only:</strong> nút nổi mở trực tiếp cửa sổ chatbot. Các nút kênh liên hệ không xuất hiện trong menu nổi; chúng vẫn có thể xuất hiện làm kênh hỗ trợ bên trong cuộc trò chuyện.</span></div>}
          {value.mode === 'multi_channel' && <div className="notice info"><Layers size={15} aria-hidden /><span><strong>Multi-channel Contact:</strong> nút nổi mở danh sách kênh liên hệ. Kênh AI Chatbot mở cửa sổ chat; các kênh khác mở URL/gọi điện/email đã cấu hình.</span></div>}
          {value.mode === 'contact_only' && <div className="notice success"><CheckCircle2 size={15} aria-hidden /><span><strong>Contact Only:</strong> chỉ dùng kênh liên hệ, không gọi AI và không cần nhà cung cấp AI/API key/Knowledge Base. Kênh AI Chatbot sẽ không hiển thị ở chế độ này.</span></div>}
          <div className="hint">Có {value.channels.filter(ch => ch.enabled).length} kênh đang bật trên tổng {value.channels.length} kênh. Kênh AI Chatbot hiện có: {value.channels.some(ch => ch.action.type === 'ai_chat') ? 'Có' : 'Chưa có'}.</div>
        </div>}

        {group === 'launcher' && <div className="stack">
          <div className="row between top"><div><h3 className="section-title">Nút liên hệ chính</h3><p className="section-desc">Nút nổi luôn hiển thị trên website theo Display Rules. Có thể dùng icon thư viện hoặc upload ảnh.</p></div><Button variant="ghost" size="sm" icon={RefreshCw} onClick={resetLauncher}>Đặt lại nút chính</Button></div>
          <section className="builder-subsection">
            <h4 className="builder-subtitle">Icon &amp; hình ảnh</h4>
            <div className="form-grid">
              <Field label="Icon thư viện" htmlFor="launcher-icon" hint="Dùng khi chưa upload ảnh hoặc khi xóa logo."><select id="launcher-icon" className="select" value={launcher.icon} onChange={event => setLauncher({ icon: event.target.value })}>{CONTACT_ICON_NAMES.map(name => <option key={name} value={name}>{name}</option>)}</select></Field>
              <Field label="Kiểu hiển thị ảnh" htmlFor="launcher-image-mode"><select id="launcher-image-mode" className="select" value={launcher.imageMode} onChange={event => setLauncher({ imageMode: event.target.value as typeof launcher.imageMode })}>{IMAGE_MODE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select><div className="hint">{IMAGE_MODE_OPTIONS.find(o => o.value === launcher.imageMode)?.description}</div></Field>
              <div className="span-2 logo-upload-row">
                <div className="logo-preview-box">{launcherIconPreview ? <img src={launcherIconPreview} alt="Logo nút chính" /> : <span>{launcher.icon}</span>}</div>
                <div className="grow"><div className="label">Logo / ảnh nút chính</div><div className="hint" style={{ marginTop: 0 }}>PNG, JPG, WebP, SVG · tối đa 2 MB. Hệ thống chỉ cắt viền trong suốt thật, giữ nguyên màu/nền ảnh, chuẩn hóa kích thước và gợi ý màu nền; ảnh không có nền trong suốt sẽ được cảnh báo.</div><div className="row wrap" style={{ marginTop: 7 }}><Button variant="secondary" size="sm" icon={Upload} loading={uploading === 'launcher'} onClick={() => launcherFileRef.current?.click()}>{launcher.iconAssetId ? 'Thay ảnh' : 'Tải ảnh lên'}</Button>{launcher.iconAssetId && <Button variant="ghost" size="sm" icon={X} onClick={() => setLauncher({ iconAssetId: null, imageMode: 'icon_with_background' })}>Xóa ảnh</Button>}</div></div>
                <input ref={launcherFileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={event => onLauncherFile(event.target.files?.[0], 'main')} />
              </div>
              <AnalysisBox analysis={launcherAnalysis} onApplyBackground={() => { if (!launcherAnalysis) return; setLauncher({ backgroundColor: launcherAnalysis.suggestedBackgroundColor, hoverBackgroundColor: darkenColor(launcherAnalysis.suggestedBackgroundColor, 0.14), iconColor: launcherAnalysis.suggestedTextColor }); }} />
              <Field label="Icon khi danh sách đang mở" htmlFor="launcher-open-icon" hint="Chỉ dùng khi bật “Đổi icon khi mở danh sách”."><select id="launcher-open-icon" className="select" value={launcher.openIcon} onChange={event => setLauncher({ openIcon: event.target.value })}>{CONTACT_ICON_NAMES.map(name => <option key={name} value={name}>{name}</option>)}</select></Field>
              <div className="logo-upload-row compact-logo-row"><div className="logo-preview-box small">{launcherOpenPreview ? <img src={launcherOpenPreview} alt="Icon khi mở" /> : <span>{launcher.openIcon}</span>}</div><div className="row wrap"><Button variant="secondary" size="sm" icon={Upload} loading={uploading === 'launcher-open'} onClick={() => launcherOpenFileRef.current?.click()}>Ảnh icon mở</Button>{launcher.openAssetId && <IconButton icon={X} label="Xóa ảnh icon mở" onClick={() => setLauncher({ openAssetId: null })} />}</div><input ref={launcherOpenFileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={event => onLauncherFile(event.target.files?.[0], 'open')} /></div>
              {launcherOpenAnalysis && !launcherOpenAnalysis.hasTransparency && <div className="notice warning span-2" role="status"><AlertTriangle size={15} aria-hidden /><span><strong>Ảnh icon mở danh sách không có nền trong suốt.</strong> Ảnh được giữ nguyên, có thể lộ nền vuông khi nút mở rộng; nên thay bằng PNG trong suốt.</span></div>}
              <Field label="Kích thước icon (px)" htmlFor="launcher-icon-size"><input id="launcher-icon-size" className="input" type="number" min={14} max={52} value={launcher.iconSize} onChange={event => setLauncher({ iconSize: Number(event.target.value) })} /></Field>
              <Field label="Căn chỉnh icon" htmlFor="launcher-icon-align"><select id="launcher-icon-align" className="select" value={launcher.iconAlign} onChange={event => setLauncher({ iconAlign: event.target.value as typeof launcher.iconAlign })}><option value="center">Giữa</option><option value="left">Trái</option><option value="right">Phải</option></select></Field>
              <ColorInput label="Màu icon (icon thư viện)" value={launcher.iconColor} onChange={value => setLauncher({ iconColor: value })} />
            </div>
          </section>
          <section className="builder-subsection">
            <h4 className="builder-subtitle">Màu sắc &amp; kích thước</h4>
            <div className="form-grid">
              <ColorInput label="Màu nền" value={launcher.backgroundColor} onChange={value => setLauncher({ backgroundColor: value })} />
              <ColorInput label="Màu nền khi hover" value={launcher.hoverBackgroundColor} onChange={value => setLauncher({ hoverBackgroundColor: value })} />
              <Field label="Độ mờ nền" htmlFor="launcher-opacity" hint="0 = trong suốt, 1 = đặc. Không ảnh hưởng logo upload."><input id="launcher-opacity" className="input" type="number" min={0} max={1} step={0.05} value={launcher.backgroundOpacity} onChange={event => setLauncher({ backgroundOpacity: Math.max(0, Math.min(1, Number(event.target.value))) })} /></Field>
              <Field label="Đổ bóng" htmlFor="launcher-shadow"><select id="launcher-shadow" className="select" value={launcher.shadow} onChange={event => setLauncher({ shadow: event.target.value as typeof launcher.shadow })}>{SHADOW_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
              <Field label="Chiều rộng (px)" htmlFor="launcher-width"><input id="launcher-width" className="input" type="number" min={36} max={104} value={launcher.width} onChange={event => setLauncher({ width: Number(event.target.value) })} /></Field>
              <Field label="Chiều cao (px)" htmlFor="launcher-height"><input id="launcher-height" className="input" type="number" min={36} max={104} value={launcher.height} onChange={event => setLauncher({ height: Number(event.target.value) })} /></Field>
              <Field label="Bo góc (px)" htmlFor="launcher-radius" hint="9999 = hình tròn/viên thuốc hoàn toàn."><input id="launcher-radius" className="input" type="number" min={0} max={9999} value={launcher.borderRadius} onChange={event => setLauncher({ borderRadius: Number(event.target.value) })} /></Field>
              <Field label="Độ dày viền (px)" htmlFor="launcher-border"><input id="launcher-border" className="input" type="number" min={0} max={10} value={launcher.borderWidth} onChange={event => setLauncher({ borderWidth: Number(event.target.value) })} /></Field>
              <ColorInput label="Màu viền" value={launcher.borderColor} onChange={value => setLauncher({ borderColor: value })} />
            </div>
          </section>
          <section className="builder-subsection">
            <h4 className="builder-subtitle">Tương tác</h4>
            <div className="form-grid">
              <Field label="Hiệu ứng hover" htmlFor="launcher-hover"><select id="launcher-hover" className="select" value={launcher.hoverEffect} onChange={event => setLauncher({ hoverEffect: event.target.value as typeof launcher.hoverEffect })}>{LAUNCHER_HOVER_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
              <Field label="Tỷ lệ phóng to khi hover" htmlFor="launcher-hover-scale" hint="Chỉ áp dụng khi hiệu ứng hover là “Phóng to nhẹ” (1.0–1.3)."><input id="launcher-hover-scale" className="input" type="number" min={1} max={1.3} step={0.01} value={launcher.hoverScale} onChange={event => setLauncher({ hoverScale: Number(event.target.value) })} /></Field>
              <Field label="Hiệu ứng mở/đóng" htmlFor="launcher-open-effect"><select id="launcher-open-effect" className="select" value={launcher.openEffect} onChange={event => setLauncher({ openEffect: event.target.value as typeof launcher.openEffect })}>{OPEN_EFFECT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
              <div className="span-2 row wrap" style={{ gap: 18 }}><Switch checked={launcher.clickAnimation} onChange={value => setLauncher({ clickAnimation: value })} label="Hiệu ứng khi click" /><Switch checked={launcher.changeIconOnOpen} onChange={value => setLauncher({ changeIconOnOpen: value })} label="Đổi icon khi mở danh sách" /></div>
            </div>
          </section>
        </div>}

        {group === 'channels' && <div className="stack">
          <div className="row between top wrap"><div><h3 className="section-title">Kênh liên hệ</h3><p className="section-desc">Mọi nút đều được render động từ dữ liệu này. Kéo thả hoặc dùng menu để sắp xếp; bật/tắt từng kênh độc lập.</p></div><Button variant="primary" size="sm" icon={Plus} onClick={() => setTemplateOpen(true)}>Thêm kênh liên hệ</Button></div>
          {value.channels.length === 0 ? <div className="empty"><div className="empty-icon"><Layers size={18} /></div><div className="empty-title">Chưa có kênh liên hệ</div><p className="empty-desc">Thêm kênh từ template hoặc tạo một kênh hoàn toàn tùy chỉnh. Chế độ contact-only cần ít nhất một kênh đang bật.</p><Button variant="primary" size="sm" icon={Plus} onClick={() => setTemplateOpen(true)}>Thêm kênh đầu tiên</Button></div> : (
            <div className="channel-manager" aria-label="Danh sách kênh liên hệ">
              {value.channels.map((channel, index) => {
                const iconUrl = channel.icon.source === 'upload' ? assetUrl(channel.icon.assetId) : channel.icon.source === 'url' ? channel.icon.url : '';
                const bg = channel.style.backgroundColor || defaults.backgroundColor; const fg = channel.style.textColor || defaults.textColor;
                const aiDuplicate = channel.action.type !== 'ai_chat' && value.mode === 'contact_only';
                return (
                  <div key={channel.id} className={cx('channel-row', dragIndex === index && 'dragging', dropIndex === index && dragIndex !== null && 'drop-target', !channel.enabled && 'disabled')} draggable
                    onDragStart={event => { setDragIndex(index); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', channel.id); }}
                    onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropIndex(index); }}
                    onDragLeave={() => { if (dropIndex === index) setDropIndex(null); }}
                    onDrop={event => { event.preventDefault(); onDropChannel(index); }}
                    onDragEnd={() => { setDragIndex(null); setDropIndex(null); }}
                  >
                    <span className="channel-drag-handle" title="Kéo để sắp xếp" aria-hidden><GripVertical size={16} /></span>
                    <span className="channel-logo" style={{ backgroundColor: bg, color: fg, backgroundImage: channel.icon.mode === 'full_image' && iconUrl ? `url("${iconUrl}")` : undefined, backgroundSize: 'cover', backgroundPosition: 'center' }}>{!iconUrl ? (channel.icon.icon || 'link').slice(0, 1).toUpperCase() : (channel.icon.mode !== 'full_image' ? <img src={iconUrl} alt="" /> : null)}</span>
                    <div className="grow channel-row-text"><div className="row wrap" style={{ gap: 6 }}><span className="strong" style={{ fontSize: 13 }}>{channel.label || channel.name}</span>{channel.action.type === 'ai_chat' && <span className="badge info">AI Chatbot</span>}{aiDuplicate && <span className="badge warning">Ẩn ở Contact Only</span>}{!channel.enabled && <span className="badge neutral">Đang tắt</span>}</div><div className="tiny muted" style={{ marginTop: 3 }}>{channel.name} · {actionLabel(channel.action.type)} · {channel.style.backgroundColor || channel.icon.size !== null || channel.icon.padding !== null ? 'Tùy chỉnh riêng' : 'Kế thừa kiểu dáng chung'}</div></div>
                    <Switch checked={channel.enabled} onChange={checked => toggleChannel(channel.id, checked)} label={`Bật kênh ${channel.label}`} />
                    <Button variant="secondary" size="sm" icon={Pencil} onClick={() => editChannel(channel)}>Chỉnh sửa</Button>
                    <ActionMenu label={`Thao tác kênh ${channel.label}`} items={[
                      { label: 'Nhân bản', icon: Copy, onClick: () => duplicateChannel(channel) },
                      { label: 'Di chuyển lên', disabled: index === 0, onClick: () => moveChannel(index, -1) },
                      { label: 'Di chuyển xuống', disabled: index === value.channels.length - 1, onClick: () => moveChannel(index, 1) },
                      { divider: true }, { label: 'Xóa kênh', icon: Trash2, danger: true, onClick: () => removeChannel(channel) }
                    ]} />
                  </div>
                );
              })}
            </div>
          )}
          <div className="hint">Kênh AI Chatbot dùng cùng một component với mọi kênh khác: bạn có thể upload logo riêng, đổi nhãn “Trợ lý AI của …”, màu nền và hành động vẫn là <strong>Mở AI Chatbot</strong>. Khi kéo-thả, thứ tự trong danh sách cũng là thứ tự từ trên xuống dưới của menu.</div>
        </div>}

        {group === 'style' && <div className="stack">
          <div className="row between top"><div><h3 className="section-title">Kiểu dáng kênh mặc định</h3><p className="section-desc">Cấp Widget Settings. Kênh nào không bật “Tùy chỉnh giao diện riêng” sẽ kế thừa các giá trị này; kênh có override giữ giá trị riêng.</p></div><Button variant="ghost" size="sm" icon={RefreshCw} onClick={resetChannelDefaults}>Đặt lại mặc định</Button></div>
          <div className="form-grid">
            <Field label="Kích thước nút kênh (px)" htmlFor="default-button-size" hint="Áp dụng cho mọi kênh đang kế thừa (32–96)."><input id="default-button-size" className="input" type="number" min={32} max={96} value={defaults.buttonSize} onChange={event => updateDefaults({ buttonSize: Number(event.target.value) })} /></Field>
            <Field label="Bo góc kênh (px)" htmlFor="default-radius" hint="9999 = tròn/viên thuốc."><input id="default-radius" className="input" type="number" min={0} max={9999} value={defaults.borderRadius} onChange={event => updateDefaults({ borderRadius: Number(event.target.value) })} /></Field>
            <Field label="Khoảng cách giữa các kênh (px)" htmlFor="default-gap"><input id="default-gap" className="input" type="number" min={2} max={40} value={defaults.gap} onChange={event => updateDefaults({ gap: Number(event.target.value) })} /></Field>
            <Field label="Đổ bóng nút kênh" htmlFor="default-shadow"><select id="default-shadow" className="select" value={defaults.shadow} onChange={event => updateDefaults({ shadow: event.target.value as typeof defaults.shadow })}>{SHADOW_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
            <Field label="Hiệu ứng hover mặc định" htmlFor="default-hover"><select id="default-hover" className="select" value={defaults.hoverEffect} onChange={event => updateDefaults({ hoverEffect: event.target.value as typeof defaults.hoverEffect })}>{HOVER_EFFECT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
            <Field label="Kích thước logo mặc định (px)" htmlFor="default-logo-size" hint="Mặc định 30px với nút 56px (≈54% đường kính); ảnh PNG/SVG giữ tỷ lệ bằng object-fit: contain."><input id="default-logo-size" className="input" type="number" min={12} max={64} value={defaults.logoSize} onChange={event => updateDefaults({ logoSize: Number(event.target.value) })} /></Field>
            <Field label="Padding logo mặc định (px)" htmlFor="default-logo-padding" hint="Khoảng hở tối thiểu giữa ảnh và mép nút; không tạo nền, viền hay padding phụ trên thẻ img."><input id="default-logo-padding" className="input" type="number" min={0} max={28} value={defaults.logoPadding} onChange={event => updateDefaults({ logoPadding: Number(event.target.value) })} /></Field>
            <Field label="Khoảng đệm ngang của nhãn (px)" htmlFor="default-label-padding" hint="Khoảng đệm hai bên chữ khi pill mở rộng trên desktop; giữ chữ cân giữa phần còn lại của nút."><input id="default-label-padding" className="input" type="number" min={4} max={48} value={defaults.labelPaddingX} onChange={event => updateDefaults({ labelPaddingX: Number(event.target.value) })} /></Field>
            <Field label="Font size mặc định (px)" htmlFor="default-font-size"><input id="default-font-size" className="input" type="number" min={10} max={20} step={0.5} value={defaults.fontSize} onChange={event => updateDefaults({ fontSize: Number(event.target.value) })} /></Field>
            <Field label="Font weight mặc định" htmlFor="default-weight"><select id="default-weight" className="select" value={defaults.fontWeight} onChange={event => updateDefaults({ fontWeight: Number(event.target.value) })}><option value={400}>400 · Regular</option><option value={500}>500 · Medium</option><option value={600}>600 · Semibold</option><option value={700}>700 · Bold</option></select></Field>
            <ColorInput label="Màu chữ mặc định" value={defaults.textColor} onChange={value => updateDefaults({ textColor: value })} />
            <ColorInput label="Màu icon đơn sắc mặc định" value={defaults.iconColor} onChange={value => updateDefaults({ iconColor: value })} />
            <ColorInput label="Màu nền kênh mặc định" value={defaults.backgroundColor} onChange={value => updateDefaults({ backgroundColor: value })} />
            <ColorInput label="Màu nền hover mặc định" value={defaults.hoverBackgroundColor} onChange={value => updateDefaults({ hoverBackgroundColor: value })} />
          </div>
          <div className="notice"><Palette size={15} aria-hidden /><span>Kênh mới tạo từ template có màu thương hiệu riêng (ví dụ Messenger xanh, Zalo xanh); các thuộc tính kích thước, padding, font và hiệu ứng vẫn kế thừa từ đây cho tới khi bạn bật tùy chỉnh riêng cho kênh.</span></div>
        </div>}

        {group === 'motion' && <div className="stack">
          <div className="row between top"><div><h3 className="section-title">Hiệu ứng &amp; trải nghiệm mobile</h3><p className="section-desc">Điều khiển thời lượng và easing của chuyển động. Mobile dùng chung bố cục icon tròn và cấu hình kích thước/màu/khoảng cách với desktop.</p></div><Button variant="ghost" size="sm" icon={RefreshCw} onClick={resetAnimation}>Đặt lại</Button></div>
          <div className="form-grid">
            <div className="span-2"><Switch checked={value.animation.enabled} onChange={checked => set({ animation: { ...value.animation, enabled: checked } })} label="Bật hiệu ứng chuyển động (hover, mở rộng, mở/đóng)" /></div>
            <Field label="Animation duration (ms)" htmlFor="animation-duration" hint="0–1200 ms. Mặc định 300 ms; reduced-motion của hệ điều hành luôn được tôn trọng."><input id="animation-duration" className="input" type="number" min={0} max={1200} step={25} value={value.animation.durationMs} onChange={event => set({ animation: { ...value.animation, durationMs: Number(event.target.value) } })} /></Field>
            <Field label="Easing" htmlFor="animation-easing"><select id="animation-easing" className="select" value={value.animation.easing} onChange={event => set({ animation: { ...value.animation, easing: event.target.value } })}>{EASING_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
          </div>
          <div className="notice info" data-qa="mobile-icon-only-note"><Smartphone size={15} aria-hidden /><span><strong>Mobile luôn hiển thị nút con dạng icon tròn, không tự mở nhãn và không giả lập hover.</strong> Chạm một lần vào icon để thực hiện hành động (mở AI Chatbot, gọi điện, email hoặc URL). Tên kênh chỉ mở rộng khi hover trên desktop; kích thước, màu nền, màu icon, ảnh upload và khoảng cách đều lấy từ cấu hình chung hoặc override của kênh.</span></div>
        </div>}

        {group === 'position' && <div className="stack">
          <div><h3 className="section-title">Vị trí &amp; khoảng cách</h3><p className="section-desc">Có thể đặt vị trí riêng cho desktop và mobile. Widget luôn cố định theo viewport và không làm thay đổi layout website.</p></div>
          <section className="builder-subsection"><h4 className="builder-subtitle">Desktop</h4><div className="form-grid">
            <Field label="Góc đặt widget" htmlFor="corner-desktop"><select id="corner-desktop" className="select" value={launcher.cornerDesktop} onChange={event => setLauncher({ cornerDesktop: event.target.value as 'left' | 'right' })}><option value="right">Bottom-right</option><option value="left">Bottom-left</option></select></Field>
            <Field label="Khoảng cách cạnh ngang (px)" htmlFor="offset-desktop-x"><input id="offset-desktop-x" className="input" type="number" min={0} max={200} value={launcher.offsetDesktopX} onChange={event => setLauncher({ offsetDesktopX: Number(event.target.value) })} /></Field>
            <Field label="Khoảng cách cạnh dưới (px)" htmlFor="offset-desktop-y"><input id="offset-desktop-y" className="input" type="number" min={0} max={200} value={launcher.offsetDesktopY} onChange={event => setLauncher({ offsetDesktopY: Number(event.target.value) })} /></Field>
          </div></section>
          <section className="builder-subsection"><h4 className="builder-subtitle">Mobile</h4><div className="form-grid">
            <Field label="Góc đặt widget" htmlFor="corner-mobile"><select id="corner-mobile" className="select" value={launcher.cornerMobile} onChange={event => setLauncher({ cornerMobile: event.target.value as 'left' | 'right' })}><option value="right">Bottom-right</option><option value="left">Bottom-left</option></select></Field>
            <Field label="Khoảng cách cạnh ngang (px)" htmlFor="offset-mobile-x"><input id="offset-mobile-x" className="input" type="number" min={0} max={200} value={launcher.offsetMobileX} onChange={event => setLauncher({ offsetMobileX: Number(event.target.value) })} /></Field>
            <Field label="Khoảng cách cạnh dưới (px)" htmlFor="offset-mobile-y"><input id="offset-mobile-y" className="input" type="number" min={0} max={200} value={launcher.offsetMobileY} onChange={event => setLauncher({ offsetMobileY: Number(event.target.value) })} /></Field>
          </div></section>
        </div>}

        {group === 'advanced' && <div className="stack">
          <div><h3 className="section-title">Advanced Settings</h3><p className="section-desc">Các thiết lập ít dùng như tự thu gọn, z-index và reset toàn bộ cấu hình liên hệ.</p></div>
          <section className="builder-subsection"><div className="form-grid">
            <div className="span-2"><Switch checked={launcher.autoCollapse} onChange={value => setLauncher({ autoCollapse: value })} label="Tự động thu gọn danh sách kênh sau một khoảng thời gian" /></div>
            <Field label="Thời gian tự thu gọn (ms)" htmlFor="auto-collapse-ms" hint="1000–60000 ms. Timer tạm dừng khi con trỏ đang ở trong danh sách kênh."><input id="auto-collapse-ms" className="input" type="number" min={1000} max={60000} step={500} disabled={!launcher.autoCollapse} value={launcher.autoCollapseDelayMs} onChange={event => setLauncher({ autoCollapseDelayMs: Number(event.target.value) })} /></Field>
            <Field label="z-index của widget" htmlFor="launcher-zindex" hint="1–2147483647. Mặc định 2147483000."><input id="launcher-zindex" className="input" type="number" min={1} max={2147483647} value={launcher.zIndex} onChange={event => setLauncher({ zIndex: Number(event.target.value) })} /></Field>
          </div></section>
          <section className="builder-subsection"><div className="row between wrap"><div><div className="strong small">Đặt lại toàn bộ Contact Widget</div><div className="hint" style={{ marginTop: 3 }}>Khôi phục nút chính, kiểu dáng kênh, animation, mobile về mặc định; giữ nguyên danh sách kênh và nội dung từng kênh.</div></div><Button variant="danger" size="sm" icon={RefreshCw} onClick={resetAllContact}>Đặt lại mặc định</Button></div></section>
        </div>}
      </div>

      <Modal open={templateOpen} onClose={() => setTemplateOpen(false)} title="Thêm kênh liên hệ" description="Chọn template có sẵn hoặc tạo kênh tùy chỉnh hoàn toàn. Bạn có thể đổi tên, logo, màu sắc và hành động sau khi thêm." size="wide">
        <div className="template-grid">
          {CHANNEL_TEMPLATES.map(template => (
            <button key={template.id} type="button" className="template-item" onClick={() => openAddTemplate(template.id)}>
              <span className="template-logo" style={{ backgroundColor: template.backgroundColor, color: template.textColor }}>{template.label.slice(0, 1).toUpperCase()}</span>
              <span style={{ minWidth: 0 }}><span className="template-name">{template.name}</span><span className="template-desc">{template.description}</span></span>
            </button>
          ))}
        </div>
      </Modal>

      <Drawer open={!!channelDraft} onClose={closeChannelEditor} title={isNewChannel ? 'Thêm kênh liên hệ' : 'Chỉnh sửa kênh liên hệ'} description={channelDraft ? `${isNewChannel ? 'Kênh mới' : 'Đang chỉnh sửa'} “${channelDraft.label || channelDraft.name || 'Chưa đặt tên'}”. Cấu hình thay đổi ngay trong Live Preview khi bấm Lưu kênh.` : ''} wide
        footer={channelDraft ? <><Button variant="secondary" onClick={closeChannelEditor}>Hủy</Button><Button variant="primary" loading={uploading === `channel:${channelDraft.id}`} onClick={saveChannelDraft}>Lưu kênh</Button></> : undefined}>
        {channelDraft && <div className="stack">
          {channelError && <div className="error-box" role="alert">{channelError}</div>}
          <div><h3 className="section-title">Thông tin &amp; hành động</h3><p className="section-desc">Tên quản lý chỉ dùng trong Admin; tên hiển thị là chữ xuất hiện khi hover nút.</p></div>
          <div className="form-grid">
            <Field label="Tên quản lý" htmlFor="channel-name"><input id="channel-name" className="input" value={channelDraft.name} maxLength={80} onChange={event => patchChannelDefaultFields(prev => ({ ...prev, name: event.target.value }))} placeholder="Ví dụ: X chính thức" /></Field>
            <Field label="Tên hiển thị khi hover" htmlFor="channel-label"><input id="channel-label" className="input" value={channelDraft.label} maxLength={120} onChange={event => patchChannelDefaultFields(prev => ({ ...prev, label: event.target.value }))} placeholder="Ví dụ: Liên hệ qua X" /></Field>
            <Field label="Hành động khi click" htmlFor="channel-action" className="span-2"><select id="channel-action" className="select" value={channelDraft.action.type} onChange={event => changeChannelActionType(event.target.value as ContactActionType)}>{CONTACT_ACTION_TYPES.map(action => <option key={action.value} value={action.value}>{action.label}</option>)}</select></Field>
            {channelDraft.action.type !== 'ai_chat' && <><Field label="URL / giá trị đích" className="span-2" htmlFor="channel-action-url" hint={destinationHint(channelDraft.action.type)}><input id="channel-action-url" className="input" value={channelDraft.action.url} onChange={event => patchChannelDraft(prev => ({ ...prev, action: { ...prev.action, url: event.target.value } }))} onBlur={() => patchChannelDraft(prev => ({ ...prev, action: { ...prev.action, url: normalizeActionDestination(prev.action.type, prev.action.url) || prev.action.url } }))} placeholder={CONTACT_CHANNEL_TEMPLATE_URL[channelDraft.action.type] || 'https://...'} spellCheck={false} /></Field><div className="span-2"><Switch checked={channelDraft.action.openInNewTab} onChange={checked => patchChannelDraft(prev => ({ ...prev, action: { ...prev.action, openInNewTab: checked } }))} label="Mở trong tab mới (áp dụng cho URL http/https)" disabled={channelDraft.action.type === 'phone' || channelDraft.action.type === 'email' || channelDraft.action.type === 'deep_link'} /></div></>}
            {channelDraft.action.type === 'ai_chat' && <div className="notice info span-2"><Sparkles size={15} aria-hidden /><span>Kênh này mở cửa sổ chatbot AI. Không cần URL; bạn có thể upload logo riêng và đổi tên hiển thị tùy ý. AI Provider/API key được cấu hình riêng trong tab Cấu hình AI.</span></div>}
            <div className="span-2"><div className="label">Hiển thị trên thiết bị</div><div className="row wrap" style={{ gap: 18 }}><Switch checked={channelDraft.visibility.desktop} onChange={checked => patchChannelDraft(prev => ({ ...prev, visibility: { ...prev.visibility, desktop: checked } }))} label="Desktop" /><Switch checked={channelDraft.visibility.mobile} onChange={checked => patchChannelDraft(prev => ({ ...prev, visibility: { ...prev.visibility, mobile: checked } }))} label="Mobile" /></div></div>
            <div className="span-2"><Switch checked={channelDraft.enabled} onChange={checked => patchChannelDraft(prev => ({ ...prev, enabled: checked }))} label="Bật kênh này trong danh sách liên hệ" /></div>
          </div>

          <hr className="divider tight" />
          <div><h3 className="section-title">Logo &amp; hiển thị</h3><p className="section-desc">Chọn icon thư viện, upload logo riêng hoặc dùng URL ảnh. Upload chỉ cắt khoảng trong suốt thật, giữ nguyên màu/nền và tỷ lệ ảnh; hệ thống gợi ý nền/chữ nhưng không tự thay màu nền kênh. Ảnh đục sẽ có cảnh báo.</p></div>
          <div className="logo-upload-row">
            <div className="logo-preview-box" style={{ backgroundColor: effectiveChannelBg, color: effectiveChannelText }}>{channelPreviewUrl ? <img src={channelPreviewUrl} alt="Logo kênh" /> : <span>{channelDraft.icon.icon?.slice(0, 1).toUpperCase() || 'K'}</span>}</div>
            <div className="grow"><div className="label">Nguồn logo</div><div className="segmented" role="group" aria-label="Nguồn logo">{['builtin', 'upload', 'url'].map(source => <button key={source} type="button" className={channelDraft.icon.source === source ? 'active' : ''} onClick={() => updateChannelIcon({ source: source as ContactIconConfig['source'], ...(source === 'builtin' ? { assetId: null, url: '' } : source === 'upload' ? { url: '' } : { assetId: null }) })}>{source === 'builtin' ? 'Thư viện' : source === 'upload' ? 'Upload' : 'URL ảnh'}</button>)}</div>{channelDraft.icon.source === 'builtin' && <select className="select" style={{ marginTop: 8 }} value={channelDraft.icon.icon} onChange={event => updateChannelIcon({ icon: event.target.value })} aria-label="Chọn icon thư viện">{CONTACT_ICON_NAMES.map(name => <option key={name} value={name}>{name}</option>)}</select>}{channelDraft.icon.source === 'upload' && <div className="row wrap" style={{ marginTop: 8 }}><Button variant="secondary" size="sm" icon={Upload} loading={uploading === `channel:${channelDraft.id}`} onClick={() => channelFileRef.current?.click()}>{channelDraft.icon.assetId ? 'Thay logo khác' : 'Chọn ảnh logo'}</Button>{channelDraft.icon.assetId && <Button variant="ghost" size="sm" icon={X} onClick={() => updateChannelIcon({ assetId: null })}>Xóa logo</Button>}<input ref={channelFileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={event => onChannelFile(event.target.files?.[0])} /></div>}{channelDraft.icon.source === 'url' && <input className="input" style={{ marginTop: 8 }} value={channelDraft.icon.url} onChange={event => updateChannelIcon({ url: event.target.value })} placeholder="https://example.com/logo.png" aria-label="URL logo" spellCheck={false} />}</div>
          </div>
          <AnalysisBox analysis={analysisForChannel} onApplyBackground={() => { if (!analysisForChannel) return; const bg = analysisForChannel.suggestedBackgroundColor; updateChannelStyle({ backgroundColor: bg, hoverBackgroundColor: darkenColor(bg, 0.14), textColor: analysisForChannel.suggestedTextColor, iconColor: analysisForChannel.suggestedTextColor }); }} />
          <div className="form-grid">
            <Field label="Chế độ hiển thị logo" htmlFor="channel-icon-mode" className="span-2" hint={CHANNEL_ICON_MODES.find(o => o.value === channelDraft.icon.mode)?.description}><select id="channel-icon-mode" className="select" value={channelDraft.icon.mode} onChange={event => updateChannelIcon({ mode: event.target.value as ContactIconConfig['mode'] })}>{CHANNEL_ICON_MODES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
            <Field label="Cách hiển thị logo (fit)" htmlFor="channel-icon-fit"><select id="channel-icon-fit" className="select" value={channelDraft.icon.fit} onChange={event => updateChannelIcon({ fit: event.target.value as ContactIconConfig['fit'] })}><option value="contain">Giữ tỷ lệ trong khung</option><option value="cover">Phủ đầy khung</option></select></Field>
            <Field label="Màu hiển thị của icon upload" htmlFor="channel-icon-color-mode" className="span-2" hint={canMonochrome ? 'Giữ màu gốc mặc định. Chọn đơn sắc để dùng alpha của PNG trong suốt làm CSS mask, tô bằng màu icon cấu hình bên dưới.' : channelDraft.icon.source === 'upload' && channelDraft.icon.assetId && analysisForChannel && !analysisForChannel.hasTransparency ? 'Ảnh không có nền trong suốt nên chỉ giữ màu gốc; CSS mask sẽ tạo một khối đặc, không tạo icon đơn sắc an toàn. Hãy thay bằng PNG nền trong suốt nếu muốn.' : channelDraft.icon.mode === 'full_image' ? 'Chế độ Full Image dùng toàn bộ ảnh làm nút gốc nên không áp dụng màu mask cho icon.' : 'Chỉ dùng được với ảnh upload có nền trong suốt thực tế và chế độ hiển thị không phải Full Image.'}><select id="channel-icon-color-mode" data-qa="icon-color-mode" className="select" value={channelDraft.icon.colorMode || 'original'} disabled={!canMonochrome} onChange={event => updateChannelIcon({ colorMode: event.target.value as ContactIconConfig['colorMode'] })}>{CHANNEL_ICON_COLOR_MODES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
          </div>

          <hr className="divider tight" />
          <div className="row between top wrap"><div><h3 className="section-title">Giao diện riêng của kênh</h3><p className="section-desc">Mặc định kênh kế thừa kiểu dáng chung. Bật tùy chỉnh riêng để ghi đè màu sắc, kích thước, logo, padding và hiệu ứng cho kênh này.</p></div><Switch checked={channelOverrides} onChange={setChannelOverrides} label={channelOverrides ? 'Đang tùy chỉnh riêng' : `Đang kế thừa (${defaults.buttonSize}px)`} /></div>
          <div className="form-grid">
            <ColorInput label="Màu nền kênh" value={channelDraft.style.backgroundColor || defaults.backgroundColor} onChange={value => updateChannelStyle({ backgroundColor: value })} disabled={!channelOverrides} />
            <ColorInput label="Màu nền khi hover" value={channelDraft.style.hoverBackgroundColor || defaults.hoverBackgroundColor} onChange={value => updateChannelStyle({ hoverBackgroundColor: value })} disabled={!channelOverrides} />
            <ColorInput label="Màu chữ" value={channelDraft.style.textColor || defaults.textColor} onChange={value => updateChannelStyle({ textColor: value })} disabled={!channelOverrides} />
            <ColorInput label="Màu icon" value={effectiveChannelIconColor} onChange={value => updateChannelStyle({ iconColor: value })} disabled={!channelOverrides || (channelDraft.icon.source === 'upload' && channelDraft.icon.colorMode !== 'monochrome')} hint={channelDraft.icon.source === 'upload' && channelDraft.icon.colorMode === 'monochrome' ? 'Màu áp cho CSS mask của icon đơn sắc.' : 'Màu icon thư viện; icon upload giữ màu gốc trừ khi chọn đơn sắc.'} />
            <Field label="Font size (px)" htmlFor="channel-font-size"><input id="channel-font-size" className="input" type="number" min={10} max={20} step={0.5} disabled={!channelOverrides} value={channelDraft.style.fontSize ?? defaults.fontSize} onChange={event => updateChannelStyle({ fontSize: Number(event.target.value) })} /></Field>
            <Field label="Font weight" htmlFor="channel-font-weight"><select id="channel-font-weight" className="select" disabled={!channelOverrides} value={channelDraft.style.fontWeight ?? defaults.fontWeight} onChange={event => updateChannelStyle({ fontWeight: Number(event.target.value) })}><option value={400}>400 · Regular</option><option value={500}>500 · Medium</option><option value={600}>600 · Semibold</option><option value={700}>700 · Bold</option></select></Field>
            <Field label="Button size (px)" htmlFor="channel-button-size"><input id="channel-button-size" className="input" type="number" min={32} max={96} disabled={!channelOverrides} value={channelDraft.style.buttonSize ?? defaults.buttonSize} onChange={event => updateChannelStyle({ buttonSize: Number(event.target.value) })} /></Field>
            <Field label="Border radius (px)" htmlFor="channel-radius"><input id="channel-radius" className="input" type="number" min={0} max={9999} disabled={!channelOverrides} value={channelDraft.style.borderRadius ?? defaults.borderRadius} onChange={event => updateChannelStyle({ borderRadius: Number(event.target.value) })} /></Field>
            <Field label="Label padding ngang (px)" htmlFor="channel-label-padding" hint="Khoảng đệm hai bên chữ khi pill mở rộng trên desktop."><input id="channel-label-padding" className="input" type="number" min={4} max={48} disabled={!channelOverrides} value={channelDraft.style.labelPaddingX ?? defaults.labelPaddingX} onChange={event => updateChannelStyle({ labelPaddingX: Number(event.target.value) })} /></Field>
            <Field label="Đổ bóng" htmlFor="channel-shadow"><select id="channel-shadow" className="select" disabled={!channelOverrides} value={channelDraft.style.shadow ?? defaults.shadow} onChange={event => updateChannelStyle({ shadow: event.target.value as ContactStyleOverrides['shadow'] })}>{SHADOW_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
            <Field label="Hiệu ứng hover" htmlFor="channel-hover"><select id="channel-hover" className="select" disabled={!channelOverrides} value={channelDraft.style.hoverEffect ?? defaults.hoverEffect} onChange={event => updateChannelStyle({ hoverEffect: event.target.value as ContactStyleOverrides['hoverEffect'] })}>{HOVER_EFFECT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
            <Field label="Logo size (px)" htmlFor="channel-logo-size"><input id="channel-logo-size" className="input" type="number" min={12} max={64} disabled={!channelOverrides} value={channelDraft.icon.size ?? defaults.logoSize} onChange={event => updateChannelIcon({ size: Number(event.target.value) })} /></Field>
            <Field label="Logo padding (px)" htmlFor="channel-logo-padding"><input id="channel-logo-padding" className="input" type="number" min={0} max={28} disabled={!channelOverrides} value={channelDraft.icon.padding ?? defaults.logoPadding} onChange={event => updateChannelIcon({ padding: Number(event.target.value) })} /></Field>
          </div>
          {channelOverrides && <div className={cx('notice', channelContrast < 4.5 ? 'warning' : 'success')}>{channelContrast < 4.5 ? <Settings2 size={15} aria-hidden /> : <CheckCircle2 size={15} aria-hidden />}<span>Độ tương phản chữ/nền hiện tại: <strong>{channelContrast.toFixed(2)}:1</strong>. {channelContrast < 4.5 ? 'Khuyến nghị ≥ 4.5:1 để khách đọc rõ tên kênh khi hover.' : 'Đạt ngưỡng dễ đọc (≥ 4.5:1).'}</span></div>}
          {!channelOverrides && <div className="hint">Kênh này đang kế thừa: kích thước {defaults.buttonSize}px · logo {defaults.logoSize}px · padding {defaults.logoPadding}px · chữ {defaults.fontSize}px. Thay đổi ở tab “Kiểu dáng kênh” sẽ tự động áp dụng.</div>}
          <div className="hint">Logo được xử lý ở backend: kiểm tra MIME/chữ ký, rasterize SVG an toàn, chỉ cắt khoảng trong suốt thật, chuẩn hóa tối đa 256px và giữ tỷ lệ/độ trong suốt. Hệ thống không tự xóa màu trắng, không thêm nền/viền/padding cho thẻ img. Bộ màu gợi ý chỉ áp dụng khi bạn chủ động bấm “Dùng bộ màu gợi ý”. Mobile luôn chỉ hiện icon và chạm một lần để hành động; nhãn chỉ hiện khi hover trên desktop.</div>
        </div>}
      </Drawer>
    </div>
  );
}

const CONTACT_CHANNEL_TEMPLATE_URL: Record<string, string> = {
  external_url: 'https://example.com/lien-he', custom_url: 'https://example.com/lien-he', messenger: 'https://m.me/your-page', zalo: 'https://zalo.me/0901234567',
  whatsapp: 'https://wa.me/84901234567', phone: '0901234567', email: 'hotro@example.com', deep_link: 'zalo://...'
};

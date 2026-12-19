import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, ExternalLink, Image as ImageIcon, Link2, Monitor, Palette, Plus, Save, Send, Smartphone, Trash2, Upload, X } from 'lucide-react';
import { api, apiUpload } from '../../api';
import { useDocumentTitle } from '../../hooks';
import type { BotConfig, BotDetail, ContactChannel } from '../../types';
import { cx, formatDate, uid } from '../../utils';
import { Button, Field, IconButton, Segmented, Switch, useToast, UnsavedDialog, useUnsavedChanges } from '../../ui';
import { useBot } from '../../components/BotLayout';
import { ChatPreview } from '../../components/ChatPreview';

type Tab = 'branding' | 'window' | 'channels' | 'rules';
const tabs: { value: Tab; label: string; icon: any }[] = [
  { value: 'branding', label: 'Branding', icon: Palette },
  { value: 'window', label: 'Chat Window', icon: Monitor },
  { value: 'channels', label: 'Kênh liên hệ', icon: Link2 },
  { value: 'rules', label: 'Display Rules', icon: Smartphone }
];
const channelTypes = [{ value: 'zalo', label: 'Zalo' }, { value: 'messenger', label: 'Facebook Messenger' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'hotline', label: 'Hotline' }, { value: 'email', label: 'Email' }, { value: 'custom', label: 'Custom URL' }];
const iconOptions = ['zalo', 'messenger', 'whatsapp', 'hotline', 'email', 'custom', 'chat', 'message-circle', 'phone', 'mail', 'link', 'headset'];
const channelDefaults: Record<string, { label: string; icon: string }> = { zalo: { label: 'Zalo', icon: 'zalo' }, messenger: { label: 'Messenger', icon: 'messenger' }, whatsapp: { label: 'WhatsApp', icon: 'whatsapp' }, hotline: { label: 'Hotline', icon: 'hotline' }, email: { label: 'Email', icon: 'email' }, custom: { label: 'Liên kết', icon: 'link' } };

export function Appearance() {
  const { bot, setBot } = useBot();
  useDocumentTitle(`${bot.name} · Giao diện`);
  const toast = useToast();
  const [draft, setDraft] = useState<BotConfig>(() => structuredClone(bot.draftConfig));
  const [savedString, setSavedString] = useState(() => JSON.stringify(bot.draftConfig));
  const [tab, setTab] = useState<Tab>('branding');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const dirty = JSON.stringify(draft) !== savedString;
  const blocker = useUnsavedChanges(dirty);
  useEffect(() => { setDraft(structuredClone(bot.draftConfig)); setSavedString(JSON.stringify(bot.draftConfig)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [bot.id]);
  const a = draft.appearance;
  const assetUrls = useMemo(() => ({ logo: a.assets.logo ? `/api/public/assets/${bot.widgetId}/${a.assets.logo}` : '', avatar: a.assets.avatar ? `/api/public/assets/${bot.widgetId}/${a.assets.avatar}` : '', launcher: a.assets.launcher ? `/api/public/assets/${bot.widgetId}/${a.assets.launcher}` : '' }), [a.assets, bot.widgetId]);
  const updateAppearance = (patch: Partial<BotConfig['appearance']>) => setDraft(prev => ({ ...prev, appearance: { ...prev.appearance, ...patch } }));
  const updateRules = (patch: Partial<BotConfig['appearance']['displayRules']>) => setDraft(prev => ({ ...prev, appearance: { ...prev.appearance, displayRules: { ...prev.appearance.displayRules, ...patch } } }));
  const updateConversation = (patch: Partial<BotConfig['conversation']>) => setDraft(prev => ({ ...prev, conversation: { ...prev.conversation, ...patch } }));
  const setTheme = (theme: 'light' | 'dark') => updateAppearance(theme === 'dark' ? { theme, backgroundColor: '#17191d', textColor: '#f3f5f8' } : { theme, backgroundColor: '#ffffff', textColor: '#17191d' });
  const setColor = (key: 'primaryColor' | 'backgroundColor' | 'textColor', value: string) => updateAppearance({ [key]: value.toLowerCase() } as any);
  const setChannel = (index: number, patch: Partial<ContactChannel>) => updateAppearance({ contactChannels: a.contactChannels.map((channel, i) => i === index ? { ...channel, ...patch } : channel) });
  const addChannel = () => { if (a.contactChannels.length >= 10) return toast.info('Tối đa 10 kênh liên hệ.'); updateAppearance({ contactChannels: [...a.contactChannels, { id: uid(), type: 'custom', label: 'Liên kết mới', href: '', enabled: true, icon: 'link' }] }); };
  const removeChannel = (index: number) => updateAppearance({ contactChannels: a.contactChannels.filter((_, i) => i !== index) });
  const moveChannel = (index: number, direction: number) => { const target = index + direction; if (target < 0 || target >= a.contactChannels.length) return; const next = [...a.contactChannels]; [next[index], next[target]] = [next[target], next[index]]; updateAppearance({ contactChannels: next }); };
  const onChannelType = (index: number, type: ContactChannel['type']) => { const channel = a.contactChannels[index]; const oldDefault = channelDefaults[channel.type]; const next = channelDefaults[type]; setChannel(index, { type, icon: next.icon, label: !channel.label || channel.label === oldDefault?.label ? next.label : channel.label }); };
  const validate = (): string | null => {
    if (!/^#[0-9a-f]{6}$/i.test(a.primaryColor) || !/^#[0-9a-f]{6}$/i.test(a.backgroundColor) || !/^#[0-9a-f]{6}$/i.test(a.textColor)) return 'Màu sắc phải ở định dạng HEX 6 ký tự, ví dụ #1f4ed8.';
    if (!a.title.trim()) return 'Tên hiển thị trên widget không được để trống.';
    if (!a.displayRules.devices.length) return 'Cần chọn ít nhất một loại thiết bị hiển thị (desktop hoặc mobile).';
    for (const [index, channel] of a.contactChannels.entries()) {
      if (channel.enabled && channel.label.trim() && !channel.href.trim()) return `Kênh “${channel.label}” đang bật nhưng chưa có giá trị liên hệ.`;
    }
    return null;
  };
  const saveDraft = async (): Promise<boolean> => {
    const validation = validate(); if (validation) { toast.error(validation); return false; }
    setSaving(true);
    try {
      const data = await api<{ bot: BotDetail }>(`/api/bots/${bot.id}/config`, { method: 'PATCH', body: JSON.stringify({ config: draft }) });
      setBot(data.bot); setDraft(structuredClone(data.bot.draftConfig)); setSavedString(JSON.stringify(data.bot.draftConfig));
      toast.success('Đã lưu bản nháp giao diện. Preview đang phản ánh nội dung mới nhất.');
      return true;
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể lưu giao diện.'); return false; }
    finally { setSaving(false); }
  };
  const publish = async () => {
    if (dirty && !(await saveDraft())) return;
    setPublishing(true);
    try { const data = await api<{ bot: BotDetail; version: number }>(`/api/bots/${bot.id}/publish`, { method: 'POST', body: JSON.stringify({ note: 'Cập nhật giao diện' }) }); setBot(data.bot); setSavedString(JSON.stringify(data.bot.draftConfig)); toast.success(`Đã publish giao diện mới (v${data.version}).`); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể publish giao diện.'); }
    finally { setPublishing(false); }
  };
  const handleUpload = async (kind: 'logo' | 'avatar' | 'launcher', file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) { toast.error('Chỉ chấp nhận PNG, JPEG, WebP hoặc GIF.'); return; }
    if (file.size > 2 * 1024 * 1024) { toast.error('Ảnh tối đa 2 MB.'); return; }
    setUploading(kind);
    try { const data = await apiUpload<{ assetId: string; url: string }>(`/api/bots/${bot.id}/assets/${kind}`, file, { 'Content-Type': 'application/octet-stream', 'x-file-type': file.type }); updateAppearance({ assets: { ...a.assets, [kind]: data.assetId } }); toast.success('Đã tải ảnh lên. Lưu nháp và publish để áp dụng cho widget.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể tải ảnh lên.'); }
    finally { setUploading(null); if (fileInputs.current[kind]) fileInputs.current[kind]!.value = ''; }
  };
  const setDevices = (value: string, checked: boolean) => updateRules({ devices: checked ? [...new Set([...a.displayRules.devices, value])] : a.displayRules.devices.filter(item => item !== value) });
  const updateUrlLine = (index: number, value: string) => updateRules({ urls: a.displayRules.urls.map((item, i) => i === index ? value : item) });
  const hasCustomIcon = a.contactChannels.some(channel => channel.iconUrl);

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title" style={{ fontSize: 20 }}>Giao diện</h2><p className="page-desc">Tùy chỉnh widget theo từng chatbot. Thay đổi được cập nhật ngay trong Live Preview; widget khách chỉ đổi sau khi publish.</p></div>
        <div className="page-actions"><span className="small muted">{bot.publishedVersion ? `Bản publish v${bot.publishedVersion}` : 'Chưa publish'}</span></div>
      </div>
      <div className="split-view">
        <section className="panel" style={{ overflow: 'hidden' }}>
          <div className="panel-pad-sm" style={{ borderBottom: '1px solid var(--border)', background: 'var(--panel-muted)' }}>
            <div className="subnav">
              {tabs.map(item => <button key={item.value} type="button" className={cx(tab === item.value && 'active')} onClick={() => setTab(item.value)}><item.icon size={15} strokeWidth={1.75} aria-hidden />{item.label}<span className="subnav-count">{item.value === 'channels' ? a.contactChannels.length : item.value === 'rules' ? a.displayRules.devices.length : ''}</span></button>)}
            </div>
          </div>
          <div className="panel-pad">
            {tab === 'branding' && <div className="stack">
              <div><h3 className="section-title">Thương hiệu</h3><p className="section-desc">Tên, ảnh và màu sắc xuất hiện trong cửa sổ chat.</p></div>
              <div className="form-grid">
                <Field label="Tên chatbot" className="span-2" htmlFor="app-title" hint="Hiển thị trên header widget và trong nội dung trò chuyện."><input id="app-title" className="input" value={a.title} maxLength={80} onChange={event => updateAppearance({ title: event.target.value })} /></Field>
                <Field label="Subtitle" className="span-2" htmlFor="app-subtitle" hint="Một dòng mô tả ngắn bên dưới tên, ví dụ “Hỗ trợ trực tuyến”."><input id="app-subtitle" className="input" value={a.subtitle} maxLength={120} onChange={event => updateAppearance({ subtitle: event.target.value })} /></Field>
              </div>
              <div>
                <div className="label">Hình ảnh</div>
                <div className="stack sm">
                  {([['avatar', 'Avatar AI', 'Hiển thị cạnh tên trong header chat'], ['logo', 'Logo thương hiệu', 'Dùng thay avatar khi chưa có ảnh AI'], ['launcher', 'Icon nút mở chat', 'Hiển thị trên nút nổi ở góc màn hình']] as [keyof typeof a.assets, string, string][]).map(([kind, label, hint]) => {
                    const url = assetUrls[kind]; const isUploading = uploading === kind;
                    return <div key={kind} className="panel panel-pad-sm" style={{ display: 'flex', alignItems: 'center', gap: 11, background: '#fafbfc' }}>
                      <div style={{ width: 42, height: 42, borderRadius: kind === 'avatar' ? '50%' : 7, border: '1px solid var(--border)', background: '#fff', overflow: 'hidden', display: 'grid', placeItems: 'center', flexShrink: 0 }}>{url ? <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <ImageIcon size={17} className="muted" aria-hidden />}</div>
                      <div className="grow" style={{ minWidth: 0 }}><div className="strong small">{label}</div><div className="tiny muted">{hint}</div></div>
                      <input ref={el => { fileInputs.current[kind] = el; }} type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: 'none' }} onChange={event => handleUpload(kind, event.target.files?.[0])} />
                      <Button variant="secondary" size="sm" icon={Upload} loading={isUploading} onClick={() => fileInputs.current[kind]?.click()}>{url ? 'Thay ảnh' : 'Tải ảnh'}</Button>
                      {url && <IconButton icon={X} label={`Gỡ ${label}`} onClick={() => updateAppearance({ assets: { ...a.assets, [kind]: null } })} />}
                    </div>;
                  })}
                </div>
                <div className="hint">PNG, JPEG, WebP hoặc GIF, tối đa 2 MB. Ảnh được phục vụ qua URL riêng của chatbot; nên dùng ảnh vuông, nền trong suốt.</div>
              </div>
              <hr className="divider" />
              <div><h3 className="section-title">Màu sắc & typography</h3><p className="section-desc">Dùng một màu nhấn chính; các màu còn lại nên giữ trung tính để dễ đọc.</p></div>
              <div className="form-grid">
                {([['primaryColor', 'Màu chính'], ['backgroundColor', 'Màu nền'], ['textColor', 'Màu chữ']] as const).map(([key, label]) => (
                  <Field key={key} label={label} htmlFor={`color-${key}`}><div className="input-affix"><input type="color" value={/^#[0-9a-f]{6}$/i.test(a[key]) ? a[key] : '#000000'} onChange={event => setColor(key, event.target.value)} aria-label={`Chọn ${label.toLowerCase()}`} /><input id={`color-${key}`} value={a[key]} maxLength={7} onChange={event => setColor(key, event.target.value)} spellCheck={false} /></div></Field>
                ))}
                <Field label="Font chữ" htmlFor="app-font"><select id="app-font" className="select" value={a.font} onChange={event => updateAppearance({ font: event.target.value as BotConfig['appearance']['font'] })}><option value="inter">Inter (khuyến nghị)</option><option value="system">System UI</option><option value="serif">Serif</option></select></Field>
                <Field label="Border radius" className="span-2" htmlFor="app-radius"><div className="range-row"><input id="app-radius" type="range" min={0} max={24} step={1} value={a.borderRadius} onChange={event => updateAppearance({ borderRadius: Number(event.target.value) })} /><span className="range-value">{a.borderRadius}px</span></div></Field>
              </div>
            </div>}
            {tab === 'window' && <div className="stack">
              <div><h3 className="section-title">Cửa sổ chat</h3><p className="section-desc">Kích thước, vị trí, nội dung chào và chế độ sáng/tối của widget.</p></div>
              <div><div className="label">Chế độ giao diện</div><Segmented value={a.theme} options={[{ value: 'light', label: 'Light mode' }, { value: 'dark', label: 'Dark mode' }]} onChange={value => setTheme(value)} /><div className="hint">Đổi chế độ sẽ đặt lại màu nền và màu chữ về bộ màu tương ứng; bạn có thể chỉnh lại trong Branding.</div></div>
              <Field label="Lời chào" htmlFor="app-welcome" hint="Cũng có thể chỉnh trong Cấu hình AI → Conversation Settings. Lời chào hiển thị khi khách mở cửa sổ chat."><textarea id="app-welcome" className="textarea" value={draft.conversation.welcomeMessage} maxLength={500} onChange={event => updateConversation({ welcomeMessage: event.target.value })} /></Field>
              <div className="form-grid">
                <Field label="Chiều rộng (px)" htmlFor="app-width" hint="320–460 px trên desktop."><input id="app-width" className="input" type="number" min={320} max={460} value={a.width} onChange={event => updateAppearance({ width: Number(event.target.value) })} /></Field>
                <Field label="Chiều cao (px)" htmlFor="app-height" hint="460–760 px trên desktop."><input id="app-height" className="input" type="number" min={460} max={760} value={a.height} onChange={event => updateAppearance({ height: Number(event.target.value) })} /></Field>
                <Field label="Vị trí" className="span-2"><Segmented value={a.position} options={[{ value: 'right', label: 'Bottom right' }, { value: 'left', label: 'Bottom left' }]} onChange={value => updateAppearance({ position: value as 'left' | 'right' })} /></Field>
                <Field label="Khoảng cách cạnh ngang (px)" htmlFor="app-offsetx"><input id="app-offsetx" className="input" type="number" min={8} max={60} value={a.offsetX} onChange={event => updateAppearance({ offsetX: Number(event.target.value) })} /></Field>
                <Field label="Khoảng cách cạnh dưới (px)" htmlFor="app-offsety"><input id="app-offsety" className="input" type="number" min={8} max={60} value={a.offsetY} onChange={event => updateAppearance({ offsetY: Number(event.target.value) })} /></Field>
                <Field label="Placeholder ô nhập" className="span-2" htmlFor="app-placeholder"><input id="app-placeholder" className="input" value={a.placeholder} maxLength={100} onChange={event => updateAppearance({ placeholder: event.target.value })} placeholder="Nhập tin nhắn..." /></Field>
              </div>
              <Switch checked={a.showBranding} onChange={value => updateAppearance({ showBranding: value })} label="Hiển thị dòng thương hiệu nền tảng dưới widget" />
            </div>}
            {tab === 'channels' && <div className="stack">
              <div className="row between top"><div><h3 className="section-title">Kênh liên hệ</h3><p className="section-desc">Khách có thể chuyển sang kênh hỗ trợ của bạn. Kênh tắt hoặc thiếu liên kết sẽ không hiển thị.</p></div><Button variant="secondary" size="sm" icon={Plus} onClick={addChannel} disabled={a.contactChannels.length >= 10}>Thêm kênh</Button></div>
              {a.contactChannels.length === 0 ? <div className="notice"><Link2 size={15} aria-hidden /><span>Chưa có kênh liên hệ. Thêm Zalo, Messenger, WhatsApp, hotline, email hoặc URL tùy chỉnh để khách có thể gặp nhân viên khi cần.</span></div> : a.contactChannels.map((channel, index) => (
                <div key={channel.id} className="panel panel-pad-sm" style={{ background: '#fafbfc' }}>
                  <div className="row between" style={{ marginBottom: 9 }}><span className="row strong small"><span className="step-num">{index + 1}</span>{channel.label || 'Kênh chưa đặt tên'}</span><div className="row" style={{ gap: 2 }}><Switch checked={channel.enabled} onChange={value => setChannel(index, { enabled: value })} label={`Bật kênh ${channel.label || index + 1}`} /><IconButton icon={ArrowUp} label="Di chuyển lên" disabled={index === 0} onClick={() => moveChannel(index, -1)} size="sm" /><IconButton icon={ArrowDown} label="Di chuyển xuống" disabled={index === a.contactChannels.length - 1} onClick={() => moveChannel(index, 1)} size="sm" /><IconButton icon={Trash2} label="Xóa kênh" onClick={() => removeChannel(index)} size="sm" /></div></div>
                  <div className="form-grid">
                    <Field label="Loại kênh"><select className="select sm" value={channel.type} onChange={event => onChannelType(index, event.target.value as ContactChannel['type'])}>{channelTypes.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}</select></Field>
                    <Field label="Icon"><select className="select sm" value={channel.icon} onChange={event => setChannel(index, { icon: event.target.value, iconUrl: '' })}>{iconOptions.map(icon => <option key={icon} value={icon}>{icon}{channel.iconUrl && icon === channel.icon ? ' (icon tùy chỉnh từ bản cũ)' : ''}</option>)}</select></Field>
                    <Field label="Nhãn hiển thị"><input className="input sm" value={channel.label} maxLength={60} onChange={event => setChannel(index, { label: event.target.value })} placeholder="Ví dụ: Hotline" /></Field>
                    <Field label="Liên kết / giá trị" hint={channel.type === 'hotline' ? 'Số điện thoại, ví dụ 0901 234 567.' : channel.type === 'email' ? 'Địa chỉ email, ví dụ hotro@example.com.' : 'URL HTTPS đầy đủ.'}><input className="input sm" value={channel.href} onChange={event => setChannel(index, { href: event.target.value })} placeholder={channel.type === 'hotline' ? '0901 234 567' : channel.type === 'email' ? 'hotro@example.com' : channel.type === 'zalo' ? 'https://zalo.me/...' : 'https://...'} /></Field>
                  </div>
                </div>
              ))}
              {hasCustomIcon && <div className="hint">Một số kênh đang dùng icon ảnh tùy chỉnh được di chuyển từ phiên bản cũ. Chọn icon khác trong danh sách nếu muốn thay bằng icon hệ thống.</div>}
              <div className="notice info"><ExternalLink size={15} aria-hidden /><span>Lượt bấm kênh liên hệ được ghi nhận dạng sự kiện ẩn danh để hiển thị trong Analytics. Không lưu nội dung cuộc trò chuyện ngoài nền tảng.</span></div>
            </div>}
            {tab === 'rules' && <div className="stack">
              <div><h3 className="section-title">Quy tắc hiển thị</h3><p className="section-desc">Quyết định widget xuất hiện ở đâu và khi nào trên website. Quy tắc được thực thi ở phía client; domain vẫn được backend kiểm tra.</p></div>
              <div><div className="label">Thiết bị hiển thị</div><div className="row wrap"><label className="checkbox"><input type="checkbox" checked={a.displayRules.devices.includes('desktop')} onChange={event => setDevices('desktop', event.target.checked)} />Desktop</label><label className="checkbox"><input type="checkbox" checked={a.displayRules.devices.includes('mobile')} onChange={event => setDevices('mobile', event.target.checked)} />Mobile</label></div><div className="hint">Mobile được xác định theo chiều rộng màn hình dưới 768 px.</div></div>
              <div><div className="label">Phạm vi URL</div><Segmented value={a.displayRules.urlMode} options={[{ value: 'all', label: 'Toàn bộ website' }, { value: 'include', label: 'Chỉ các URL' }, { value: 'exclude', label: 'Loại trừ URL' }]} onChange={value => updateRules({ urlMode: value as BotConfig['appearance']['displayRules']['urlMode'] })} /></div>
              {a.displayRules.urlMode !== 'all' && <Field label={a.displayRules.urlMode === 'include' ? 'Chỉ hiển thị trên các URL' : 'Loại trừ các URL'} hint="Mỗi dòng một đường dẫn hoặc mẫu URL, ví dụ /collections/* hoặc https://example.com/sale*. Dấu * là ký tự đại diện. Tối đa 30 dòng.">
                <div className="stack sm">{a.displayRules.urls.map((url, index) => <div className="row" key={index}><input className="input" value={url} onChange={event => updateUrlLine(index, event.target.value)} placeholder={index === 0 ? '/collections/*' : '/blog/*'} /><IconButton icon={X} label="Xóa URL" onClick={() => updateRules({ urls: a.displayRules.urls.filter((_, i) => i !== index) })} /></div>)}<div><Button variant="secondary" size="sm" icon={Plus} disabled={a.displayRules.urls.length >= 30} onClick={() => updateRules({ urls: [...a.displayRules.urls, ''] })}>Thêm mẫu URL</Button></div></div>
              </Field>}
              <div className="form-grid">
                <Field label="Tự động mở sau (giây)" htmlFor="rules-autoopen" hint="0 = không tự mở. Tối đa 120 giây; widget vẫn có thể mở bằng nút nổi."><input id="rules-autoopen" className="input" type="number" min={0} max={120} value={a.displayRules.autoOpenSeconds} onChange={event => updateRules({ autoOpenSeconds: Number(event.target.value) })} /></Field>
              </div>
              <div className="panel panel-pad-sm" style={{ background: '#fafbfc' }}>
                <Switch checked={a.displayRules.onlyBusinessHours} onChange={value => updateRules({ onlyBusinessHours: value })} label="Chỉ hiển thị widget trong giờ làm việc" />
                <div className="hint">{draft.conversation.businessHours.enabled ? `Đang dùng lịch ${draft.conversation.businessHours.start}–${draft.conversation.businessHours.end}, ${draft.conversation.businessHours.timezone}, các ngày ${draft.conversation.businessHours.days.length ? draft.conversation.businessHours.days.join(', ') : 'chưa chọn'}. Chỉnh sửa trong Cấu hình AI → Conversation Settings → Giờ làm việc.` : 'Giờ làm việc đang tắt trong Cấu hình AI → Conversation Settings. Tùy chọn này sẽ không có hiệu lực cho đến khi bật lịch làm việc.'}</div>
              </div>
            </div>}
          </div>
        </section>
        <aside className="preview-stage" aria-label="Live Preview">
          <div className="preview-toolbar"><span className="preview-toolbar-label"><span className="dot" style={{ background: '#1f8a62' }} />Live Preview</span><Segmented value={device} options={[{ value: 'desktop', label: 'Desktop', icon: Monitor }, { value: 'mobile', label: 'Mobile', icon: Smartphone }]} onChange={value => setDevice(value)} /></div>
          {!a.displayRules.devices.includes(device) && <div className="notice warning" style={{ margin: '10px 12px 0' }}><AlertCircle size={15} aria-hidden /><span>Widget đang được cấu hình ẩn trên thiết bị này theo Display Rules.</span></div>}
          {a.displayRules.urlMode === 'include' && <div className="notice" style={{ margin: '10px 12px 0' }}><AlertCircle size={15} aria-hidden /><span>Chỉ hiển thị trên {a.displayRules.urls.filter(Boolean).length} mẫu URL. Preview không xét URL hiện tại của trang quản trị.</span></div>}
          <div className={cx('preview-canvas', device)}>
            <ChatPreview config={draft} device={device} assetUrls={assetUrls} />
          </div>
          <div className="preview-stage-foot" style={{ padding: '9px 12px', borderTop: '1px solid var(--border)', background: '#f8f9fa', fontSize: 12, color: 'var(--muted)', display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><span>Bản xem trước từ cấu hình đang chỉnh sửa</span><span>{a.width} × {a.height}px · {a.position === 'right' ? 'góc phải' : 'góc trái'}</span></div>
        </aside>
      </div>
      <div className="save-bar" role="region" aria-label="Lưu thay đổi giao diện">
        <div className="state">{dirty ? <><span className="dot" style={{ background: '#c58a1d' }} />Có thay đổi chưa lưu trong giao diện</> : <><CheckCircle2 size={14} style={{ color: 'var(--success)' }} />Bản nháp đã được lưu · {formatDate(bot.draftUpdatedAt)}</>}</div>
        <div className="actions"><Button variant="secondary" icon={Save} loading={saving} disabled={!dirty || publishing} onClick={saveDraft}>Lưu nháp</Button><Button variant="primary" icon={Send} loading={publishing || saving} onClick={publish}>Publish</Button></div>
      </div>
      <UnsavedDialog blocker={blocker} />
    </>
  );
}

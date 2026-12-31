import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Clock3, Database, GripVertical, History, Mail, Pencil, Plus, RefreshCw, Save, Send, Smartphone, Monitor, Trash2, X } from 'lucide-react';
import { api } from '../../api';
import { useAsyncData, useDocumentTitle } from '../../hooks';
import type { BotConfig, BotDetail, LeadConsentVersion, LeadEmailSettings, LeadField, LeadFieldOption, LeadFieldType } from '../../types';
import {
  LEAD_FIELD_TYPES, LEAD_FIELD_TYPE_LABELS, LEAD_CHOICE_TYPES, newLeadField, newLeadOption,
  buildDefaultConsentContent, defaultEmailNotificationSettings, validateLeadCaptureForPublish
} from '../../../../shared/lead-capture.js';
import { contactWidgetNeedsAi } from '../../../../shared/contact-widget.js';
import { formatDate, formatNumber, cx } from '../../utils';
import { Badge, Button, ConfirmDialog, Field, IconButton, PageHeader, Segmented, SkeletonRows, Switch, useToast, UnsavedDialog, useUnsavedChanges } from '../../ui';
import { useBot } from '../../components/BotLayout';
import { ContactWidgetPreview } from '../../components/ContactWidgetPreview';

type Tab = 'form' | 'consent' | 'email';
type EmailFormState = {
  apiKey: string; senderName: string; senderEmail: string; recipientText: string; ccText: string; bccText: string;
  subjectTemplate: string; templateHtml: string;
};

const fieldTypes = LEAD_FIELD_TYPES as LeadFieldType[];
const fieldTypeLabels = LEAD_FIELD_TYPE_LABELS as Record<LeadFieldType, string>;
const choiceTypes = new Set(LEAD_CHOICE_TYPES as string[]);
const splitEmails = (value: string) => value.split(/[\n,;]+/).map(item => item.trim()).filter(Boolean);
const emailFormFrom = (settings: Partial<LeadEmailSettings>): EmailFormState => ({
  apiKey: '', senderName: settings.senderName || '', senderEmail: settings.senderEmail || '',
  recipientText: (settings.recipientEmails || []).join('\n'), ccText: (settings.ccEmails || []).join('\n'), bccText: (settings.bccEmails || []).join('\n'),
  subjectTemplate: settings.subjectTemplate || defaultEmailNotificationSettings().subjectTemplate,
  templateHtml: settings.templateHtml || defaultEmailNotificationSettings().templateHtml
});
const emailComparable = (settings: Partial<LeadEmailSettings>) => JSON.stringify(emailFormFrom(settings));
const emailPayload = (form: EmailFormState) => ({
  ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}), senderName: form.senderName, senderEmail: form.senderEmail,
  recipientEmails: splitEmails(form.recipientText), ccEmails: splitEmails(form.ccText), bccEmails: splitEmails(form.bccText),
  subjectTemplate: form.subjectTemplate, templateHtml: form.templateHtml
});
const legalPolicyUrl = 'https://congbao.chinhphu.vn/van-ban/luat-so-91-2025-qh15-45578.htm';
const PREVIEW_DEBOUNCE_MS = 400;

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function LeadCapture() {
  const { bot, setBot } = useBot();
  useDocumentTitle(`${bot.name} · Lead Capture Form`);
  const toast = useToast();
  const [draft, setDraft] = useState<BotConfig>(() => structuredClone(bot.draftConfig));
  const [savedString, setSavedString] = useState(() => JSON.stringify(bot.draftConfig));
  const [tab, setTab] = useState<Tab>('form');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [newType, setNewType] = useState<LeadFieldType>('text');
  const [dragId, setDragId] = useState<string | null>(null);
  const [deleteField, setDeleteField] = useState<LeadField | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [emailForm, setEmailForm] = useState<EmailFormState>(emailFormFrom(defaultEmailNotificationSettings()));
  const [emailBaseline, setEmailBaseline] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message?: string; error?: { code: string; message: string }; testedAt?: string; recipientCount?: number } | null>(null);
  const emailState = useAsyncData(() => api<{ emailSettings: LeadEmailSettings }>(`/api/bots/${bot.id}/lead-capture/email-settings`), [bot.id]);
  const versionsState = useAsyncData(() => api<{ versions: LeadConsentVersion[]; publishedVersion: number }>(`/api/bots/${bot.id}/lead-capture/consent-versions`), [bot.id]);
  useEffect(() => { setDraft(structuredClone(bot.draftConfig)); setSavedString(JSON.stringify(bot.draftConfig)); setExpanded(null); setDeleteField(null); }, [bot.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const settings = emailState.data?.emailSettings;
    if (!settings) return;
    const next = emailFormFrom(settings); setEmailForm(next); setEmailBaseline(JSON.stringify(next)); setTestResult(null);
  }, [emailState.data?.emailSettings]);
  const lc = draft.leadCapture;
  const draftDirty = JSON.stringify(draft) !== savedString;
  const emailDirty = Boolean(emailState.data?.emailSettings) && JSON.stringify(emailForm) !== emailBaseline;
  const dirty = draftDirty || emailDirty;
  const blocker = useUnsavedChanges(dirty);
  const hasAi = contactWidgetNeedsAi(draft.appearance.contactWidget);
  const previewConfig = useMemo(() => ({ ...draft, leadCapture: { ...draft.leadCapture, enabled: true } }), [draft]);
  // Keep the editable controls mounted while the live preview catches up after typing stops.
  const debouncedPreviewConfig = useDebouncedValue(previewConfig, PREVIEW_DEBOUNCE_MS);

  const updateLead = (patch: Partial<BotConfig['leadCapture']>) => setDraft(prev => ({ ...prev, leadCapture: { ...prev.leadCapture, ...patch } }));
  const updatePrivacy = (patch: Partial<BotConfig['leadCapture']['privacy']>) => setDraft(prev => ({ ...prev, leadCapture: { ...prev.leadCapture, consentApproved: false, privacy: { ...prev.leadCapture.privacy, ...patch } } }));
  const updateConsent = (patch: Partial<BotConfig['leadCapture']['consent']>) => setDraft(prev => ({ ...prev, leadCapture: { ...prev.leadCapture, consentApproved: false, consent: { ...prev.leadCapture.consent, ...patch } } }));
  const updateFields = (mutator: (fields: LeadField[]) => LeadField[]) => setDraft(prev => ({ ...prev, leadCapture: { ...prev.leadCapture, consentApproved: false, fields: mutator(prev.leadCapture.fields) } }));
  const updateField = (fieldId: string, patch: Partial<LeadField>) => updateFields(fields => fields.map(field => field.id === fieldId ? { ...field, ...patch } : field));
  const moveField = (sourceId: string, targetId: string) => {
    if (!sourceId || sourceId === targetId) return;
    updateFields(fields => {
      const sourceIndex = fields.findIndex(field => field.id === sourceId); const targetIndex = fields.findIndex(field => field.id === targetId);
      if (sourceIndex < 0 || targetIndex < 0) return fields;
      const next = [...fields]; const [moved] = next.splice(sourceIndex, 1); next.splice(targetIndex, 0, moved); return next;
    });
  };
  const addField = () => {
    if (!bot.canEdit || lc.fields.length >= 30) return;
    const field = newLeadField(newType) as LeadField;
    updateFields(fields => [...fields, field]); setExpanded(field.id); setNewType('text');
  };
  const changeFieldType = (field: LeadField, type: LeadFieldType) => {
    const current = field.options || [];
    updateField(field.id, { type, options: choiceTypes.has(type) ? (current.length ? current : [newLeadOption('Lựa chọn 1') as LeadFieldOption]) : [] });
  };
  const regenerateConsent = () => {
    const generated = buildDefaultConsentContent(draft.leadCapture, {
      recipientEmails: splitEmails(emailForm.recipientText), ccEmails: splitEmails(emailForm.ccText), bccEmails: splitEmails(emailForm.bccText)
    });
    setDraft(prev => ({ ...prev, leadCapture: { ...prev.leadCapture, consentApproved: false, consent: { ...prev.leadCapture.consent, ...generated } } }));
    toast.info('Đã tạo nội dung mẫu từ cấu hình hiện tại. Hãy đọc lại, chỉnh sửa nếu cần rồi chủ động phê duyệt.');
  };

  const saveDraft = async (announce = true): Promise<boolean> => {
    if (!bot.canEdit) { toast.error('Bạn chỉ có quyền xem chatbot này.'); return false; }
    setSaving(true);
    try {
      const data = await api<{ bot: BotDetail }>(`/api/bots/${bot.id}/config`, { method: 'PATCH', body: JSON.stringify({ config: draft }) });
      const next = structuredClone(data.bot.draftConfig);
      setBot(data.bot); setDraft(next); setSavedString(JSON.stringify(next));
      if (announce) toast.success('Đã lưu cấu hình Lead Capture.');
      return true;
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể lưu Lead Capture.'); return false; }
    finally { setSaving(false); }
  };
  const saveEmail = async (announce = true): Promise<boolean> => {
    if (!bot.canManage) { toast.error('Chỉ quản trị viên mới có thể cấu hình Resend API key.'); return false; }
    setEmailSaving(true);
    try {
      const data = await api<{ emailSettings: LeadEmailSettings }>(`/api/bots/${bot.id}/lead-capture/email-settings`, { method: 'PUT', body: JSON.stringify(emailPayload(emailForm)) });
      const next = emailFormFrom(data.emailSettings); setEmailForm(next); setEmailBaseline(JSON.stringify(next));
      emailState.setData({ emailSettings: data.emailSettings });
      if (announce) toast.success('Đã lưu cấu hình Email Notification.');
      return true;
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể lưu cấu hình email.'); return false; }
    finally { setEmailSaving(false); }
  };
  const publish = async () => {
    if (!bot.canEdit || publishing) return;
    const errors = validateLeadCaptureForPublish(draft.leadCapture, { hasAi });
    if (errors.length) { toast.error(errors[0]); setTab('form'); return; }
    setPublishing(true);
    try {
      if (draftDirty && !(await saveDraft(false))) return;
      if (emailDirty && !(await saveEmail(false))) return;
      const data = await api<{ bot: BotDetail; version: number }>(`/api/bots/${bot.id}/publish`, { method: 'POST', body: JSON.stringify({ note: 'Publish Lead Capture Form' }) });
      const next = structuredClone(data.bot.draftConfig); setBot(data.bot); setDraft(next); setSavedString(JSON.stringify(next));
      await versionsState.reload(true);
      toast.success(`Đã publish phiên bản v${data.version}. Nội dung đồng ý hiện hành đã được lưu phiên bản bất biến cho các lead mới.`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể publish Lead Capture.'); }
    finally { setPublishing(false); }
  };
  const runEmailTest = async () => {
    if (!bot.canManage) { toast.error('Chỉ quản trị viên mới có thể gửi email thử.'); return; }
    if (emailDirty && !(await saveEmail(false))) return;
    setTestingEmail(true); setTestResult(null);
    try {
      const data = await api<{ ok: boolean; message?: string; error?: { code: string; message: string }; testedAt?: string; recipientCount?: number }>(`/api/bots/${bot.id}/lead-capture/email-settings/test`, { method: 'POST', body: '{}' });
      setTestResult(data);
      if (data.ok) toast.success(data.message || 'Đã gửi email thử.'); else toast.error(data.error?.message || 'Gửi email thử thất bại.');
      await emailState.reload(true);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể gửi email thử.'); }
    finally { setTestingEmail(false); }
  };

  return (
    <>
      <PageHeader title="Lead Capture Form" description="Thu thập thông tin khách hàng trực tiếp trong chatbot, có sự đồng ý dữ liệu cá nhân và gửi thông báo nội bộ qua Resend."
        actions={<div className="row"><span className="small muted">{bot.publishedVersion ? `Phiên bản publish v${bot.publishedVersion}` : 'Chưa publish Lead Capture'}</span><Badge tone={lc.enabled ? 'success' : 'neutral'} dot>{lc.enabled ? 'Đang bật' : 'Đang tắt'}</Badge></div>} />
      {!bot.canEdit && <div className="notice" style={{ marginBottom: 14 }}><AlertCircle size={15} aria-hidden /><span>Bạn chỉ có quyền xem cấu hình Lead Capture. Không thể lưu thay đổi.</span></div>}
      <div className="split-view">
        <section className="panel" style={{ overflow: 'hidden' }}>
          <div className="panel-pad-sm" style={{ borderBottom: '1px solid var(--border)', background: 'var(--panel-muted)' }}>
            <div className="subnav appearance-tabs" role="tablist" aria-label="Nhóm cấu hình Lead Capture">
              {([['form', 'Form & giao diện', Database], ['consent', 'Đồng ý dữ liệu cá nhân', CheckCircle2], ['email', 'Email Notification', Mail]] as [Tab, string, any][]).map(([value, label, Icon]) =>
                <button key={value} type="button" role="tab" aria-selected={tab === value} className={cx(tab === value && 'active')} onClick={() => setTab(value)}><Icon size={15} strokeWidth={1.75} aria-hidden />{label}</button>)}
            </div>
          </div>
          <div className="panel-pad">
            {tab === 'form' && <>
              <div className="stack">
                <section className="panel">
                  <div className="panel-head"><div><h2 className="section-title">Cấu hình chung</h2><p className="section-desc">Điều khiển hiển thị và toàn bộ nội dung khách hàng nhìn thấy. Không nội dung nào bị hard-code trong widget.</p></div><Badge tone={lc.enabled ? 'success' : 'neutral'} dot>{lc.enabled ? 'Bật' : 'Tắt'}</Badge></div>
                  <div className="panel-pad stack">
                    <Switch checked={lc.enabled} onChange={value => updateLead({ enabled: value })} label="Bật thu thập thông tin khách hàng trong chatbot" disabled={!bot.canEdit} />
                    <div className="hint">Khi bật, một button được đặt trong footer khung chat. Form không tự mở và khách có thể đóng để tiếp tục trò chuyện. Cần publish thì thay đổi mới chạy trên widget khách.</div>
                    {lc.enabled && !hasAi && <div className="notice warning"><AlertCircle size={15} aria-hidden /><span>Lead Capture chỉ dùng được khi chatbot có kênh AI Chat đang bật. Vào tab Giao diện → Contact Widget để bật AI Chat, hoặc tắt tính năng này trước khi publish.</span></div>}
                    <div className="form-grid">
                      <Field label="Nội dung button" htmlFor="lc-button" hint="Ví dụ mặc định: “Để lại thông tin tư vấn”."><input id="lc-button" className="input" maxLength={80} value={lc.buttonText} disabled={!bot.canEdit} onChange={event => updateLead({ buttonText: event.target.value })} /></Field>
                      <Field label="Tiêu đề form" htmlFor="lc-title"><input id="lc-title" className="input" maxLength={120} value={lc.title} disabled={!bot.canEdit} onChange={event => updateLead({ title: event.target.value })} /></Field>
                      <Field label="Mô tả form" htmlFor="lc-description" className="span-2"><textarea id="lc-description" className="textarea" maxLength={1000} rows={2} value={lc.description} disabled={!bot.canEdit} onChange={event => updateLead({ description: event.target.value })} /></Field>
                      <Field label="Button gửi thông tin" htmlFor="lc-submit"><input id="lc-submit" className="input" maxLength={80} value={lc.submitText} disabled={!bot.canEdit} onChange={event => updateLead({ submitText: event.target.value })} /></Field>
                      <Field label="Thông báo sau khi gửi thành công" htmlFor="lc-success"><input id="lc-success" className="input" maxLength={1000} value={lc.successMessage} disabled={!bot.canEdit} onChange={event => updateLead({ successMessage: event.target.value })} /></Field>
                    </div>
                  </div>
                </section>
                <section className="panel">
                  <div className="panel-head"><div><h2 className="section-title">Form Builder</h2><p className="section-desc">Thêm, sửa, xóa, bật/tắt, kéo thả hoặc dùng nút mũi tên để đổi thứ tự. Mỗi trường có ID ổn định; thay đổi cấu hình không làm mất dữ liệu lead cũ.</p></div><Badge>{formatNumber(lc.fields.filter(field => field.enabled).length)} đang bật / {formatNumber(lc.fields.length)} trường</Badge></div>
                  <div className="panel-pad stack">
                    <div className="row wrap" style={{ gap: 8, alignItems: 'end' }}>
                      <Field label="Loại trường mới" htmlFor="lc-new-type"><select id="lc-new-type" className="select" value={newType} disabled={!bot.canEdit || lc.fields.length >= 30} onChange={event => setNewType(event.target.value as LeadFieldType)}>{fieldTypes.map(type => <option key={type} value={type}>{fieldTypeLabels[type]}</option>)}</select></Field>
                      <Button variant="secondary" icon={Plus} onClick={addField} disabled={!bot.canEdit || lc.fields.length >= 30}>Thêm trường</Button>
                      <span className="hint">Tối đa 30 trường. Trường bị tắt vẫn còn trong builder để bật lại nhưng không được gửi ra widget.</span>
                    </div>
                    {lc.fields.length === 0 ? <div className="empty" style={{ padding: 24 }}><div className="empty-title">Chưa có trường</div><div className="empty-desc">Thêm ít nhất một trường để khách để lại thông tin.</div></div> : <div className="stack sm">{lc.fields.map((field, index) => {
                      const open = expanded === field.id;
                      return <div key={field.id} data-lead-card={field.id} className="panel" draggable={false} onDragOver={event => { if (dragId) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }} onDrop={event => { event.preventDefault(); const sourceId = dragId || event.dataTransfer.getData('text/plain'); if (sourceId) moveField(sourceId, field.id); setDragId(null); }} style={{ borderColor: dragId === field.id ? 'var(--accent)' : undefined, opacity: dragId === field.id ? 0.72 : 1 }}>
                        <div className="panel-pad-sm row wrap" style={{ alignItems: 'center', gap: 7 }}>
                          <span className="drag-handle" draggable={bot.canEdit} title="Kéo để thay đổi thứ tự" aria-label="Kéo để thay đổi thứ tự" onDragStart={event => { if (!bot.canEdit) return; setDragId(field.id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', field.id); }} onDragEnd={() => setDragId(null)} style={{ cursor: bot.canEdit ? 'grab' : 'default', display: 'inline-flex', padding: 3, color: 'var(--muted)' }}><GripVertical size={16} aria-hidden /></span>
                          <div className="grow" style={{ minWidth: 150 }}><div className="row wrap" style={{ gap: 6 }}><span className="strong small">{field.label || 'Chưa đặt tên'}</span><Badge>{fieldTypeLabels[field.type]}</Badge>{field.required && <Badge tone="warning">Bắt buộc</Badge>}{!field.enabled && <Badge>Đang tắt</Badge>}</div><div className="cell-sub">{field.helpText || field.placeholder || 'Chưa có placeholder / hướng dẫn'} {choiceTypes.has(field.type) ? `· ${field.options.length} lựa chọn` : ''}</div></div>
                          <label className="checkbox small"><input type="checkbox" checked={field.enabled} disabled={!bot.canEdit} onChange={event => updateField(field.id, { enabled: event.target.checked })} />Bật</label>
                          <IconButton icon={ChevronUp} label="Đưa trường lên" disabled={!bot.canEdit || index === 0} onClick={() => moveField(field.id, lc.fields[index - 1].id)} />
                          <IconButton icon={ChevronDown} label="Đưa trường xuống" disabled={!bot.canEdit || index === lc.fields.length - 1} onClick={() => moveField(field.id, lc.fields[index + 1].id)} />
                          <IconButton icon={Pencil} label={open ? 'Thu gọn trường' : 'Sửa trường'} onClick={() => setExpanded(open ? null : field.id)} />
                          <IconButton icon={Trash2} label="Xóa trường" disabled={!bot.canEdit} onClick={() => setDeleteField(field)} />
                        </div>
                        {open && <div className="panel-pad-sm stack" style={{ borderTop: '1px solid var(--border)', background: 'var(--panel-muted)' }}>
                          <div className="form-grid">
                            <Field label="Tên trường" htmlFor={`lead-label-${field.id}`}><input id={`lead-label-${field.id}`} className="input" maxLength={120} value={field.label} disabled={!bot.canEdit} onChange={event => updateField(field.id, { label: event.target.value })} placeholder="Ví dụ: Họ và tên" /></Field>
                            <Field label="Loại trường" htmlFor={`lead-type-${field.id}`}><select id={`lead-type-${field.id}`} className="select" value={field.type} disabled={!bot.canEdit} onChange={event => changeFieldType(field, event.target.value as LeadFieldType)}>{fieldTypes.map(type => <option key={type} value={type}>{fieldTypeLabels[type]}</option>)}</select></Field>
                            <Field label="Placeholder" htmlFor={`lead-placeholder-${field.id}`}><input id={`lead-placeholder-${field.id}`} className="input" maxLength={200} value={field.placeholder} disabled={!bot.canEdit} onChange={event => updateField(field.id, { placeholder: event.target.value })} placeholder="Gợi ý nhập liệu" /></Field>
                            <Field label="Hướng dẫn nhập liệu" htmlFor={`lead-help-${field.id}`}><input id={`lead-help-${field.id}`} className="input" maxLength={500} value={field.helpText} disabled={!bot.canEdit} onChange={event => updateField(field.id, { helpText: event.target.value })} placeholder="Hiển thị dưới trường, không bắt buộc" /></Field>
                          </div>
                          <label className="checkbox"><input type="checkbox" checked={field.required} disabled={!bot.canEdit} onChange={event => updateField(field.id, { required: event.target.checked })} />Bắt buộc nhập trường này</label>
                          {choiceTypes.has(field.type) && <div><div className="label">Danh sách lựa chọn</div><div className="stack sm">{(field.options || []).map((option, optionIndex) => <div className="row" key={option.id}><input className="input sm grow" value={option.label} disabled={!bot.canEdit} onChange={event => updateField(field.id, { options: field.options.map(item => item.id === option.id ? { ...item, label: event.target.value } : item) })} placeholder={`Lựa chọn ${optionIndex + 1}`} aria-label={`Lựa chọn ${optionIndex + 1}`} /><IconButton icon={Trash2} label="Xóa lựa chọn" disabled={!bot.canEdit} onClick={() => updateField(field.id, { options: field.options.filter(item => item.id !== option.id) })} /></div>)}</div><div className="row" style={{ marginTop: 7 }}><Button variant="secondary" size="sm" icon={Plus} disabled={!bot.canEdit || (field.options || []).length >= 40} onClick={() => updateField(field.id, { options: [...(field.options || []), newLeadOption(`Lựa chọn ${(field.options || []).length + 1}`) as LeadFieldOption] })}>Thêm lựa chọn</Button></div></div>}
                        </div>}
                      </div>;
                    })}</div>}
                    <div className="hint">Thay đổi thứ tự bằng kéo thả hoặc nút mũi tên. Khi thêm/sửa/xóa trường, nội dung đồng ý sẽ cần được rà soát và phê duyệt lại trước khi publish.</div>
                  </div>
                </section>
              </div>
            </>}
            {tab === 'consent' && <>
              <div className="stack">
                <div className="notice info"><AlertCircle size={15} aria-hidden /><span>Nội dung mẫu tham khảo <a className="text-link" href={legalPolicyUrl} target="_blank" rel="noopener noreferrer">Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15</a> (hiệu lực 01/01/2026), gồm nguyên tắc, quyền chủ thể dữ liệu, điều kiện đồng ý, rút lại đồng ý và trách nhiệm bên kiểm soát. Đây không phải tư vấn pháp lý; Admin phải rà soát chính sách, mục đích, thời hạn lưu trữ và thông tin liên hệ thực tế của doanh nghiệp trước khi phê duyệt.</span></div>
                <section className="panel">
                  <div className="panel-head"><div><h2 className="section-title">Thông tin bên kiểm soát & lưu trữ</h2><p className="section-desc">Các thông tin này được đưa vào nội dung đồng ý và lưu cùng từng phiên bản publish.</p></div></div>
                  <div className="panel-pad form-grid">
                    <Field label="Tên doanh nghiệp / bên kiểm soát dữ liệu cá nhân" htmlFor="lc-controller" className="span-2"><input id="lc-controller" className="input" maxLength={200} value={lc.privacy.controllerName} disabled={!bot.canEdit} onChange={event => updatePrivacy({ controllerName: event.target.value })} placeholder="Ví dụ: Công ty TNHH ABC" /></Field>
                    <Field label="URL chính sách bảo mật" htmlFor="lc-privacy-url" className="span-2" hint="Đường dẫn công khai trên website doanh nghiệp, bắt đầu bằng https://."><input id="lc-privacy-url" className="input" maxLength={1000} value={lc.privacy.privacyPolicyUrl} disabled={!bot.canEdit} onChange={event => updatePrivacy({ privacyPolicyUrl: event.target.value })} placeholder="https://example.com/chinh-sach-bao-mat" spellCheck={false} /></Field>
                    <Field label="Bộ phận / người phụ trách bảo vệ dữ liệu" htmlFor="lc-privacy-contact-name"><input id="lc-privacy-contact-name" className="input" maxLength={150} value={lc.privacy.contactName} disabled={!bot.canEdit} onChange={event => updatePrivacy({ contactName: event.target.value })} placeholder="Ví dụ: Bộ phận CSKH / DPO" /></Field>
                    <Field label="Email tiếp nhận yêu cầu dữ liệu cá nhân" htmlFor="lc-privacy-contact-email"><input id="lc-privacy-contact-email" className="input" type="email" maxLength={254} value={lc.privacy.contactEmail} disabled={!bot.canEdit} onChange={event => updatePrivacy({ contactEmail: event.target.value })} placeholder="privacy@example.com" /></Field>
                    <Field label="Điện thoại liên hệ (không bắt buộc)" htmlFor="lc-privacy-contact-phone"><input id="lc-privacy-contact-phone" className="input" maxLength={40} value={lc.privacy.contactPhone} disabled={!bot.canEdit} onChange={event => updatePrivacy({ contactPhone: event.target.value })} placeholder="Ví dụ: 1900 0000" /></Field>
                    <Field label="Thời gian lưu trữ dữ liệu (ngày)" htmlFor="lc-retention" hint="1–3650 ngày. Mỗi lead nhận hạn dùng theo phiên bản đồng ý tại lúc gửi; hệ thống tự dọn khi hết hạn."><input id="lc-retention" className="input" type="number" min={1} max={3650} value={lc.privacy.retentionDays} disabled={!bot.canEdit} onChange={event => updatePrivacy({ retentionDays: Number(event.target.value) })} /></Field>
                  </div>
                </section>
                <section className="panel">
                  <div className="panel-head"><div><h2 className="section-title">Nội dung khách hàng đồng ý</h2><p className="section-desc">Khách phải tự tick checkbox ở cuối form; mặc định checkbox không được tick và nút gửi bị khóa cho đến khi khách đồng ý. Backend kiểm tra lại điều kiện này.</p></div><Button variant="secondary" size="sm" icon={RefreshCw} disabled={!bot.canEdit} onClick={regenerateConsent}>Tạo nội dung mẫu từ cấu hình</Button></div>
                  <div className="panel-pad stack">
                    <div className="hint">Nội dung mẫu dùng danh sách trường đang bật, tên doanh nghiệp, email nhận thông báo hiện tại, thời hạn lưu trữ, liên hệ bảo vệ dữ liệu và URL chính sách. Sửa form hoặc các thông tin trên thì bấm tạo lại rồi rà soát; không tự động thay thế văn bản Admin đã chỉnh sửa.</div>
                    <Field label="Tiêu đề khối đồng ý" htmlFor="lc-consent-title"><input id="lc-consent-title" className="input" maxLength={200} value={lc.consent.title} disabled={!bot.canEdit} onChange={event => updateConsent({ title: event.target.value })} /></Field>
                    <Field label="Nội dung thông báo đồng ý" htmlFor="lc-consent-text" hint="Nêu rõ bên kiểm soát, loại dữ liệu, mục đích, đối tượng tiếp nhận/xử lý, thời gian lưu trữ, quyền của khách, cách chỉnh sửa/xóa/rút lại đồng ý và chính sách bảo mật. Không gộp đồng ý marketing."><textarea id="lc-consent-text" className="textarea tall" style={{ minHeight: 360, lineHeight: 1.55 }} maxLength={30000} value={lc.consent.text} disabled={!bot.canEdit} onChange={event => updateConsent({ text: event.target.value })} /></Field>
                    <Field label="Nhãn checkbox khách chủ động tick" htmlFor="lc-consent-checkbox"><textarea id="lc-consent-checkbox" className="textarea" rows={2} maxLength={500} value={lc.consent.checkboxLabel} disabled={!bot.canEdit} onChange={event => updateConsent({ checkboxLabel: event.target.value })} /></Field>
                    <label className="checkbox"><input type="checkbox" checked={lc.consentApproved} disabled={!bot.canEdit} onChange={event => updateLead({ consentApproved: event.target.checked })} /><span><strong>Tôi đã rà soát và phê duyệt nội dung đồng ý này</strong> cho doanh nghiệp của tôi. Việc tick sẽ bị hủy tự động khi sửa trường, thông tin doanh nghiệp hoặc văn bản đồng ý.</span></label>
                    <div className="notice warning"><AlertCircle size={15} aria-hidden /><span>Mỗi lần publish tạo một phiên bản đồng ý bất biến (gắn với phiên bản cấu hình). Lead cũ giữ nguyên nội dung, phiên bản, thời điểm đồng ý đã lưu. Xem danh sách bên dưới.</span></div>
                  </div>
                </section>
                <section className="panel">
                  <div className="panel-head"><div><h2 className="section-title">Phiên bản nội dung đồng ý</h2><p className="section-desc">Bản cũ không bị ghi đè khi sửa nội dung; xuất hiện ở đây sau khi publish. Số lead đã nhận theo từng phiên bản được giữ.</p></div><History size={17} className="muted" aria-hidden /></div>
                  {versionsState.loading && !versionsState.data ? <div className="panel-pad"><SkeletonRows rows={2} /></div> : (versionsState.data?.versions || []).length === 0 ? <div className="panel-pad small muted">Chưa có phiên bản đồng ý nào được publish. Bật Lead Capture, phê duyệt nội dung và Publish để tạo phiên bản đầu tiên.</div> : <div className="panel-pad stack sm">{(versionsState.data?.versions || []).map(version => <details key={version.id} className="panel panel-pad-sm"><summary className="row wrap" style={{ cursor: 'pointer', gap: 7 }}><strong>Phiên bản v{version.version}</strong>{version.active && <Badge tone="success" dot>Đang áp dụng</Badge>}<span className="small muted">{version.title}</span><span className="tiny muted">{formatDate(version.createdAt)} · {version.createdByName} · {formatNumber(version.leadCount)} lead</span></summary><div className="stack sm" style={{ marginTop: 10 }}><div className="small muted">{version.controllerName} · Lưu tối đa {formatNumber(version.retentionDays)} ngày · Liên hệ {version.contactEmail}</div><div className="small muted">{formatNumber(version.fields.length)} trường được khai báo: {version.fields.map(field => field.label).join(', ')}</div><pre className="small" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', lineHeight: 1.55, margin: 0 }}>{version.text}</pre></div></details>)}</div>}
                </section>
              </div>
            </>}
            {tab === 'email' && <>
              {!bot.canManage && <div className="notice" style={{ marginBottom: 12 }}><AlertCircle size={15} aria-hidden /><span>Chỉ quản trị viên (owner/admin) mới có thể sửa hoặc gửi thử cấu hình Email Notification. Bạn đang xem với quyền hạn chế.</span></div>}
              <div className="stack">
                <div className="notice info"><AlertCircle size={15} aria-hidden /><span>Email thông báo nội bộ gửi qua Resend API. API key được mã hóa phía server, hiển thị dạng che và không bao giờ trả về trình duyệt. Nếu gửi thất bại, lead vẫn được lưu và hệ thống tự gửi lại theo backoff; nút “Gửi lại email” trong Customer Leads xử lý thủ công.</span></div>
                <section className="panel">
                  <div className="panel-head"><div><h2 className="section-title">Resend Email Notification</h2><p className="section-desc">Cấu hình nhà gửi, nhiều người nhận, CC/BCC và mẫu email. Email template bắt buộc có các placeholder dữ liệu động bên dưới; không hard-code danh sách trường.</p></div><Badge tone={emailState.data?.emailSettings.configured ? 'success' : 'warning'} dot>{emailState.data?.emailSettings.configured ? 'Đã cấu hình' : 'Chưa đủ cấu hình'}</Badge></div>
                  {emailState.loading && !emailState.data ? <div className="panel-pad"><SkeletonRows rows={4} /></div> : <div className="panel-pad stack">
                    <div className="form-grid">
                      <Field label="Resend API Key" className="span-2" htmlFor="lc-resend-key" hint={emailState.data?.emailSettings.hasApiKey ? `Đã lưu key kết thúc bằng ••••${emailState.data.emailSettings.apiKeyLast4 || '••••'}. Để trống để giữ nguyên; nhập key mới để thay thế.` : 'Chưa có key. Key chỉ gửi lên server, mã hóa khi lưu và không trả lại API.'}><input id="lc-resend-key" className="input" type="password" autoComplete="new-password" value={emailForm.apiKey} disabled={!bot.canManage} onChange={event => setEmailForm(prev => ({ ...prev, apiKey: event.target.value }))} placeholder={emailState.data?.emailSettings.hasApiKey ? `Đã lưu key ••••${emailState.data.emailSettings.apiKeyLast4 || '••••'} — nhập key mới để thay` : 'Dán Resend API Key (re_...)'} spellCheck={false} /></Field>
                      <Field label="Sender Name" htmlFor="lc-sender-name"><input id="lc-sender-name" className="input" maxLength={120} value={emailForm.senderName} disabled={!bot.canManage} onChange={event => setEmailForm(prev => ({ ...prev, senderName: event.target.value }))} placeholder="Ví dụ: Bộ phận CSKH" /></Field>
                      <Field label="Sender Email" htmlFor="lc-sender-email" hint="Địa chỉ/domain gửi phải được Resend xác minh."><input id="lc-sender-email" className="input" type="email" maxLength={254} value={emailForm.senderEmail} disabled={!bot.canManage} onChange={event => setEmailForm(prev => ({ ...prev, senderEmail: event.target.value }))} placeholder="support@example.com" /></Field>
                      <Field label="Recipient Email — nhiều người nhận, mỗi dòng một địa chỉ" htmlFor="lc-recipients" className="span-2"><textarea id="lc-recipients" className="textarea" rows={2} value={emailForm.recipientText} disabled={!bot.canManage} onChange={event => setEmailForm(prev => ({ ...prev, recipientText: event.target.value }))} placeholder="sales@example.com&#10;cskh@example.com" /></Field>
                      <Field label="CC (không bắt buộc, mỗi dòng một email)" htmlFor="lc-cc"><textarea id="lc-cc" className="textarea" rows={2} value={emailForm.ccText} disabled={!bot.canManage} onChange={event => setEmailForm(prev => ({ ...prev, ccText: event.target.value }))} /></Field>
                      <Field label="BCC (không bắt buộc, mỗi dòng một email)" htmlFor="lc-bcc"><textarea id="lc-bcc" className="textarea" rows={2} value={emailForm.bccText} disabled={!bot.canManage} onChange={event => setEmailForm(prev => ({ ...prev, bccText: event.target.value }))} /></Field>
                      <Field label="Email Subject" htmlFor="lc-subject" className="span-2" hint="Hỗ trợ placeholder bên dưới, ví dụ {{leadCode}}."><input id="lc-subject" className="input" maxLength={300} value={emailForm.subjectTemplate} disabled={!bot.canManage} onChange={event => setEmailForm(prev => ({ ...prev, subjectTemplate: event.target.value }))} /></Field>
                      <Field label="Email Template (HTML)" htmlFor="lc-template" className="span-2" hint="Các placeholder bắt buộc: {{leadCode}} {{submittedAt}} {{fieldsTable}} {{consentStatus}} {{consentVersion}} {{adminUrl}}. Có thể dùng thêm {{consentAcceptedAt}}, {{controllerName}}, {{privacyEmail}}. {{fieldsTable}} tự sinh từ snapshot các trường của lead nên đổi form không làm mất dữ liệu cũ."><textarea id="lc-template" className="textarea tall" style={{ minHeight: 280, fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 12, lineHeight: 1.5 }} value={emailForm.templateHtml} disabled={!bot.canManage} onChange={event => setEmailForm(prev => ({ ...prev, templateHtml: event.target.value }))} spellCheck={false} /></Field>
                    </div>
                    <div className="panel" style={{ background: 'var(--panel-muted)' }}>
                      <div className="panel-pad-sm small"><strong>Trạng thái gửi thử gần nhất:</strong> {emailState.data?.emailSettings.lastTestStatus === 'success' ? <Badge tone="success">Thành công</Badge> : emailState.data?.emailSettings.lastTestStatus === 'failed' ? <Badge tone="danger">Thất bại</Badge> : <Badge>Chưa gửi thử</Badge>} {emailState.data?.emailSettings.lastTestAt && <span className="muted"> · {formatDate(emailState.data.emailSettings.lastTestAt)}</span>}{emailState.data?.emailSettings.lastTestMessage && <div className="muted" style={{ marginTop: 5 }}>{emailState.data.emailSettings.lastTestMessage}</div>}{testResult && <div className={testResult.ok ? 'success-text' : 'danger-text'} style={{ marginTop: 5 }}>{testResult.ok ? testResult.message : `${testResult.error?.code || 'EMAIL_ERROR'}: ${testResult.error?.message || 'Gửi thử thất bại.'}`}</div>}</div>
                    </div>
                    <div className="row wrap"><Button variant="secondary" icon={Save} loading={emailSaving} disabled={!bot.canManage || publishing} onClick={() => saveEmail()}>Lưu cấu hình email</Button><Button variant="secondary" icon={Send} loading={testingEmail} disabled={!bot.canManage || publishing} onClick={runEmailTest}>Gửi email thử nghiệm</Button><span className="hint">Email thử được gắn tiêu đề “[TEST]” và dùng dữ liệu mẫu, không tạo lead.</span></div>
                  </div>}
                </section>
              </div>
            </>}
          </div>
        </section>
        <aside className="preview-stage" aria-label="Xem trước Lead Capture Form">
          <div className="preview-toolbar"><span className="preview-toolbar-label"><span className="dot" style={{ background: '#1f8a62' }} />Xem trước form</span><Segmented value={device} options={[{ value: 'desktop', label: 'Desktop', icon: Monitor }, { value: 'mobile', label: 'Mobile', icon: Smartphone }]} onChange={value => setDevice(value)} /></div>
          {(lc.enabled || tab !== 'form') && !hasAi && <div className="notice warning" style={{ margin: '10px 12px 0' }}><AlertCircle size={15} aria-hidden /><span>Chatbot chưa có kênh AI Chat đang bật nên chưa thể hiển thị form trong widget. Bật AI Chat trong Giao diện → Contact Widget.</span></div>}
          {!lc.enabled && <div className="notice info" style={{ margin: '10px 12px 0' }}><AlertCircle size={15} aria-hidden /><span>Preview đang bật form để bạn thiết kế thử, dù công tắc thực tế đang tắt.</span></div>}
          {device === 'desktop' ? <div className="preview-canvas desktop contact-preview-canvas"><div className="preview-site-copy" aria-hidden><span className="preview-site-kicker">Website mẫu</span><div className="preview-site-line wide" /><div className="preview-site-line" /><div className="preview-site-line short" /></div><ContactWidgetPreview config={debouncedPreviewConfig} device="desktop" widgetId={bot.widgetId} startOpen previewLeadOpen /></div> : <div className="preview-canvas contact-preview-canvas mobile"><div className="phone-frame contact-phone-frame"><div className="phone-screen contact-phone-screen"><div className="contact-phone-site" aria-hidden><span className="contact-phone-brand" /><span className="contact-phone-line wide" /><span className="contact-phone-line" /></div><div className="contact-phone-widget"><ContactWidgetPreview config={debouncedPreviewConfig} device="mobile" widgetId={bot.widgetId} startOpen previewLeadOpen /></div></div></div></div>}
          <div className="preview-stage-foot"><span>Form inline trong cửa sổ chat — không chuyển trang</span><span>{formatNumber(lc.fields.filter(field => field.enabled).length)} trường đang bật</span></div>
        </aside>
      </div>
      <div className="save-bar" role="region" aria-label="Lưu Lead Capture Form">
        <div className="state">{dirty ? <><span className="dot" style={{ background: '#c58a1d' }} />Có thay đổi chưa lưu</> : <><CheckCircle2 size={14} style={{ color: 'var(--success)' }} />Bản nháp đã được lưu{bot.draftUpdatedAt ? ` · ${formatDate(bot.draftUpdatedAt)}` : ''}</>}</div>
        <div className="actions"><Button variant="secondary" icon={Save} loading={saving || emailSaving} disabled={!bot.canEdit || (!dirty && !emailDirty) || publishing} onClick={async () => { if (draftDirty && !(await saveDraft())) return; if (emailDirty) await saveEmail(); }}>Lưu thay đổi</Button><Button variant="primary" icon={Send} loading={publishing || saving || emailSaving} disabled={!bot.canEdit || publishing} onClick={publish}>Publish</Button></div>
      </div>
      <ConfirmDialog open={Boolean(deleteField)} title="Xóa trường?" description={deleteField ? `Xóa “${deleteField.label || 'Chưa đặt tên'}”? Dữ liệu lead cũ vẫn được giữ nguyên trong snapshot lịch sử.` : ''} confirmLabel="Xóa trường" danger onConfirm={() => { if (deleteField) { updateFields(fields => fields.filter(field => field.id !== deleteField.id)); if (expanded === deleteField.id) setExpanded(null); setDeleteField(null); } }} onClose={() => setDeleteField(null)} />
      <UnsavedDialog blocker={blocker} />
    </>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, Check, CheckCircle2, Coins, KeyRound, Pencil, Plus, RefreshCw, Save, Settings2, ShieldCheck, Trash2, UserPlus, Users, X } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsyncData, useDocumentTitle } from '../hooks';
import type { BotSummary, PricingRow, Provider, ProviderDefaults, ProviderType, Role, User } from '../types';
import { cx, formatDate, formatRelative, hostname, isEmail } from '../utils';
import { ActionMenu, Badge, Button, ConfirmDialog, Field, IconButton, Modal, PageHeader, StatusBadge, Switch, useToast } from '../ui';

type Section = 'providers' | 'pricing' | 'workspace' | 'team' | 'account';
const roleLabels: Record<Role, string> = { owner: 'Chủ sở hữu', admin: 'Quản trị viên', agent: 'Thành viên' };
const typeLabels: Record<ProviderType, string> = { deepseek: 'DeepSeek', openai: 'OpenAI', gemini: 'Google Gemini', anthropic: 'Anthropic', custom: 'OpenAI-compatible' };
const logos: Record<ProviderType, string> = { deepseek: 'DS', openai: 'OA', gemini: 'G', anthropic: 'AN', custom: 'API' };

export function Settings() {
  useDocumentTitle('Cài đặt');
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const allowedSections: Section[] = user?.role === 'owner' ? ['providers', 'pricing', 'workspace', 'team', 'account'] : ['providers', 'pricing', 'workspace', 'account'];
  const initial = allowedSections.includes(searchParams.get('section') as Section) ? searchParams.get('section') as Section : 'providers';
  const [section, setSection] = useState<Section>(initial);
  useEffect(() => { const fromUrl = searchParams.get('section') as Section | null; if (fromUrl && allowedSections.includes(fromUrl) && fromUrl !== section) setSection(fromUrl); }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps
  const changeSection = (next: Section) => { setSection(next); const params = new URLSearchParams(searchParams); params.set('section', next); setSearchParams(params, { replace: true }); };

  const providersState = useAsyncData(() => api<{ providers: Provider[]; defaults: Record<ProviderType, ProviderDefaults> }>('/api/providers'), []);
  const settingsState = useAsyncData(() => api<{ workspace: { name: string; defaultLocale: 'vi' | 'en'; retentionDays: number }; pricing: PricingRow[] }>('/api/settings'), []);
  const usersState = useAsyncData(() => user?.role === 'owner' && section === 'team' ? api<{ users: (User & { disabled: boolean; createdAt: string; updatedAt: string; botAccess: { botId: string; botName: string; accessLevel: string }[] })[] }>('/api/users') : Promise.resolve({ users: [] }), [section, user?.role]);
  const botsState = useAsyncData(() => section === 'team' ? api<{ bots: BotSummary[] }>('/api/bots') : Promise.resolve({ bots: [] as BotSummary[] }), [section]);
  const [providerModal, setProviderModal] = useState<{ open: boolean; provider: Provider | null }>({ open: false, provider: null });
  const [providerForm, setProviderForm] = useState({ name: '', type: 'deepseek' as ProviderType, baseUrl: '', defaultModel: '', apiKey: '' });
  const [providerSaving, setProviderSaving] = useState(false); const [providerError, setProviderError] = useState('');
  const [deleteProvider, setDeleteProvider] = useState<Provider | null>(null); const [providerDeleting, setProviderDeleting] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null); const [testResults, setTestResults] = useState<Record<string, { ok: boolean; latencyMs: number; message?: string; error?: { code: string; message: string }; models?: string[]; modelCount?: number }>>({});
  const [pricingRows, setPricingRows] = useState<PricingRow[]>([]);
  const [pricingSaved, setPricingSaved] = useState('[]'); const [pricingSaving, setPricingSaving] = useState(false);
  const [workspace, setWorkspace] = useState({ name: '', defaultLocale: 'vi' as 'vi' | 'en', retentionDays: 90 });
  const [workspaceSaved, setWorkspaceSaved] = useState(JSON.stringify({ name: '', defaultLocale: 'vi', retentionDays: 90 })); const [workspaceSaving, setWorkspaceSaving] = useState(false);
  const [userModal, setUserModal] = useState<{ open: boolean; target: any | null }>({ open: false, target: null });
  const [userForm, setUserForm] = useState({ name: '', email: '', role: 'agent' as Role, password: '', disabled: false });
  const [userAccess, setUserAccess] = useState<Record<string, { checked: boolean; accessLevel: 'editor' | 'viewer' }>>({});
  const [userSaving, setUserSaving] = useState(false); const [userError, setUserError] = useState('');
  const [deleteUser, setDeleteUser] = useState<any | null>(null); const [userDeleting, setUserDeleting] = useState(false);
  const [account, setAccount] = useState({ name: user?.name || '', currentPassword: '', newPassword: '' }); const [accountSaving, setAccountSaving] = useState(false);
  useEffect(() => { if (settingsState.data) { setPricingRows(settingsState.data.pricing); setPricingSaved(JSON.stringify(settingsState.data.pricing)); setWorkspace(settingsState.data.workspace); setWorkspaceSaved(JSON.stringify(settingsState.data.workspace)); } }, [settingsState.data]);
  useEffect(() => { setAccount(prev => ({ ...prev, name: user?.name || '' })); }, [user?.name]);
  const canManage = user?.role === 'owner' || user?.role === 'admin';
  const pricingDirty = JSON.stringify(pricingRows) !== pricingSaved; const workspaceDirty = JSON.stringify(workspace) !== workspaceSaved;
  const providers = providersState.data?.providers || []; const defaults = providersState.data?.defaults;

  const openProvider = (provider: Provider | null) => { setProviderError(''); if (provider) setProviderForm({ name: provider.name, type: provider.type, baseUrl: provider.baseUrl, defaultModel: provider.defaultModel, apiKey: '' }); else setProviderForm({ name: defaults?.deepseek.label || 'DeepSeek', type: 'deepseek', baseUrl: defaults?.deepseek.baseUrl || '', defaultModel: defaults?.deepseek.model || '', apiKey: '' }); setProviderModal({ open: true, provider }); };
  const onProviderType = (type: ProviderType) => { const d = defaults?.[type]; setProviderForm(prev => ({ ...prev, type, name: prev.name === defaults?.[prev.type]?.label || !prev.name ? d?.label || '' : prev.name, baseUrl: d?.baseUrl || '', defaultModel: d?.model || '' })); };
  const saveProvider = async () => {
    setProviderError('');
    if (!providerForm.name.trim()) { setProviderError('Nhập tên nhà cung cấp.'); return; }
    if (!providerForm.baseUrl.trim()) { setProviderError('Nhập Base URL của nhà cung cấp.'); return; }
    if (!providerModal.provider && providerForm.type !== 'custom' && !providerForm.apiKey.trim()) { setProviderError('Nhập API key cho nhà cung cấp.'); return; }
    setProviderSaving(true);
    try {
      const body: any = { name: providerForm.name.trim(), type: providerForm.type, baseUrl: providerForm.baseUrl.trim(), defaultModel: providerForm.defaultModel.trim(), ...(providerForm.apiKey.trim() ? { apiKey: providerForm.apiKey.trim() } : {}) };
      if (providerModal.provider) await api(`/api/providers/${providerModal.provider.id}`, { method: 'PATCH', body: JSON.stringify(body) }); else await api('/api/providers', { method: 'POST', body: JSON.stringify(body) });
      toast.success(providerModal.provider ? 'Đã cập nhật nhà cung cấp AI.' : 'Đã thêm nhà cung cấp AI.'); setProviderModal({ open: false, provider: null }); await providersState.reload(true);
    } catch (error) { setProviderError(error instanceof Error ? error.message : 'Không thể lưu nhà cung cấp.'); }
    finally { setProviderSaving(false); }
  };
  const removeProvider = async () => {
    if (!deleteProvider) return; setProviderDeleting(true);
    try { await api(`/api/providers/${deleteProvider.id}`, { method: 'DELETE' }); toast.success('Đã xóa nhà cung cấp AI.'); setDeleteProvider(null); await providersState.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xóa nhà cung cấp.'); setDeleteProvider(null); }
    finally { setProviderDeleting(false); }
  };
  const testProvider = async (provider: Provider) => {
    setTestingId(provider.id);
    try { const data = await api<any>(`/api/providers/${provider.id}/test`, { method: 'POST' }); setTestResults(prev => ({ ...prev, [provider.id]: data })); toast[data.ok ? 'success' : 'error'](data.ok ? `Kết nối thành công · ${data.latencyMs} ms · ${data.modelCount} model.` : data.error?.message || 'Không kết nối được nhà cung cấp.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể kiểm tra kết nối.'); }
    finally { setTestingId(null); }
  };
  const savePricing = async () => {
    setPricingSaving(true);
    try { const data = await api<{ pricing: PricingRow[] }>('/api/settings/pricing', { method: 'PUT', body: JSON.stringify({ pricing: pricingRows }) }); setPricingRows(data.pricing); setPricingSaved(JSON.stringify(data.pricing)); toast.success('Đã lưu bảng giá ước tính.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể lưu bảng giá.'); }
    finally { setPricingSaving(false); }
  };
  const saveWorkspace = async () => {
    setWorkspaceSaving(true);
    try { const data = await api<{ workspace: typeof workspace }>('/api/settings/workspace', { method: 'PATCH', body: JSON.stringify(workspace) }); setWorkspace(data.workspace); setWorkspaceSaved(JSON.stringify(data.workspace)); toast.success('Đã lưu cài đặt không gian làm việc.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể lưu cài đặt.'); }
    finally { setWorkspaceSaving(false); }
  };
  const openUser = (target: any | null) => {
    setUserError('');
    const access: Record<string, { checked: boolean; accessLevel: 'editor' | 'viewer' }> = {};
    for (const bot of botsState.data?.bots || []) { const found = target?.botAccess?.find((item: any) => item.botId === bot.id); access[bot.id] = { checked: Boolean(found), accessLevel: found?.accessLevel === 'viewer' ? 'viewer' : 'editor' }; }
    setUserAccess(access);
    setUserForm(target ? { name: target.name, email: target.email, role: target.role, password: '', disabled: target.disabled } : { name: '', email: '', role: 'agent', password: '', disabled: false });
    setUserModal({ open: true, target });
  };
  const saveUser = async () => {
    setUserError('');
    if (userForm.name.trim().length < 2) { setUserError('Tên phải có ít nhất 2 ký tự.'); return; }
    if (!userModal.target && !isEmail(userForm.email.trim())) { setUserError('Email không hợp lệ.'); return; }
    if ((!userModal.target || userForm.password) && userForm.password.length < 8) { setUserError('Mật khẩu phải dài ít nhất 8 ký tự.'); return; }
    const botAccess = userForm.role === 'agent' ? Object.entries(userAccess).filter(([, v]) => v.checked).map(([botId, v]) => ({ botId, accessLevel: v.accessLevel })) : [];
    setUserSaving(true);
    try {
      const body: any = { name: userForm.name.trim(), role: userForm.role, botAccess, ...(userForm.password ? { password: userForm.password } : {}) };
      if (userModal.target) { body.disabled = userForm.disabled; await api(`/api/users/${userModal.target.id}`, { method: 'PATCH', body: JSON.stringify(body) }); toast.success('Đã cập nhật thành viên.'); }
      else { body.email = userForm.email.trim().toLowerCase(); await api('/api/users', { method: 'POST', body: JSON.stringify(body) }); toast.success('Đã tạo tài khoản thành viên.'); }
      setUserModal({ open: false, target: null }); await usersState.reload(true);
    } catch (error) { setUserError(error instanceof Error ? error.message : 'Không thể lưu thành viên.'); }
    finally { setUserSaving(false); }
  };
  const removeUser = async () => {
    if (!deleteUser) return; setUserDeleting(true);
    try { await api(`/api/users/${deleteUser.id}`, { method: 'DELETE' }); toast.success('Đã xóa thành viên.'); setDeleteUser(null); await usersState.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xóa thành viên.'); setDeleteUser(null); }
    finally { setUserDeleting(false); }
  };
  const saveAccount = async () => {
    if (account.name.trim().length < 2) { toast.error('Tên phải có ít nhất 2 ký tự.'); return; }
    if (account.newPassword && account.newPassword.length < 8) { toast.error('Mật khẩu mới phải dài ít nhất 8 ký tự.'); return; }
    setAccountSaving(true);
    try { const data = await api<{ user: User }>('/api/auth/account', { method: 'PATCH', body: JSON.stringify({ name: account.name.trim(), currentPassword: account.currentPassword, newPassword: account.newPassword }) }); setUser(data.user); setAccount(prev => ({ ...prev, currentPassword: '', newPassword: '' })); toast.success('Đã cập nhật tài khoản.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể cập nhật tài khoản.'); }
    finally { setAccountSaving(false); }
  };
  const navItems: { value: Section; label: string; icon: any; desc: string }[] = [{ value: 'providers', label: 'Nhà cung cấp AI', icon: KeyRound, desc: 'API key & model' }, { value: 'pricing', label: 'Bảng giá AI', icon: Coins, desc: 'Ước tính chi phí' }, { value: 'workspace', label: 'Không gian làm việc', icon: Settings2, desc: 'Tên, ngôn ngữ, lưu trữ' }, ...(user?.role === 'owner' ? [{ value: 'team' as Section, label: 'Đội ngũ & phân quyền', icon: Users, desc: 'Tài khoản quản trị' }] : []), { value: 'account', label: 'Tài khoản của tôi', icon: ShieldCheck, desc: 'Tên & mật khẩu' }];

  return (
    <>
      <PageHeader title="Cài đặt" description="Cấu hình nhà cung cấp AI, chi phí ước tính, không gian làm việc và tài khoản quản trị." />
      <div className="settings-layout">
        <aside className="panel settings-nav-panel">
          <nav className="settings-nav" aria-label="Nhóm cài đặt">
            {navItems.map(item => (
              <button key={item.value} type="button" className={cx('settings-nav-item', section === item.value && 'active')} onClick={() => changeSection(item.value)} aria-current={section === item.value ? 'page' : undefined}>
                <span className="settings-nav-icon"><item.icon size={17} strokeWidth={1.75} aria-hidden /></span>
                <span className="settings-nav-text"><span className="settings-nav-title">{item.label}</span><span className="settings-nav-desc">{item.desc}</span></span>
              </button>
            ))}
          </nav>
        </aside>
        <div className="settings-content">
          {section === 'providers' && (
            <div className="stack">
              <div className="row between wrap"><div><h2 className="section-title" style={{ fontSize: 16 }}>Nhà cung cấp AI</h2><p className="section-desc">Quản lý API key tập trung cho DeepSeek, OpenAI, Google Gemini, Anthropic và endpoint tương thích OpenAI. Key được mã hóa AES-256-GCM và không bao giờ trả về client.</p></div>{canManage && <Button variant="primary" icon={Plus} onClick={() => openProvider(null)}>Thêm nhà cung cấp</Button>}</div>
              {!canManage && <div className="notice"><AlertCircle size={15} aria-hidden /><span>Bạn chỉ có quyền xem danh sách nhà cung cấp. Chỉ chủ sở hữu hoặc quản trị viên mới có thể thêm, sửa hoặc kiểm tra kết nối.</span></div>}
              {providersState.error && <div className="error-box">{providersState.error.message}</div>}
              <section className="panel">
                <div className="panel-head"><div><h2 className="section-title">Danh sách nhà cung cấp</h2><p className="section-desc">{providers.length} nhà cung cấp · key chỉ hiển thị trạng thái và 4 ký tự cuối.</p></div><Button variant="ghost" size="sm" icon={RefreshCw} loading={providersState.loading} onClick={() => providersState.reload(true)}>Làm mới</Button></div>
                {providers.length === 0 ? <div className="empty" style={{ padding: 34 }}><div className="empty-icon"><KeyRound size={18} /></div><div className="empty-title">Chưa có nhà cung cấp AI</div><p className="empty-desc">Thêm DeepSeek hoặc nhà cung cấp khác để có thể cấu hình và publish chatbot.</p>{canManage && <Button variant="primary" size="sm" icon={Plus} onClick={() => openProvider(null)}>Thêm nhà cung cấp đầu tiên</Button>}</div> : providers.map(provider => (
                  <div className="provider-row" key={provider.id}>
                    <div className="provider-logo" aria-hidden>{logos[provider.type]}</div>
                    <div className="grow" style={{ minWidth: 0 }}><div className="row wrap" style={{ gap: 6 }}><span className="strong" style={{ fontSize: 13 }}>{provider.name}</span><Badge>{typeLabels[provider.type]}</Badge><Badge tone={provider.hasKey ? 'success' : 'warning'} dot>{provider.hasKey ? `Key ••••${provider.keyLast4 || '••••'}` : 'Chưa có API key'}</Badge></div><div className="tiny muted truncate" style={{ marginTop: 3 }}>{provider.baseUrl} · model mặc định: {provider.defaultModel || 'chưa đặt'}</div>{testResults[provider.id] && <div className={cx('tiny', testResults[provider.id].ok ? 'success-text' : 'danger-text')} style={{ marginTop: 4 }}>{testResults[provider.id].ok ? `Kết nối thành công · ${testResults[provider.id].latencyMs} ms · ${testResults[provider.id].modelCount} model` : `Lỗi: ${testResults[provider.id].error?.message || 'Không kết nối được'}`}</div>}</div>
                    <div className="row" style={{ flexShrink: 0 }}>{canManage && <Button variant="secondary" size="sm" loading={testingId === provider.id} onClick={() => testProvider(provider)}>Kiểm tra</Button>}<ActionMenu label={`Thao tác cho ${provider.name}`} items={canManage ? [{ label: 'Chỉnh sửa', icon: Pencil, onClick: () => openProvider(provider) }, { label: 'Kiểm tra kết nối', icon: RefreshCw, onClick: () => testProvider(provider) }, { divider: true }, { label: 'Xóa nhà cung cấp', icon: Trash2, danger: true, onClick: () => setDeleteProvider(provider) }] : [{ label: 'Chỉnh sửa (chỉ xem)', icon: Pencil, disabled: true }]} /></div>
                  </div>
                ))}
              </section>
              <div className="notice info"><ShieldCheck size={15} aria-hidden /><span>API key tập trung được lưu mã hóa phía máy chủ. Mỗi chatbot có thể dùng key tập trung hoặc key riêng (cấu hình trong tab Cấu hình AI). Không nhập key vào Knowledge Base hoặc nội dung hướng dẫn.</span></div>
            </div>
          )}
          {section === 'pricing' && (
            <div className="stack">
              <div><h2 className="section-title" style={{ fontSize: 16 }}>Bảng giá AI ước tính</h2><p className="section-desc">Chi phí = token provider báo về × đơn giá / 1 triệu token. Input được tách thành cache miss (tính giá input thường) và cache hit (tính đơn giá cache), cộng token output. Bảng giá là ước tính do quản trị viên cấu hình, không thay thế hóa đơn của nhà cung cấp.</p></div>
              {!canManage && <div className="notice"><AlertCircle size={15} aria-hidden /><span>Bạn chỉ có quyền xem bảng giá.</span></div>}
              <div className="notice info"><AlertCircle size={15} aria-hidden /><span>Đơn giá bảng là <strong>giờ cao điểm</strong> cho input cache miss, input cache hit và output. Giá giờ thấp điểm chỉ áp dụng cho model DeepSeek theo khung 01:00–04:00 và 06:00–10:00 UTC, Thứ Hai–Thứ Sáu (chưa trừ ngày lễ Trung Quốc). Ô để trống = dùng giá cao điểm; ô cache hit để trống = tính giá input thường. <Link className="text-link" to="/bots">Chọn chatbot rồi mở tab Cache AI</Link> để xem trạng thái/từng mục cache.</span></div>
              <div className="notice warning"><AlertCircle size={15} aria-hidden /><span><strong>DeepSeek:</strong> tài liệu hiện hành (2026-12-21) dùng <code>deepseek-flash</code> = DeepSeek-V4.1-Flash-1214 và <code>deepseek-v4-pro</code>. <code>deepseek-chat</code>/<code>deepseek-reasoner</code> là alias cũ đã ngừng theo changelog 24/07/2026; nếu bot còn để tên cũ hãy đổi trong Cấu hình AI rồi publish. Các dòng alias cũ mặc định được giữ giá tham khảo theo Flash.</span></div>
              <section className="panel">
                <div className="panel-head"><div><h2 className="section-title">Đơn giá theo model</h2><p className="section-desc">Khớp chính xác hoặc theo tiền tố dài nhất (ví dụ gemini-2.0-flash khớp gemini-2.0-flash-001). Giá trong bảng là USD / 1M token. Tên model dùng chính xác theo provider; alias legacy DeepSeek được ánh xạ về Flash nếu chưa có dòng riêng.</p></div><Button variant="secondary" size="sm" icon={Plus} disabled={!canManage || pricingRows.length >= 100} onClick={() => setPricingRows(prev => [...prev, { modelPattern: '', inputPerMillion: 0, outputPerMillion: 0, cachedInputPerMillion: null, offpeakInputPerMillion: null, offpeakCachedInputPerMillion: null, offpeakOutputPerMillion: null }])}>Thêm dòng</Button></div>
                <div className="table-wrap"><table className="data-table">
                  <thead><tr><th>Model / tiền tố</th><th>Input · miss<br /><span className="tiny muted-2">giờ cao điểm</span></th><th>Input · hit<br /><span className="tiny muted-2">giờ cao điểm</span></th><th>Output<br /><span className="tiny muted-2">giờ cao điểm</span></th><th>Input · miss<br /><span className="tiny muted-2">giờ thấp điểm</span></th><th>Input · hit<br /><span className="tiny muted-2">giờ thấp điểm</span></th><th>Output<br /><span className="tiny muted-2">giờ thấp điểm</span></th><th className="actions-cell" /></tr></thead>
                  <tbody>{pricingRows.map((row, index) => {
                    const deprecatedDeepSeek = ['deepseek-chat', 'deepseek-reasoner'].includes(row.modelPattern.trim().toLowerCase());
                    const fields: { key: 'inputPerMillion' | 'outputPerMillion' | 'cachedInputPerMillion' | 'offpeakInputPerMillion' | 'offpeakCachedInputPerMillion' | 'offpeakOutputPerMillion'; optional?: boolean; aria: string }[] = [
                      { key: 'inputPerMillion', aria: 'Đơn giá input cache miss giờ cao điểm' },
                      { key: 'cachedInputPerMillion', optional: true, aria: 'Đơn giá input cache hit giờ cao điểm' },
                      { key: 'outputPerMillion', aria: 'Đơn giá output giờ cao điểm' },
                      { key: 'offpeakInputPerMillion', optional: true, aria: 'Đơn giá input cache miss giờ thấp điểm' },
                      { key: 'offpeakCachedInputPerMillion', optional: true, aria: 'Đơn giá input cache hit giờ thấp điểm' },
                      { key: 'offpeakOutputPerMillion', optional: true, aria: 'Đơn giá output giờ thấp điểm' }
                    ];
                    return <tr key={index}>
                      <td><input className="input sm" style={{ minWidth: 185 }} value={row.modelPattern} disabled={!canManage} onChange={event => setPricingRows(prev => prev.map((r, i) => i === index ? { ...r, modelPattern: event.target.value } : r))} placeholder="Ví dụ: deepseek-flash" aria-label={`Tên model dòng ${index + 1}`} />{deprecatedDeepSeek && <div className="cell-sub">Alias cũ — nên đổi sang deepseek-flash</div>}</td>
                      {fields.map(field => <td key={field.key}><input className="input sm" style={{ width: 112 }} type="number" min={0} step={0.001} value={row[field.key] ?? ''} placeholder={field.optional ? '—' : '0'} disabled={!canManage} onChange={event => { const raw = event.target.value; setPricingRows(prev => prev.map((r, i) => i === index ? { ...r, [field.key]: raw === '' && field.optional ? null : Number(raw) } : r)); }} aria-label={`${field.aria} dòng ${index + 1}`} /></td>)}
                      <td className="actions-cell"><IconButton icon={Trash2} label={`Xóa dòng ${index + 1}`} disabled={!canManage} onClick={() => setPricingRows(prev => prev.filter((_, i) => i !== index))} /></td>
                    </tr>;
                  })}</tbody>
                </table></div>
                {pricingRows.length === 0 && <div className="empty" style={{ padding: 26 }}><div className="empty-title">Bảng giá đang trống</div><p className="empty-desc">Thêm ít nhất một model để báo cáo chi phí AI có số liệu ước tính.</p></div>}
                <div className="panel-foot row between wrap"><span className="muted">{canManage ? 'Thay đổi bảng giá chỉ ảnh hưởng các lượt gọi mới; chi phí đã ghi nhận không bị tính lại (trừ lần sửa giá mặc định DeepSeek cũ khi nâng cấp).' : 'Chỉ quản trị viên mới có thể sửa bảng giá.'}</span>{canManage && <Button variant="primary" size="sm" icon={Save} loading={pricingSaving} disabled={!pricingDirty} onClick={savePricing}>Lưu bảng giá</Button>}</div>
              </section>
            </div>
          )}
          {section === 'workspace' && (
            <div className="stack">
              <div><h2 className="section-title" style={{ fontSize: 16 }}>Không gian làm việc</h2><p className="section-desc">Thiết lập mặc định cho toàn hệ thống. Các giá trị này không chứa dữ liệu riêng của chatbot nào.</p></div>
              <section className="panel">
                <div className="panel-head"><div><h2 className="section-title">Thông tin chung</h2><p className="section-desc">Áp dụng cho tên hiển thị workspace, ngôn ngữ mặc định và thời gian lưu mặc định cho chatbot mới.</p></div></div>
                <div className="panel-pad stack">
                  <div className="form-grid"><Field label="Tên không gian làm việc" htmlFor="ws-name"><input id="ws-name" className="input" value={workspace.name} onChange={event => setWorkspace(prev => ({ ...prev, name: event.target.value }))} maxLength={80} disabled={!canManage} /></Field><Field label="Ngôn ngữ mặc định" htmlFor="ws-locale" hint="Giao diện quản trị hiện hỗ trợ tiếng Việt; kiến trúc chuỗi đã sẵn sàng để bổ sung ngôn ngữ khác."><select id="ws-locale" className="select" value={workspace.defaultLocale} onChange={event => setWorkspace(prev => ({ ...prev, defaultLocale: event.target.value as 'vi' | 'en' }))} disabled={!canManage}><option value="vi">Tiếng Việt</option><option value="en">English (dự phòng)</option></select></Field><Field label="Thời gian lưu hội thoại mặc định (ngày)" htmlFor="ws-retention" className="span-2" hint="Áp dụng cho chatbot tạo mới. Từng chatbot có thể đổi thời gian lưu trong Thiết lập của chatbot."><input id="ws-retention" className="input" type="number" min={1} max={3650} value={workspace.retentionDays} onChange={event => setWorkspace(prev => ({ ...prev, retentionDays: Number(event.target.value) }))} disabled={!canManage} /></Field></div>
                  <div className="row" style={{ justifyContent: 'flex-end' }}><Button variant="primary" icon={Save} loading={workspaceSaving} disabled={!canManage || !workspaceDirty} onClick={saveWorkspace}>Lưu thay đổi</Button></div>
                </div>
              </section>
            </div>
          )}
          {section === 'team' && user?.role === 'owner' && (
            <div className="stack">
              <div className="row between wrap"><div><h2 className="section-title" style={{ fontSize: 16 }}>Đội ngũ & phân quyền</h2><p className="section-desc">Chủ sở hữu quản lý tài khoản. Quản trị viên truy cập mọi chatbot; thành viên chỉ truy cập các chatbot được phân công với quyền chỉnh sửa hoặc chỉ xem.</p></div><Button variant="primary" icon={UserPlus} onClick={() => openUser(null)}>Thêm thành viên</Button></div>
              {usersState.error && <div className="error-box">{usersState.error.message}</div>}
              <section className="panel">
                <div className="panel-head"><div><h2 className="section-title">Tài khoản quản trị</h2><p className="section-desc">{usersState.data?.users.length || 0} tài khoản · không có mật khẩu hay PIN nào được hiển thị.</p></div></div>
                <div className="table-wrap"><table className="data-table"><thead><tr><th>Thành viên</th><th>Vai trò</th><th>Quyền chatbot</th><th>Trạng thái</th><th>Cập nhật</th><th className="actions-cell">Thao tác</th></tr></thead><tbody>{(usersState.data?.users || []).map(member => {
                  const items: any[] = [{ label: 'Chỉnh sửa & phân quyền', icon: Pencil, onClick: () => openUser(member) }];
                  if (member.id !== user.id) items.push({ divider: true }, { label: 'Xóa thành viên', icon: Trash2, danger: true, onClick: () => setDeleteUser(member) });
                  return <tr key={member.id}><td><div className="row"><span className="user-avatar">{member.name.slice(0, 2).toUpperCase()}</span><div><div className="cell-main">{member.name}{member.id === user.id && <span className="muted" style={{ fontWeight: 400 }}> (bạn)</span>}</div><div className="cell-sub">{member.email}</div></div></div></td><td><Badge tone={member.role === 'owner' ? 'info' : 'neutral'}>{roleLabels[member.role]}</Badge></td><td className="small">{member.role === 'agent' ? (member.botAccess.length ? member.botAccess.map(access => `${access.botName} (${access.accessLevel === 'viewer' ? 'chỉ xem' : 'chỉnh sửa'})`).join(', ') : 'Chưa phân công chatbot') : 'Toàn bộ chatbot'}</td><td>{member.disabled ? <Badge tone="danger" dot>Đã khóa</Badge> : <Badge tone="success" dot>Đang hoạt động</Badge>}</td><td className="small muted">{formatRelative(member.updatedAt)}</td><td className="actions-cell"><ActionMenu label={`Thao tác cho ${member.name}`} items={items} /></td></tr>;
                })}</tbody></table></div>
              </section>
              <div className="notice info"><ShieldCheck size={15} aria-hidden /><span>Mật khẩu được băm bằng scrypt có salt. Phiên đăng nhập lưu cookie HttpOnly. Thay đổi vai trò hoặc khóa tài khoản có hiệu lực ngay ở backend; giao diện chỉ hỗ trợ trực quan.</span></div>
            </div>
          )}
          {section === 'account' && (
            <div className="stack">
              <div><h2 className="section-title" style={{ fontSize: 16 }}>Tài khoản của tôi</h2><p className="section-desc">Cập nhật tên hiển thị hoặc đổi mật khẩu. Email đăng nhập: {user?.email}.</p></div>
              <section className="panel" style={{ maxWidth: 620 }}>
                <div className="panel-head"><div><h2 className="section-title">Thông tin đăng nhập</h2><p className="section-desc">Sau khi đổi mật khẩu, các phiên đăng nhập khác của tài khoản sẽ bị đăng xuất.</p></div></div>
                <div className="panel-pad stack"><Field label="Tên hiển thị" htmlFor="acc-name"><input id="acc-name" className="input" value={account.name} onChange={event => setAccount(prev => ({ ...prev, name: event.target.value }))} maxLength={80} /></Field><hr className="divider tight" /><div className="label" style={{ marginBottom: 0 }}>Đổi mật khẩu</div><Field label="Mật khẩu hiện tại" htmlFor="acc-current"><input id="acc-current" className="input" type="password" autoComplete="current-password" value={account.currentPassword} onChange={event => setAccount(prev => ({ ...prev, currentPassword: event.target.value }))} /></Field><Field label="Mật khẩu mới" htmlFor="acc-new" hint="Tối thiểu 8 ký tự. Để trống cả hai ô mật khẩu nếu chỉ muốn đổi tên."><input id="acc-new" className="input" type="password" autoComplete="new-password" value={account.newPassword} onChange={event => setAccount(prev => ({ ...prev, newPassword: event.target.value }))} /></Field><div className="row" style={{ justifyContent: 'flex-end' }}><Button variant="primary" icon={Save} loading={accountSaving} onClick={saveAccount}>Lưu tài khoản</Button></div></div>
              </section>
            </div>
          )}
        </div>
      </div>

      <Modal open={providerModal.open} onClose={() => !providerSaving && setProviderModal({ open: false, provider: null })} title={providerModal.provider ? 'Chỉnh sửa nhà cung cấp AI' : 'Thêm nhà cung cấp AI'} description="API key được mã hóa khi lưu. Để trống ô API key khi chỉnh sửa nếu muốn giữ key hiện tại." size="wide" footer={<><Button variant="secondary" disabled={providerSaving} onClick={() => setProviderModal({ open: false, provider: null })}>Hủy</Button><Button variant="primary" loading={providerSaving} onClick={saveProvider}>Lưu nhà cung cấp</Button></>}>
        <div className="stack">{providerError && <div className="error-box" role="alert">{providerError}</div>}<div className="form-grid"><Field label="Loại nhà cung cấp" htmlFor="provider-type"><select id="provider-type" className="select" value={providerForm.type} onChange={event => onProviderType(event.target.value as ProviderType)}>{(Object.keys(typeLabels) as ProviderType[]).map(type => <option key={type} value={type}>{typeLabels[type]}</option>)}</select></Field><Field label="Tên hiển thị" htmlFor="provider-name"><input id="provider-name" className="input" value={providerForm.name} onChange={event => setProviderForm(prev => ({ ...prev, name: event.target.value }))} maxLength={80} /></Field><Field label="Base URL" htmlFor="provider-url" className="span-2" hint={providerForm.type === 'custom' ? 'Nhập endpoint tương thích OpenAI, thường kết thúc bằng /v1. Chỉ HTTPS; localhost chỉ được phép khi bật rõ cấu hình phát triển.' : 'Có thể giữ mặc định; thay đổi khi dùng proxy hoặc endpoint tương thích tương ứng.'}><input id="provider-url" className="input" value={providerForm.baseUrl} onChange={event => setProviderForm(prev => ({ ...prev, baseUrl: event.target.value }))} placeholder="https://api.example.com/v1" spellCheck={false} /></Field><Field label="Model mặc định" htmlFor="provider-model" hint="Được gợi ý khi tạo chatbot mới hoặc chọn nhà cung cấp."><input id="provider-model" className="input" value={providerForm.defaultModel} onChange={event => setProviderForm(prev => ({ ...prev, defaultModel: event.target.value }))} placeholder="Ví dụ: deepseek-flash" spellCheck={false} /></Field><Field label="API key" htmlFor="provider-key" className="span-2" hint={providerModal.provider?.hasKey ? `Đã lưu key kết thúc bằng ••••${providerModal.provider.keyLast4 || '••••'}. Nhập key mới để thay thế.` : providerForm.type === 'custom' ? 'Tùy chọn với endpoint local không cần key. Key vẫn được mã hóa nếu nhập.' : 'Bắt buộc. Key chỉ được gửi lên server qua HTTPS và không bao giờ trả về trong API.'}><input id="provider-key" className="input" type="password" autoComplete="new-password" value={providerForm.apiKey} onChange={event => setProviderForm(prev => ({ ...prev, apiKey: event.target.value }))} placeholder={providerModal.provider?.hasKey ? 'Để trống để giữ API key hiện tại' : 'Dán API key'} /></Field></div></div>
      </Modal>
      <ConfirmDialog open={!!deleteProvider} onClose={() => !providerDeleting && setDeleteProvider(null)} title="Xóa nhà cung cấp AI?" description={deleteProvider ? `${deleteProvider.name} sẽ bị xóa khỏi workspace.` : ''} confirmLabel="Xóa nhà cung cấp" danger loading={providerDeleting} onConfirm={removeProvider}><div className="notice warning"><AlertCircle size={15} aria-hidden /><span>Không thể xóa nhà cung cấp đang được chatbot hoặc phiên bản cấu hình sử dụng. Hãy chuyển các chatbot đó sang nhà cung cấp khác trước.</span></div></ConfirmDialog>
      <Modal open={userModal.open} onClose={() => !userSaving && setUserModal({ open: false, target: null })} title={userModal.target ? 'Chỉnh sửa thành viên' : 'Thêm thành viên'} description="Phân quyền được kiểm tra tại backend. Thành viên role agent chỉ thấy các chatbot được chọn." size="wide" footer={<><Button variant="secondary" disabled={userSaving} onClick={() => setUserModal({ open: false, target: null })}>Hủy</Button><Button variant="primary" loading={userSaving} onClick={saveUser}>{userModal.target ? 'Lưu thay đổi' : 'Tạo thành viên'}</Button></>}>
        <div className="stack">{userError && <div className="error-box" role="alert">{userError}</div>}<div className="form-grid"><Field label="Tên hiển thị" htmlFor="user-name"><input id="user-name" className="input" value={userForm.name} onChange={event => setUserForm(prev => ({ ...prev, name: event.target.value }))} maxLength={80} /></Field><Field label="Email đăng nhập" htmlFor="user-email" hint={userModal.target ? 'Email không thể thay đổi sau khi tạo.' : undefined}><input id="user-email" className="input" type="email" value={userForm.email} onChange={event => setUserForm(prev => ({ ...prev, email: event.target.value }))} disabled={Boolean(userModal.target)} autoComplete="off" /></Field><Field label="Vai trò" htmlFor="user-role"><select id="user-role" className="select" value={userForm.role} onChange={event => setUserForm(prev => ({ ...prev, role: event.target.value as Role }))}>{(['agent', 'admin', 'owner'] as Role[]).map(role => <option key={role} value={role}>{roleLabels[role]}</option>)}</select></Field><Field label={userModal.target ? 'Mật khẩu mới (tùy chọn)' : 'Mật khẩu'} htmlFor="user-password" hint="Tối thiểu 8 ký tự. Mật khẩu không bao giờ hiển thị lại."><input id="user-password" className="input" type="password" autoComplete="new-password" value={userForm.password} onChange={event => setUserForm(prev => ({ ...prev, password: event.target.value }))} placeholder={userModal.target ? 'Để trống để giữ mật khẩu hiện tại' : 'Tạo mật khẩu ban đầu'} /></Field>{userModal.target && <Field label="Trạng thái tài khoản"><Switch checked={!userForm.disabled} onChange={checked => setUserForm(prev => ({ ...prev, disabled: !checked }))} label={userForm.disabled ? 'Đang khóa' : 'Đang hoạt động'} /></Field>}</div>
          {userForm.role === 'agent' && <><hr className="divider tight" /><div><div className="label">Chatbot được truy cập</div><div className="hint" style={{ marginTop: 0, marginBottom: 8 }}>Chỉ các chatbot được chọn mới xuất hiện với thành viên này. “Chỉ xem” không thể sửa cấu hình, publish, xóa hay cập nhật trạng thái hội thoại.</div>{(botsState.data?.bots || []).length === 0 ? <div className="notice">Chưa có chatbot nào trong workspace. Bạn có thể tạo chatbot trước rồi phân công sau.</div> : <div className="stack xs">{(botsState.data?.bots || []).map(bot => { const value = userAccess[bot.id] || { checked: false, accessLevel: 'editor' as const }; return <div key={bot.id} className="row between" style={{ padding: '7px 9px', border: '1px solid var(--border)', borderRadius: 6 }}><label className="checkbox"><input type="checkbox" checked={value.checked} onChange={event => setUserAccess(prev => ({ ...prev, [bot.id]: { ...value, checked: event.target.checked } }))} /><span><strong style={{ fontWeight: 550 }}>{bot.name}</strong><span className="tiny muted" style={{ display: 'block' }}>{hostname(bot.websiteUrl)}</span></span></label><select className="select sm" style={{ width: 120 }} value={value.accessLevel} disabled={!value.checked} onChange={event => setUserAccess(prev => ({ ...prev, [bot.id]: { ...value, accessLevel: event.target.value as 'editor' | 'viewer' } }))} aria-label={`Quyền truy cập ${bot.name}`}><option value="editor">Chỉnh sửa</option><option value="viewer">Chỉ xem</option></select></div>; })}</div>}</div></>}
        </div>
      </Modal>
      <ConfirmDialog open={!!deleteUser} onClose={() => !userDeleting && setDeleteUser(null)} title="Xóa thành viên?" description={deleteUser ? `Tài khoản ${deleteUser.name} (${deleteUser.email}) sẽ bị xóa và đăng xuất khỏi mọi phiên.` : ''} confirmLabel="Xóa thành viên" danger loading={userDeleting} onConfirm={removeUser}><div className="notice danger"><AlertCircle size={15} aria-hidden /><span>Không thể khôi phục tài khoản đã xóa. Không thể xóa chính mình hoặc chủ sở hữu cuối cùng.</span></div></ConfirmDialog>
    </>
  );
}

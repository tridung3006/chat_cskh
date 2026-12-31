import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Archive, CheckCircle2, Clock3, History, Play, Power, RotateCcw, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '../../api';
import { useAsyncData, useDocumentTitle } from '../../hooks';
import type { BotDetail } from '../../types';
import { formatBytes, formatDate, formatRelative, statusLabel } from '../../utils';
import { Badge, Button, ConfirmDialog, Field, Modal, PageHeader, StatusBadge, useToast, UnsavedDialog, useUnsavedChanges } from '../../ui';
import { useBot } from '../../components/BotLayout';

const actionLabels: Record<string, string> = {
  'bot.create': 'Tạo chatbot', 'bot.update': 'Cập nhật thông tin chatbot', 'bot.status': 'Đổi trạng thái chatbot', 'config.save_draft': 'Lưu bản nháp cấu hình',
  'config.publish': 'Publish cấu hình', 'config.restore_version': 'Khôi phục phiên bản cấu hình', 'bot.duplicate': 'Nhân bản chatbot', 'bot.delete': 'Xóa chatbot',
  'domain.add': 'Thêm domain', 'domain.remove': 'Xóa domain', 'knowledge.source.create': 'Thêm nguồn kiến thức', 'knowledge.source.update': 'Cập nhật nguồn kiến thức',
  'knowledge.source.delete': 'Xóa nguồn kiến thức', 'knowledge.source.upload': 'Tải lên tài liệu', 'knowledge.index.completed': 'Lập chỉ mục hoàn tất', 'knowledge.index.failed': 'Lập chỉ mục thất bại',
  'asset.upload': 'Tải lên ảnh thương hiệu', 'installation.check': 'Kiểm tra kết nối widget', 'conversations.purge': 'Xóa lịch sử hội thoại', 'legacy.migration': 'Di chuyển dữ liệu phiên bản cũ',
  'lead.update': 'Cập nhật trạng thái / ghi chú lead', 'lead.delete': 'Xóa dữ liệu customer lead', 'lead.email.retry': 'Gửi lại email thông báo lead',
  'lead_email.update': 'Cập nhật cấu hình Email Notification', 'lead_email.test': 'Gửi email thử nghiệm', 'leads.purge_expired': 'Tự dọn lead hết thời hạn lưu trữ'
};

export function BotSettings() {
  const { bot, setBot, reload } = useBot();
  useDocumentTitle(`${bot.name} · Thiết lập`);
  const toast = useToast(); const navigate = useNavigate();
  const [form, setForm] = useState({ name: bot.name, websiteUrl: bot.websiteUrl, monthlyBudgetUsd: bot.monthlyBudgetUsd, monthlyRequestLimit: bot.monthlyRequestLimit, retentionDays: bot.retentionDays });
  const savedString = useMemo(() => JSON.stringify({ name: bot.name, websiteUrl: bot.websiteUrl, monthlyBudgetUsd: bot.monthlyBudgetUsd, monthlyRequestLimit: bot.monthlyRequestLimit, retentionDays: bot.retentionDays }), [bot.name, bot.websiteUrl, bot.monthlyBudgetUsd, bot.monthlyRequestLimit, bot.retentionDays]);
  const dirty = JSON.stringify(form) !== savedString;
  const blocker = useUnsavedChanges(dirty && bot.canManage);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgeBefore, setPurgeBefore] = useState('');
  const [purging, setPurging] = useState(false);
  const auditState = useAsyncData(() => api<{ logs: any[] }>(`/api/bots/${bot.id}/audit`), [bot.id]);
  useEffect(() => { setForm({ name: bot.name, websiteUrl: bot.websiteUrl, monthlyBudgetUsd: bot.monthlyBudgetUsd, monthlyRequestLimit: bot.monthlyRequestLimit, retentionDays: bot.retentionDays }); }, [bot.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm(prev => ({ ...prev, [key]: value }));
  const save = async (): Promise<boolean> => {
    if (!bot.canManage) return false;
    if (form.name.trim().length < 2) { toast.error('Tên chatbot cần ít nhất 2 ký tự.'); return false; }
    setSaving(true);
    try {
      const data = await api<{ bot: BotDetail }>(`/api/bots/${bot.id}`, { method: 'PATCH', body: JSON.stringify({ name: form.name.trim(), websiteUrl: form.websiteUrl.trim(), monthlyBudgetUsd: Number(form.monthlyBudgetUsd), monthlyRequestLimit: Number(form.monthlyRequestLimit), retentionDays: Number(form.retentionDays) }) });
      setBot(data.bot); setForm({ name: data.bot.name, websiteUrl: data.bot.websiteUrl, monthlyBudgetUsd: data.bot.monthlyBudgetUsd, monthlyRequestLimit: data.bot.monthlyRequestLimit, retentionDays: data.bot.retentionDays });
      toast.success('Đã lưu thiết lập chatbot.'); await auditState.reload(true); return true;
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể lưu thiết lập.'); return false; }
    finally { setSaving(false); }
  };
  const changeStatus = async (next: 'active' | 'disabled' | 'archived' | 'restore') => {
    setActionBusy(true);
    try {
      if (next === 'restore') await api(`/api/bots/${bot.id}/restore`, { method: 'POST' });
      else if (next === 'archived') await api(`/api/bots/${bot.id}/archive`, { method: 'POST' });
      else await api(`/api/bots/${bot.id}/status`, { method: 'POST', body: JSON.stringify({ status: next }) });
      await reload(true); await auditState.reload(true); setArchiveOpen(false);
      toast.success(next === 'restore' ? 'Đã khôi phục chatbot.' : next === 'archived' ? 'Đã lưu trữ chatbot.' : next === 'active' ? 'Đã bật chatbot.' : 'Đã tạm dừng chatbot.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể đổi trạng thái chatbot.'); }
    finally { setActionBusy(false); }
  };
  const deleteBot = async () => {
    if (deleteConfirm.trim() !== bot.name) return;
    setActionBusy(true);
    try { await api(`/api/bots/${bot.id}`, { method: 'DELETE' }); toast.success(`Đã xóa vĩnh viễn ${bot.name}.`); navigate('/chatbots', { replace: true }); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xóa chatbot.'); }
    finally { setActionBusy(false); }
  };
  const purge = async () => {
    setPurging(true);
    try {
      const data = await api<{ deleted: number }>('/api/conversations/purge', { method: 'POST', body: JSON.stringify({ botId: bot.id, before: purgeBefore ? new Date(`${purgeBefore}T23:59:59.999`).toISOString() : undefined }) });
      toast.success(`Đã xóa ${data.deleted} cuộc hội thoại${purgeBefore ? ` trước ngày ${formatDate(`${purgeBefore}T12:00:00`, false)}` : ''}.`); setPurgeOpen(false); setPurgeBefore(''); await auditState.reload(true);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xóa lịch sử hội thoại.'); }
    finally { setPurging(false); }
  };

  return (
    <>
      <PageHeader title="Thiết lập chatbot" description={`Thông tin nhận diện, giới hạn sử dụng, thời gian lưu và trạng thái của ${bot.name}.`} />
      {!bot.canManage && <div className="notice warning" style={{ marginBottom: 14 }}><AlertCircle size={15} aria-hidden /><span>Chỉ chủ sở hữu hoặc quản trị viên workspace mới có thể đổi thiết lập này. Bạn đang xem ở chế độ chỉ đọc.</span></div>}
      <div className="two-col">
        <div className="stack">
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Thông tin & giới hạn sử dụng</h2><p className="section-desc">Các giới hạn được kiểm tra ở backend khi widget nhận câu hỏi mới.</p></div></div>
            <div className="panel-pad stack">
              <div className="form-grid">
                <Field label="Tên chatbot" htmlFor="settings-name" hint="Tên quản trị, dùng để phân biệt trong danh sách và báo cáo. Không tự đổi tên hiển thị trên widget nếu bạn đã tùy chỉnh riêng."><input id="settings-name" className="input" value={form.name} onChange={event => set('name', event.target.value)} maxLength={80} disabled={!bot.canManage} /></Field>
                <Field label="Website" htmlFor="settings-website" hint="Thay đổi website không tự thêm domain vào Allowed Domains; hãy quản lý domain trong tab Cài đặt mã nhúng."><input id="settings-website" className="input" value={form.websiteUrl} onChange={event => set('websiteUrl', event.target.value)} inputMode="url" disabled={!bot.canManage} /></Field>
                <Field label="Ngân sách AI hàng tháng (USD)" htmlFor="settings-budget" hint="0 = không giới hạn. Khi chi phí ước tính trong tháng đạt ngưỡng, widget trả thông báo giới hạn và không gọi AI. Chỉ tính hội thoại khách thật."><input id="settings-budget" className="input" type="number" min={0} max={1000000} step={0.01} value={form.monthlyBudgetUsd} onChange={event => set('monthlyBudgetUsd', Number(event.target.value))} disabled={!bot.canManage} /></Field>
                <Field label="Giới hạn lượt gọi AI hàng tháng" htmlFor="settings-requests" hint="0 = không giới hạn. Đếm cả lượt thành công và lỗi gọi AI, không gồm Playground."><input id="settings-requests" className="input" type="number" min={0} max={100000000} step={1} value={form.monthlyRequestLimit} onChange={event => set('monthlyRequestLimit', Number(event.target.value))} disabled={!bot.canManage} /></Field>
                <Field label="Thời gian lưu lịch sử hội thoại (ngày)" htmlFor="settings-retention" className="span-2" hint="Hội thoại khách cũ hơn số ngày này sẽ được xóa tự động (kiểm tra định kỳ). Usage log không chứa nội dung hội thoại vẫn được giữ để đối soát chi phí."><input id="settings-retention" className="input" type="number" min={1} max={3650} value={form.retentionDays} onChange={event => set('retentionDays', Number(event.target.value))} disabled={!bot.canManage} /></Field>
              </div>
              <div className="notice"><Clock3 size={15} aria-hidden /><span>Hiện có {formatDate(bot.updatedAt)} cập nhật gần nhất. Lịch sử Playground được tách khỏi hội thoại khách và không tính vào báo cáo hay ngân sách.</span></div>
            </div>
            {bot.canManage && <div className="save-bar" style={{ margin: '0 16px 14px' }}><div className="state">{dirty ? <><span className="dot" style={{ background: '#c58a1d' }} />Có thay đổi chưa lưu</> : <><CheckCircle2 size={14} style={{ color: 'var(--success)' }} />Thiết lập đã được lưu</>}</div><div className="actions"><Button variant="secondary" icon={Save} loading={saving} disabled={!dirty} onClick={save}>Lưu thiết lập</Button></div></div>}
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Xóa lịch sử hội thoại</h2><p className="section-desc">Xóa vĩnh viễn hội thoại khách thật của chatbot này. Hành động không thể hoàn tác; hãy sao lưu CSV trước nếu cần.</p></div><Trash2 size={17} className="muted" aria-hidden /></div>
            <div className="panel-pad row between wrap"><div className="small muted" style={{ maxWidth: 560 }}>Có thể xóa toàn bộ lịch sử hoặc chỉ hội thoại trước một ngày. Usage log tổng hợp (token, chi phí, lỗi) không chứa nội dung câu hỏi vẫn được giữ.</div><Button variant="danger" icon={Trash2} onClick={() => { setPurgeBefore(''); setPurgeOpen(true); }} disabled={!bot.canEdit}>Xóa lịch sử hội thoại…</Button></div>
          </section>
        </div>
        <div className="stack">
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Trạng thái chatbot</h2><p className="section-desc">Bật/tắt hiển thị widget hoặc lưu trữ chatbot.</p></div><StatusBadge status={bot.status} /></div>
            <div className="panel-pad stack sm">
              {bot.status === 'draft' && <div className="notice info"><AlertCircle size={15} aria-hidden /><span>Chatbot chưa được publish. Hãy cấu hình AI và publish trước khi bật.</span></div>}
              {bot.status === 'archived' && <div className="notice warning"><Archive size={15} aria-hidden /><span>Chatbot đang lưu trữ. Khôi phục sẽ đưa chatbot về trạng thái tạm dừng để bạn kiểm tra trước khi bật lại.</span></div>}
              {bot.canManage && <div className="row wrap">
                {bot.status === 'active' && <Button variant="secondary" icon={Power} loading={actionBusy} onClick={() => changeStatus('disabled')}>Tạm dừng chatbot</Button>}
                {bot.status === 'disabled' && <Button variant="primary" icon={Play} loading={actionBusy} onClick={() => changeStatus('active')}>Bật chatbot</Button>}
                {bot.status === 'draft' && <Button variant="primary" icon={Play} loading={actionBusy} disabled title="Cần publish trước khi bật" onClick={() => changeStatus('active')}>Bật chatbot</Button>}
                {bot.status === 'archived' ? <Button variant="primary" icon={RotateCcw} loading={actionBusy} onClick={() => changeStatus('restore')}>Khôi phục khỏi lưu trữ</Button> : bot.status !== 'draft' && <Button variant="secondary" icon={Archive} onClick={() => setArchiveOpen(true)} disabled={actionBusy}>Lưu trữ…</Button>}
              </div>}
              {bot.status === 'draft' && <Button variant="ghost" size="sm" onClick={() => navigate(`/bots/${bot.id}/ai`)}>Mở cấu hình AI để publish</Button>}
              <div className="hint">Mã nhúng và Widget ID không thay đổi khi bật/tắt hoặc lưu trữ. Khách sẽ không thấy widget khi chatbot tạm dừng hoặc lưu trữ.</div>
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Vùng nguy hiểm</h2><p className="section-desc">Thao tác không thể hoàn tác.</p></div></div>
            <div className="panel-pad stack sm">
              {bot.status === 'archived' ? <><div className="notice danger"><Trash2 size={15} aria-hidden /><span>Xóa vĩnh viễn sẽ xóa cấu hình, kiến thức, hội thoại, domain và mã nhúng của chatbot. Không thể khôi phục.</span></div><Button variant="danger-solid" icon={Trash2} onClick={() => { setDeleteConfirm(''); setDeleteOpen(true); }} disabled={!bot.canManage}>Xóa vĩnh viễn chatbot…</Button></> : <><div className="small muted">Muốn xóa vĩnh viễn? Hãy lưu trữ chatbot trước, sau đó quay lại đây để xóa.</div>{bot.canManage && <Button variant="secondary" icon={Archive} onClick={() => setArchiveOpen(true)}>Lưu trữ chatbot…</Button>}</>}
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Quyền truy cập</h2><p className="section-desc">Ai có thể xem hoặc sửa chatbot này.</p></div><ShieldCheck size={17} className="muted" aria-hidden /></div>
            <div className="panel-pad stack xs">
              <div className="row between small"><span className="muted">Vai trò của bạn</span><span className="strong">{bot.accessLevel === 'editor' ? 'Có thể chỉnh sửa' : 'Chỉ xem'}</span></div>
              <div className="row between small"><span className="muted">Quản lý thành viên & phân quyền</span><Link to="/settings?section=team" className="text-link">Mở Cài đặt → Đội ngũ</Link></div>
              <div className="hint" style={{ marginTop: 5 }}>Thành viên role “agent” chỉ truy cập được các chatbot được phân công. Mọi API quản trị đều kiểm tra quyền ở backend.</div>
            </div>
          </section>
        </div>
      </div>
      <section className="panel" style={{ marginTop: 18 }}>
        <div className="panel-head"><div><h2 className="section-title">Lịch sử thay đổi gần đây</h2><p className="section-desc">Audit log của những thay đổi quan trọng. Không ghi nội dung hội thoại, API key hay System Prompt đầy đủ.</p></div><History size={17} className="muted" aria-hidden /></div>
        {auditState.loading && !auditState.data ? <div className="panel-pad"><div className="skeleton" style={{ height: 80 }} /></div> : auditState.data?.logs.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Thời gian</th><th>Hành động</th><th>Người thực hiện</th><th>Chi tiết</th></tr></thead><tbody>{auditState.data.logs.slice(0, 12).map(log => { const d = log.details || {}; const detail = d.version ? `Phiên bản v${d.version}` : d.deleted !== undefined ? `${d.deleted} hội thoại đã xóa` : d.name || d.origin || d.type || (d.to ? `Sang trạng thái ${statusLabel(d.to)}` : '—'); return <tr key={log.id}><td><span className="small">{formatDate(log.createdAt)}</span><div className="cell-sub">{formatRelative(log.createdAt)}</div></td><td><span className="strong small">{actionLabels[log.action] || log.action}</span></td><td className="small">{log.userName}</td><td className="small muted break">{detail}</td></tr>; })}</tbody></table></div> : <div className="panel-pad small muted">Chưa có bản ghi thay đổi nào.</div>}
      </section>
      <ConfirmDialog open={archiveOpen} onClose={() => !actionBusy && setArchiveOpen(false)} title="Lưu trữ chatbot?" description={`${bot.name} sẽ ngừng phục vụ khách ngay lập tức nhưng dữ liệu vẫn được giữ lại.`} confirmLabel="Lưu trữ" danger loading={actionBusy} onConfirm={() => changeStatus('archived')}>
        <div className="notice warning"><Archive size={15} aria-hidden /><span>Bạn có thể khôi phục chatbot bất cứ lúc nào. Widget sẽ hoạt động trở lại sau khi bạn bật lại chatbot.</span></div>
      </ConfirmDialog>
      <Modal open={deleteOpen} onClose={() => !actionBusy && setDeleteOpen(false)} title="Xóa vĩnh viễn chatbot?" description="Hành động này không thể hoàn tác." footer={<><Button variant="secondary" disabled={actionBusy} onClick={() => setDeleteOpen(false)}>Hủy</Button><Button variant="danger-solid" loading={actionBusy} disabled={deleteConfirm.trim() !== bot.name} onClick={deleteBot}>Xóa vĩnh viễn</Button></>}>
        <div className="stack"><div className="notice danger"><Trash2 size={15} aria-hidden /><span>Toàn bộ cấu hình, nguồn kiến thức, chỉ mục, hội thoại, domain, ảnh và lịch sử cấu hình của chatbot sẽ bị xóa. Website đang dùng mã nhúng sẽ không còn chatbot.</span></div><Field label="Nhập chính xác tên chatbot để xác nhận" htmlFor="settings-delete-confirm"><input id="settings-delete-confirm" className="input" value={deleteConfirm} onChange={event => setDeleteConfirm(event.target.value)} placeholder={bot.name} autoComplete="off" /></Field></div>
      </Modal>
      <Modal open={purgeOpen} onClose={() => !purging && setPurgeOpen(false)} title="Xóa lịch sử hội thoại?" description={`Hội thoại khách thật của ${bot.name} sẽ bị xóa vĩnh viễn. Hành động không thể hoàn tác.`} footer={<><Button variant="secondary" disabled={purging} onClick={() => setPurgeOpen(false)}>Hủy</Button><Button variant="danger-solid" loading={purging} icon={Trash2} onClick={purge}>Xóa lịch sử</Button></>}>
        <div className="stack"><div className="notice danger"><AlertCircle size={15} aria-hidden /><span>{purgeBefore ? `Chỉ xóa các hội thoại có tin nhắn cuối trước ngày ${formatDate(`${purgeBefore}T12:00:00`, false)}.` : 'Sẽ xóa toàn bộ hội thoại khách thật của chatbot này. Hội thoại Playground và usage log chi phí không bị xóa.'}</span></div><Field label="Chỉ xóa hội thoại trước ngày (tùy chọn)" htmlFor="purge-before" hint="Để trống để xóa toàn bộ lịch sử hội thoại thật của chatbot này."><input id="purge-before" type="date" className="input" value={purgeBefore} max={new Date().toISOString().slice(0, 10)} onChange={event => setPurgeBefore(event.target.value)} /></Field></div>
      </Modal>
      <UnsavedDialog blocker={blocker} />
    </>
  );
}

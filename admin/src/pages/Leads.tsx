import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, ClipboardList, Download, Mail, RefreshCw, Save, Search, Trash2 } from 'lucide-react';
import { api, downloadCsv } from '../api';
import { useAsyncData, useDocumentTitle } from '../hooks';
import type { BotSummary, LeadRecord } from '../types';
import { cx, formatDate, formatNumber, formatRelative, localDateInput } from '../utils';
import { Badge, Button, ConfirmDialog, Drawer, EmptyState, ErrorBlock, Field, PageHeader, SkeletonRows, useToast } from '../ui';

const statusOptions = [
  { value: 'new', label: 'Mới' }, { value: 'contacted', label: 'Đã liên hệ' },
  { value: 'in_progress', label: 'Đang xử lý' }, { value: 'completed', label: 'Hoàn tất' }
];
const emailStatusOptions = [
  { value: 'pending', label: 'Chờ gửi' }, { value: 'sent', label: 'Đã gửi' }, { value: 'failed', label: 'Gửi lỗi' }
];
const statusLabel = (value: string) => statusOptions.find(item => item.value === value)?.label || value;
const emailStatusLabel = (value: string) => emailStatusOptions.find(item => item.value === value)?.label || value;
const statusTone = (value: string): 'success' | 'warning' | 'danger' | 'neutral' | 'info' => value === 'completed' ? 'success' : value === 'in_progress' ? 'info' : value === 'contacted' ? 'warning' : 'neutral';
const emailTone = (value: string): 'success' | 'warning' | 'danger' | 'neutral' | 'info' => value === 'sent' ? 'success' : value === 'failed' ? 'danger' : 'warning';

export function Leads({ fixedBotId }: { fixedBotId?: string }) {
  useDocumentTitle(fixedBotId ? 'Customer Leads · chatbot' : 'Customer Leads');
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [searchText, setSearchText] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [botFilter, setBotFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [emailFilter, setEmailFilter] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('lead'));
  const [status, setStatus] = useState('new');
  const [note, setNote] = useState('');
  const [savingLead, setSavingLead] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const pageSize = 25;
  const activeBot = fixedBotId || botFilter;
  useEffect(() => { const timer = window.setTimeout(() => { setAppliedSearch(searchText.trim()); setPage(1); }, 300); return () => window.clearTimeout(timer); }, [searchText]);
  useEffect(() => { setPage(1); }, [botFilter, statusFilter, emailFilter, from, to]);
  const query = useMemo(() => {
    const q = new URLSearchParams();
    if (activeBot) q.set('botId', activeBot);
    if (statusFilter) q.set('status', statusFilter);
    if (emailFilter) q.set('emailStatus', emailFilter);
    if (appliedSearch) q.set('search', appliedSearch);
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    q.set('page', String(page)); q.set('pageSize', String(pageSize));
    return q;
  }, [activeBot, statusFilter, emailFilter, appliedSearch, from, to, page]);
  const queryKey = query.toString();
  const exportQueryKey = useMemo(() => { const q = new URLSearchParams(query); q.delete('page'); q.delete('pageSize'); return q.toString(); }, [query]);
  const listState = useAsyncData(() => api<{ leads: LeadRecord[]; pagination: { page: number; total: number; totalPages: number; pageSize: number } }>(`/api/leads?${queryKey}`), [queryKey]);
  const botsState = useAsyncData(() => fixedBotId ? Promise.resolve({ bots: [] as BotSummary[] }) : api<{ bots: BotSummary[] }>('/api/bots'), [fixedBotId]);
  const detailState = useAsyncData(() => selectedId ? api<{ lead: LeadRecord }>(`/api/leads/${selectedId}`) : Promise.resolve(null), [selectedId]);
  const list = listState.data?.leads || [];
  const pagination = listState.data?.pagination;
  const selected = detailState.data?.lead || null;
  useEffect(() => { if (selected) { setStatus(selected.status); setNote(selected.note || ''); } }, [selected?.id, selected?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeDetail = () => { setSelectedId(null); setDeleteOpen(false); };
  const reload = async (quiet = true) => { await listState.reload(quiet); if (selectedId) await detailState.reload(true); };
  const saveLead = async () => {
    if (!selected || !selected.permissions.write) return;
    const patch: Record<string, string> = {};
    if (status !== selected.status) patch.status = status;
    if (note.trim() !== (selected.note || '')) patch.note = note;
    if (!Object.keys(patch).length) { toast.info('Không có thay đổi trạng thái hoặc ghi chú.'); return; }
    setSavingLead(true);
    try {
      const data = await api<{ lead: LeadRecord }>(`/api/leads/${selected.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      detailState.setData({ lead: data.lead }); setStatus(data.lead.status); setNote(data.lead.note || '');
      toast.success('Đã cập nhật yêu cầu tư vấn.'); await listState.reload(true);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể cập nhật yêu cầu.'); }
    finally { setSavingLead(false); }
  };
  const retryEmail = async () => {
    if (!selected?.permissions.write) return;
    setRetrying(true);
    try {
      const data = await api<{ ok: boolean; result?: { code?: string; message?: string }; lead: LeadRecord }>(`/api/leads/${selected.id}/retry-email`, { method: 'POST', body: '{}' });
      detailState.setData({ lead: data.lead });
      if (data.ok) toast.success('Đã gửi lại email thông báo.'); else toast.error(data.result?.message || 'Gửi lại email thất bại.');
      await listState.reload(true);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể gửi lại email.'); }
    finally { setRetrying(false); }
  };
  const deleteLead = async () => {
    if (!selected?.permissions.manage) return;
    setDeleting(true);
    try {
      await api(`/api/leads/${selected.id}`, { method: 'DELETE' });
      setDeleteOpen(false); setSelectedId(null); toast.success('Đã xóa dữ liệu khách hàng.'); await listState.reload(true);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xóa dữ liệu.'); }
    finally { setDeleting(false); }
  };
  const exportCsv = async () => {
    setExporting(true);
    try { await downloadCsv(`/api/leads/export.csv?${exportQueryKey}`, `chat-studio-customer-leads-${localDateInput()}.csv`); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xuất CSV.'); }
    finally { setExporting(false); }
  };
  const clearFilters = () => { setSearchText(''); setAppliedSearch(''); setBotFilter(''); setStatusFilter(''); setEmailFilter(''); setFrom(''); setTo(''); setPage(1); };
  const hasFilters = Boolean(searchText || appliedSearch || botFilter || statusFilter || emailFilter || from || to);
  const pageNumber = pagination?.page || 1;
  const totalPages = pagination?.totalPages || 1;

  return (
    <>
      <PageHeader title="Customer Leads" description={fixedBotId ? 'Thông tin khách hàng đã gửi trong Lead Capture Form của chatbot này.' : 'Quản lý thông tin khách hàng để lại cho nhân viên tư vấn, trạng thái xử lý, email thông báo và lịch sử đồng ý dữ liệu cá nhân.'}
        actions={<><Button variant="secondary" icon={RefreshCw} loading={listState.loading} onClick={() => listState.reload(true)}>Làm mới</Button><Button variant="secondary" icon={Download} loading={exporting} disabled={!list.length} onClick={exportCsv}>Xuất CSV</Button></>} />
      <section className="panel" style={{ marginBottom: 14 }}>
        <div className="panel-pad">
          <div className="row wrap" style={{ gap: 10, alignItems: 'end' }}>
            <Field label="Tìm kiếm" htmlFor="leads-search" className="grow"><div className="input-affix"><Search size={14} aria-hidden /><input id="leads-search" className="input" value={searchText} onChange={event => setSearchText(event.target.value)} placeholder="Mã yêu cầu, nội dung đã điền, ghi chú…" /></div></Field>
            {!fixedBotId && <Field label="Chatbot" htmlFor="leads-bot"><select id="leads-bot" className="select" value={botFilter} onChange={event => setBotFilter(event.target.value)}><option value="">Tất cả chatbot được cấp quyền</option>{(botsState.data?.bots || []).map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}</select></Field>}
            <Field label="Trạng thái xử lý" htmlFor="leads-status"><select id="leads-status" className="select" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="">Tất cả</option>{statusOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
            <Field label="Trạng thái email" htmlFor="leads-email-status"><select id="leads-email-status" className="select" value={emailFilter} onChange={event => setEmailFilter(event.target.value)}><option value="">Tất cả</option>{emailStatusOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
            <Field label="Từ ngày" htmlFor="leads-from"><input id="leads-from" className="input" type="date" value={from} onChange={event => setFrom(event.target.value)} /></Field>
            <Field label="Đến ngày" htmlFor="leads-to"><input id="leads-to" className="input" type="date" value={to} onChange={event => setTo(event.target.value)} /></Field>
            {hasFilters && <Button variant="secondary" size="sm" icon={RefreshCw} onClick={clearFilters}>Xóa bộ lọc</Button>}
          </div>
        </div>
      </section>
      <section className="panel">
        <div className="panel-head"><div><h2 className="section-title">Yêu cầu tư vấn</h2><p className="section-desc">{formatNumber(pagination?.total || 0)} lead · trang {pageNumber}/{totalPages}. Thông tin hiển thị theo snapshot của form tại thời điểm khách gửi.</p></div><Badge>{formatNumber(list.length)} dòng</Badge></div>
        {listState.error && <div className="panel-pad"><ErrorBlock message={listState.error.message} onRetry={() => listState.reload()} /></div>}
        {listState.loading && !listState.data ? <div className="panel-pad"><SkeletonRows rows={5} /></div> : list.length === 0 ? <EmptyState icon={ClipboardList} title="Chưa có khách hàng nào để lại thông tin" description={hasFilters ? 'Không có lead khớp bộ lọc hiện tại. Thử xóa bộ lọc để xem tất cả.' : botFilter || fixedBotId ? 'Khi khách điền Lead Capture Form trong chatbot, thông tin sẽ xuất hiện tại đây.' : 'Chọn một chatbot hoặc chờ khách gửi Lead Capture Form.'} action={hasFilters ? <Button variant="secondary" size="sm" onClick={clearFilters}>Xóa bộ lọc</Button> : undefined} /> :
          <div className="table-wrap"><table className="data-table"><thead><tr><th>Khách hàng</th>{!fixedBotId && <th>Chatbot</th>}<th>Nhận lúc</th><th>Trạng thái xử lý</th><th>Email</th><th>Ghi chú</th><th className="actions-cell" /></tr></thead>
            <tbody>{list.map(lead => <tr key={lead.id} onClick={() => setSelectedId(lead.id)} style={{ cursor: 'pointer' }}><td style={{ minWidth: 210 }}><div className="cell-main strong">{lead.leadCode}</div><div className="cell-sub">{lead.fields.slice(0, 3).map(field => `${field.label}: ${field.displayValue || '—'}`).join(' · ')}</div></td>{!fixedBotId && <td>{lead.botName}</td>}<td><div className="small" title={formatDate(lead.createdAt)}>{formatRelative(lead.createdAt)}</div><div className="cell-sub">{formatDate(lead.createdAt)}</div></td><td><Badge tone={statusTone(lead.status)}>{statusLabel(lead.status)}</Badge></td><td><Badge tone={emailTone(lead.emailStatus)} dot>{emailStatusLabel(lead.emailStatus)}</Badge><div className="cell-sub">{formatNumber(lead.emailAttempts)} lần gửi</div></td><td style={{ maxWidth: 180 }}><div className="small truncate" title={lead.note || ''}>{lead.note || '—'}</div></td><td className="actions-cell"><Button variant="secondary" size="sm" onClick={event => { event.stopPropagation(); setSelectedId(lead.id); }}>Xem</Button></td></tr>)}</tbody>
          </table></div>}
        {totalPages > 1 && <div className="panel-foot row between"><Button variant="secondary" size="sm" disabled={pageNumber <= 1} onClick={() => setPage(pageNumber - 1)}>Trang trước</Button><span className="small muted">Trang {pageNumber} / {totalPages}</span><Button variant="secondary" size="sm" disabled={pageNumber >= totalPages} onClick={() => setPage(pageNumber + 1)}>Trang sau</Button></div>}
      </section>
      <Drawer open={Boolean(selectedId) && Boolean(selected || detailState.loading)} onClose={closeDetail} title={selected ? `Lead ${selected.leadCode}` : 'Đang tải lead…'} description={selected ? `${selected.botName} · nhận ${formatDate(selected.createdAt)}` : ''} wide
        footer={selected ? <div className="row between wrap" style={{ width: '100%' }}><div className="row">{selected.permissions.manage && <Button variant="danger" icon={Trash2} disabled={!selected.permissions.manage} onClick={() => setDeleteOpen(true)}>Xóa dữ liệu</Button>}</div><div className="row"><Button variant="secondary" onClick={closeDetail}>Đóng</Button>{selected.permissions.write && <Button variant="primary" icon={Save} loading={savingLead} disabled={!selected.permissions.write} onClick={saveLead}>Lưu trạng thái &amp; ghi chú</Button>}</div></div> : undefined}>
        {detailState.error && <ErrorBlock message={detailState.error.message} onRetry={() => detailState.reload()} />}
        {detailState.loading && !selected ? <SkeletonRows rows={6} /> : selected && <>
          <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}><Badge tone={statusTone(selected.status)} dot>{statusLabel(selected.status)}</Badge><Badge tone={emailTone(selected.emailStatus)} dot>{emailStatusLabel(selected.emailStatus)}</Badge><Badge tone="info">Đã đồng ý xử lý dữ liệu cá nhân</Badge><Badge>Phiên bản đồng ý v{selected.consentVersion}</Badge></div>
          <div className="stack">
            <section className="panel"><div className="panel-head"><div><h3 className="section-title">Thông tin khách hàng đã điền</h3><p className="section-desc">Các trường và nhãn được chụp lại từ cấu hình form tại thời điểm gửi; đổi form sau này không ảnh hưởng lead này.</p></div></div><div className="panel-pad stack xs">{selected.fields.map(field => <dl className="kv" key={field.id}><dt>{field.label}</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{field.displayValue || '—'}</dd></dl>)}</div></section>
            <section className="panel"><div className="panel-head"><div><h3 className="section-title">Đồng ý xử lý dữ liệu cá nhân</h3><p className="section-desc">Bằng chứng đồng ý được lưu cùng lead: thời điểm, nội dung, nhãn checkbox và phiên bản.</p></div><CheckCircle2 size={17} className="muted" aria-hidden /></div><div className="panel-pad stack sm"><dl className="kv"><dt>Thời điểm đồng ý</dt><dd>{formatDate(selected.consentAcceptedAt)}</dd></dl><dl className="kv"><dt>Phiên bản / bên kiểm soát</dt><dd>v{selected.consentVersion} · {selected.controllerName || '—'}</dd></dl><dl className="kv"><dt>Thời hạn lưu trữ</dt><dd>{formatNumber(selected.retentionDays)} ngày · hết hạn {formatDate(selected.expiresAt)}</dd></dl><div><div className="label">Nhãn checkbox khách đã chấp thuận</div><div className="small" style={{ whiteSpace: 'pre-wrap' }}>{selected.consentCheckboxLabel}</div></div><details><summary className="small" style={{ cursor: 'pointer' }}>Xem nội dung đồng ý đã lưu</summary><pre className="small" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', lineHeight: 1.55, margin: '10px 0 0' }}>{selected.consentText}</pre></details></div></section>
            <section className="panel"><div className="panel-head"><div><h3 className="section-title">Xử lý & ghi chú nội bộ</h3></div></div><div className="panel-pad stack"><Field label="Trạng thái xử lý" htmlFor="lead-status"><select id="lead-status" className="select" value={status} disabled={!selected.permissions.write} onChange={event => setStatus(event.target.value)}>{statusOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field><Field label="Ghi chú nội bộ" htmlFor="lead-note" hint="Chỉ hiển thị cho người có quyền xem Customer Leads; không ghi vào email, không gửi sang LLM hoặc log ứng dụng."><textarea id="lead-note" className="textarea tall" maxLength={5000} value={note} disabled={!selected.permissions.write} onChange={event => setNote(event.target.value)} placeholder="Ví dụ: Đã gọi lúc 15h, khách hẹn trao đổi lại…" /></Field>{!selected.permissions.write && <div className="hint">Bạn chỉ có quyền xem; không thể sửa trạng thái/ghi chú.</div>}</div></section>
            <section className="panel"><div className="panel-head"><div><h3 className="section-title">Email thông báo nội bộ</h3><p className="section-desc">Trạng thái gửi tới các địa chỉ nhận đã cấu hình. Gửi lỗi không làm mất lead; worker tự gửi lại.</p></div><Mail size={17} className="muted" aria-hidden /></div><div className="panel-pad stack sm"><dl className="kv"><dt>Trạng thái email</dt><dd><Badge tone={emailTone(selected.emailStatus)} dot>{emailStatusLabel(selected.emailStatus)}</Badge></dd></dl><dl className="kv"><dt>Số lần thử / gần nhất</dt><dd>{formatNumber(selected.emailAttempts)} lần{selected.emailLastAttemptAt ? ` · ${formatDate(selected.emailLastAttemptAt)}` : ''}</dd></dl>{selected.emailSentAt && <dl className="kv"><dt>Đã gửi lúc</dt><dd>{formatDate(selected.emailSentAt)}</dd></dl>}{selected.resendMessageId && <dl className="kv"><dt>Resend ID</dt><dd><code>{selected.resendMessageId}</code></dd></dl>}{selected.emailLastError && <div className="notice danger small" style={{ whiteSpace: 'pre-wrap' }}>{selected.emailLastError}</div>}{selected.emailStatus === 'failed' && selected.permissions.write && <Button variant="secondary" icon={Mail} loading={retrying} disabled={!selected.permissions.write} onClick={retryEmail}>Gửi lại email</Button>}</div></section>
          </div>
        </>}
      </Drawer>
      <ConfirmDialog open={deleteOpen} title="Xóa dữ liệu khách hàng?" description="Toàn bộ thông tin khách hàng, ghi chú và lịch sử đồng ý gắn với lead này sẽ bị xóa vĩnh viễn. Phiên bản nội dung đồng ý generic vẫn được giữ để chứng minh chính sách đã công bố; thao tác xóa được ghi audit không chứa dữ liệu cá nhân." confirmLabel="Xóa dữ liệu khách hàng" danger loading={deleting} onConfirm={deleteLead} onClose={() => !deleting && setDeleteOpen(false)} />
    </>
  );
}

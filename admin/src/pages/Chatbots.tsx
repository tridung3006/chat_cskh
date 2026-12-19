import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, ArrowDown, ArrowUp, ArrowUpDown, Bot, Check, Copy, CopyPlus, Edit3, ExternalLink, MoreHorizontal, Play, Plus, Power, RefreshCw, RotateCcw, Search, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useAsyncData, useDocumentTitle } from '../hooks';
import type { BotSummary } from '../types';
import { copyText, formatDate, formatNumber, formatRelative, hostname, statusLabel } from '../utils';
import { ActionMenu, Badge, Button, ConfirmDialog, EmptyState, ErrorBlock, IconButton, Modal, PageHeader, SkeletonRows, StatusBadge, useToast, type MenuItemDef } from '../ui';
import { BotWizard } from './BotWizard';

type SortKey = 'name' | 'updatedAt' | 'conversationCount' | 'status' | 'model';
export function Chatbots() {
  useDocumentTitle('Chatbots');
  const navigate = useNavigate();
  const toast = useToast();
  const state = useAsyncData(() => api<{ bots: BotSummary[] }>('/api/bots'), []);
  const bots = state.data?.bots || [];
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'updatedAt', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<BotSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BotSummary | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [working, setWorking] = useState(false);
  const [duplicateTarget, setDuplicateTarget] = useState<BotSummary | null>(null);
  const pageSize = 10;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = bots.filter(bot => {
      if (status !== 'all' && bot.status !== status) return false;
      if (!q) return true;
      return [bot.name, bot.websiteUrl, bot.model, bot.providerName].some(value => value.toLowerCase().includes(q));
    });
    list.sort((a, b) => {
      let left: string | number; let right: string | number;
      if (sort.key === 'conversationCount') { left = a.conversationCount; right = b.conversationCount; }
      else if (sort.key === 'name' || sort.key === 'status' || sort.key === 'model') { left = (a[sort.key] || '').toLowerCase(); right = (b[sort.key] || '').toLowerCase(); }
      else { left = a.updatedAt; right = b.updatedAt; }
      return left < right ? (sort.dir === 'asc' ? -1 : 1) : left > right ? (sort.dir === 'asc' ? 1 : -1) : 0;
    });
    return list;
  }, [bots, search, status, sort]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);
  useEffect(() => { setPage(1); }, [search, status, sort]);
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);
  const setSorting = (key: SortKey) => setSort(prev => ({ key, dir: prev.key === key && prev.dir === 'desc' ? 'asc' : prev.key === key ? 'desc' : key === 'name' || key === 'model' || key === 'status' ? 'asc' : 'desc' }));
  const SortHead = ({ label, sortKey }: { label: string; sortKey: SortKey }) => (
    <th className="sortable" onClick={() => setSorting(sortKey)} aria-sort={sort.key === sortKey ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      {label}<span className="sort-mark">{sort.key === sortKey ? (sort.dir === 'asc' ? <ArrowUp size={11} style={{ verticalAlign: -1 }} /> : <ArrowDown size={11} style={{ verticalAlign: -1 }} />) : <ArrowUpDown size={11} style={{ verticalAlign: -1 }} />}</span>
    </th>
  );

  const copyEmbed = async (bot: BotSummary) => {
    try { const data = await api<{ installation: { embedCode: string } }>(`/api/bots/${bot.id}/installation`); await copyText(data.installation.embedCode); toast.success(`Đã sao chép mã nhúng của ${bot.name}.`); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể sao chép mã nhúng.'); }
  };
  const setStatusFor = async (bot: BotSummary, next: string) => {
    try { await api(`/api/bots/${bot.id}/status`, { method: 'POST', body: JSON.stringify({ status: next }) }); toast.success(next === 'active' ? `Đã bật ${bot.name}.` : `Đã tạm dừng ${bot.name}.`); await state.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể cập nhật trạng thái.'); }
  };
  const restore = async (bot: BotSummary) => {
    try { await api(`/api/bots/${bot.id}/restore`, { method: 'POST' }); toast.success(`Đã khôi phục ${bot.name}.`); await state.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể khôi phục chatbot.'); }
  };
  const confirmArchive = async () => {
    if (!archiveTarget) return;
    setWorking(true);
    try { await api(`/api/bots/${archiveTarget.id}/archive`, { method: 'POST' }); toast.success(`Đã lưu trữ ${archiveTarget.name}.`); setArchiveTarget(null); await state.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể lưu trữ chatbot.'); }
    finally { setWorking(false); }
  };
  const confirmDelete = async () => {
    if (!deleteTarget || deleteConfirm.trim() !== deleteTarget.name) return;
    setWorking(true);
    try { await api(`/api/bots/${deleteTarget.id}`, { method: 'DELETE' }); toast.success(`Đã xóa vĩnh viễn ${deleteTarget.name}.`); setDeleteTarget(null); setDeleteConfirm(''); await state.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xóa chatbot.'); }
    finally { setWorking(false); }
  };
  const confirmDuplicate = async () => {
    if (!duplicateTarget) return;
    setWorking(true);
    try {
      const data = await api<{ bot: { id: string; name: string } }>(`/api/bots/${duplicateTarget.id}/duplicate`, { method: 'POST' });
      toast.success(`Đã tạo bản sao ${data.bot.name}.`); setDuplicateTarget(null); await state.reload(true); navigate(`/bots/${data.bot.id}`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể nhân bản chatbot.'); }
    finally { setWorking(false); }
  };

  const menuItems = (bot: BotSummary): MenuItemDef[] => {
    const write = bot.status !== 'archived';
    if (bot.status === 'archived') return [
      { label: 'Xem cấu hình', icon: Edit3, onClick: () => navigate(`/bots/${bot.id}`) },
      { divider: true },
      { label: 'Khôi phục', icon: RotateCcw, onClick: () => restore(bot) },
      { label: 'Xóa vĩnh viễn', icon: Trash2, danger: true, onClick: () => { setDeleteConfirm(''); setDeleteTarget(bot); } }
    ];
    return [
      { label: 'Chỉnh sửa cấu hình', icon: Edit3, onClick: () => navigate(`/bots/${bot.id}/ai`) },
      { label: 'Mở Playground', icon: Play, onClick: () => navigate(`/bots/${bot.id}/playground`) },
      { label: 'Sao chép mã nhúng', icon: Copy, onClick: () => copyEmbed(bot) },
      { label: 'Nhân bản chatbot', icon: CopyPlus, onClick: () => setDuplicateTarget(bot) },
      { divider: true },
      bot.status === 'active'
        ? { label: 'Tạm dừng chatbot', icon: Power, onClick: () => setStatusFor(bot, 'disabled') }
        : { label: bot.publishedVersion ? 'Bật chatbot' : 'Bật (cần publish trước)', icon: Power, disabled: !bot.publishedVersion, onClick: () => setStatusFor(bot, 'active') },
      { label: 'Lưu trữ', icon: Archive, danger: true, onClick: () => setArchiveTarget(bot) }
    ];
  };

  const totalConversations = bots.reduce((sum, bot) => sum + bot.conversationCount, 0);
  return (
    <>
      <PageHeader title="Chatbots" description="Tạo và quản lý trợ lý AI độc lập cho từng website hoặc chiến dịch." actions={<><Button variant="secondary" icon={RefreshCw} onClick={() => state.reload()} loading={state.loading}>Làm mới</Button><Button variant="primary" icon={Plus} onClick={() => setWizardOpen(true)}>Tạo chatbot</Button></>} />
      <div className="metrics-strip cols-4">
        <div className="metric"><div className="metric-label">Tổng chatbot</div><div className="metric-value">{bots.length}</div><div className="metric-sub">{bots.filter(b => b.status === 'draft').length} bản nháp</div></div>
        <div className="metric"><div className="metric-label">Đang hoạt động</div><div className="metric-value">{bots.filter(b => b.status === 'active').length}</div><div className="metric-sub">{bots.filter(b => b.status === 'disabled').length} tạm dừng</div></div>
        <div className="metric"><div className="metric-label">Hội thoại tích lũy</div><div className="metric-value">{formatNumber(totalConversations)}</div><div className="metric-sub">Không gồm Playground</div></div>
        <div className="metric"><div className="metric-label">Cần chú ý</div><div className="metric-value">{bots.filter(b => b.knowledge.failedCount > 0 || (b.status === 'draft' && b.knowledge.enabledCount > 0)).length}</div><div className="metric-sub">Lỗi kiến thức hoặc bản nháp có nguồn</div></div>
      </div>
      {state.error && <div style={{ marginBottom: 14 }}><ErrorBlock message={state.error.message} onRetry={() => state.reload()} /></div>}
      <section className="panel">
        <div className="table-toolbar">
          <div className="table-search"><Search size={14} aria-hidden /><input className="input" placeholder="Tìm theo tên, website, model…" aria-label="Tìm chatbot" value={search} onChange={event => setSearch(event.target.value)} /></div>
          <div className="row wrap">
            <select className="select sm" style={{ width: 156 }} aria-label="Lọc theo trạng thái" value={status} onChange={event => setStatus(event.target.value)}>
              <option value="all">Tất cả trạng thái</option><option value="active">Đang hoạt động</option><option value="disabled">Tạm dừng</option><option value="draft">Bản nháp</option><option value="archived">Đã lưu trữ</option>
            </select>
            <span className="small muted">{filtered.length} kết quả</span>
          </div>
        </div>
        {state.loading && !state.data ? <div className="panel-pad"><SkeletonRows rows={5} height={42} /></div> : pageItems.length === 0 ? (
          bots.length === 0
            ? <EmptyState icon={Bot} title="Chưa có chatbot nào" description="Bắt đầu với một chatbot cho website đầu tiên. Bạn có thể bổ sung AI, kiến thức và giao diện sau khi tạo." action={<Button variant="primary" icon={Plus} onClick={() => setWizardOpen(true)}>Tạo chatbot đầu tiên</Button>} />
            : <EmptyState icon={Search} title="Không tìm thấy chatbot phù hợp" description="Thử từ khóa khác hoặc xóa bộ lọc trạng thái." action={<Button variant="secondary" onClick={() => { setSearch(''); setStatus('all'); }}>Xóa bộ lọc</Button>} />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><SortHead label="Chatbot" sortKey="name" /><SortHead label="AI model" sortKey="model" /><SortHead label="Trạng thái" sortKey="status" /><th>Kiến thức</th><SortHead label="Hội thoại" sortKey="conversationCount" /><SortHead label="Cập nhật" sortKey="updatedAt" /><th className="actions-cell">Thao tác</th></tr></thead>
                <tbody>
                  {pageItems.map(bot => (
                    <tr key={bot.id} className="clickable" onClick={() => navigate(`/bots/${bot.id}`)}>
                      <td><div className="row" style={{ gap: 10 }}><span className="bot-avatar">{bot.appearance.avatarUrl ? <img src={bot.appearance.avatarUrl} alt="" /> : bot.name.slice(0, 1).toUpperCase()}</span><div style={{ minWidth: 0 }}><div className="cell-main truncate" style={{ maxWidth: 230 }}>{bot.name}</div><div className="cell-sub truncate" style={{ maxWidth: 230 }}>{hostname(bot.websiteUrl)}</div></div></div></td>
                      <td><div className="cell-main" style={{ fontWeight: 450 }}>{bot.model || 'Chưa cấu hình'}</div><div className="cell-sub">{bot.providerName || 'Chưa có nhà cung cấp'}</div></td>
                      <td><StatusBadge status={bot.status} />{bot.status === 'active' && bot.publishedVersion > 0 && <div className="cell-sub">v{bot.publishedVersion}</div>}</td>
                      <td><Badge tone={bot.knowledge.status === 'ready' ? 'success' : bot.knowledge.status === 'failed' ? 'danger' : bot.knowledge.status === 'not_started' ? 'neutral' : 'warning'} dot>{statusLabel(bot.knowledge.status)}</Badge><div className="cell-sub">{bot.knowledge.chunkCount ? `${formatNumber(bot.knowledge.chunkCount)} đoạn` : 'Chưa có chỉ mục'}</div></td>
                      <td style={{ fontVariantNumeric: 'tabular-nums' }}>{formatNumber(bot.conversationCount)}</td>
                      <td><span className="small" title={formatDate(bot.updatedAt)}>{formatRelative(bot.updatedAt)}</span><div className="cell-sub">{formatDate(bot.updatedAt, false)}</div></td>
                      <td className="actions-cell" onClick={event => event.stopPropagation()}><ActionMenu items={menuItems(bot)} label={`Thao tác cho ${bot.name}`} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-footer"><span>Hiển thị {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)} / {filtered.length} chatbot</span><div className="pagination"><button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)} aria-label="Trang trước">‹</button>{Array.from({ length: totalPages }, (_, i) => i + 1).slice(Math.max(0, page - 3), Math.max(5, page + 2)).map(n => <button type="button" key={n} className={n === page ? 'current' : ''} onClick={() => setPage(n)} aria-current={n === page ? 'page' : undefined}>{n}</button>)}<button type="button" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} aria-label="Trang sau">›</button></div></div>
          </>
        )}
      </section>
      <Modal open={!!archiveTarget} onClose={() => !working && setArchiveTarget(null)} title="Lưu trữ chatbot?" description={archiveTarget ? `${archiveTarget.name} sẽ ngừng phục vụ trên website ngay lập tức.` : ''} footer={<><Button variant="secondary" disabled={working} onClick={() => setArchiveTarget(null)}>Hủy</Button><Button variant="danger-solid" loading={working} onClick={confirmArchive}>Lưu trữ</Button></>}>
        <div className="notice warning"><Archive size={15} aria-hidden /><span>Dữ liệu cấu hình, kiến thức và hội thoại vẫn được giữ lại. Bạn có thể khôi phục chatbot bất cứ lúc nào; mã nhúng không thay đổi.</span></div>
      </Modal>
      <Modal open={!!duplicateTarget} onClose={() => !working && setDuplicateTarget(null)} title="Nhân bản chatbot?" description={duplicateTarget ? `Tạo bản sao độc lập từ ${duplicateTarget.name}.` : ''} footer={<><Button variant="secondary" disabled={working} onClick={() => setDuplicateTarget(null)}>Hủy</Button><Button variant="primary" loading={working} onClick={confirmDuplicate}>Nhân bản</Button></>}>
        <div className="stack sm small muted"><p style={{ margin: 0 }}>Bản sao nhận cấu hình, hướng dẫn, giao diện, danh sách domain và toàn bộ kiến thức hiện tại. Hội thoại, thống kê và lịch sử cấu hình không được sao chép.</p><p style={{ margin: 0 }}>Bản sao bắt đầu ở trạng thái <strong>bản nháp</strong> với Widget ID mới và cần publish để hoạt động.</p></div>
      </Modal>
      <Modal open={!!deleteTarget} onClose={() => !working && setDeleteTarget(null)} title="Xóa vĩnh viễn chatbot?" description={deleteTarget ? `Hành động này không thể hoàn tác đối với ${deleteTarget.name}.` : ''} footer={<><Button variant="secondary" disabled={working} onClick={() => setDeleteTarget(null)}>Hủy</Button><Button variant="danger-solid" loading={working} disabled={deleteConfirm.trim() !== deleteTarget?.name} onClick={confirmDelete}>Xóa vĩnh viễn</Button></>}>
        <div className="stack">
          <div className="notice danger"><Trash2 size={15} aria-hidden /><span>Toàn bộ cấu hình, nguồn kiến thức, chỉ mục, hội thoại và mã nhúng của chatbot sẽ bị xóa. Website đang dùng mã nhúng cũ sẽ không còn chatbot.</span></div>
          <div><label className="label" htmlFor="delete-confirm">Nhập chính xác tên chatbot để xác nhận</label><input id="delete-confirm" className="input" value={deleteConfirm} onChange={event => setDeleteConfirm(event.target.value)} placeholder={deleteTarget?.name || ''} autoComplete="off" /></div>
        </div>
      </Modal>
      <BotWizard open={wizardOpen} onClose={() => setWizardOpen(false)} onCreated={async (botId, published) => { setWizardOpen(false); await state.reload(true); toast.success(published ? 'Đã tạo và publish chatbot.' : 'Đã tạo chatbot ở trạng thái bản nháp.'); navigate(`/bots/${botId}${published ? '/installation' : ''}`); }} />
    </>
  );
}

import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, CheckCircle2, Circle, Clock3, Copy, ExternalLink, KeyRound, Pause, Play, RefreshCw } from 'lucide-react';
import { api } from '../../api';
import { useAsyncData, useDocumentTitle } from '../../hooks';
import type { AnalyticsData, BotDetail, ConversationSummary } from '../../types';
import { copyText, dateQuery, formatCurrency, formatDate, formatNumber, formatRelative, formatTokens, rangeDates, statusLabel } from '../../utils';
import { Badge, Button, CopyButton, EmptyState, ErrorBlock, StatusBadge, useToast } from '../../ui';
import { useBot } from '../../components/BotLayout';

export function BotOverview() {
  const { bot, setBot, reload } = useBot();
  useDocumentTitle(`${bot.name} · Tổng quan`);
  const navigate = useNavigate();
  const toast = useToast();
  const [range] = useState(() => rangeDates(30));
  const analyticsState = useAsyncData(() => api<AnalyticsData>(`/api/analytics?botId=${bot.id}&${dateQuery(range.from, range.to).toString()}`), [bot.id]);
  const conversationsState = useAsyncData(() => api<{ conversations: ConversationSummary[] }>(`/api/conversations?botId=${bot.id}&pageSize=5`), [bot.id]);
  const [working, setWorking] = useState(false);
  const analytics = analyticsState.data;
  const m = analytics?.metrics;
  const checklist = useMemo(() => [
    { label: 'AI provider và model', done: Boolean(bot.draftConfig.ai.providerId && bot.draftConfig.ai.model), detail: bot.draftConfig.ai.providerId ? `${bot.draftConfig.ai.model || 'Chưa chọn model'} · ${bot.providerName || 'Nhà cung cấp'}` : 'Chưa cấu hình nhà cung cấp AI', to: `/bots/${bot.id}/ai` },
    { label: 'Kiến thức đã lập chỉ mục', done: bot.knowledge.chunkCount > 0, detail: bot.knowledge.chunkCount ? `${formatNumber(bot.knowledge.chunkCount)} đoạn từ ${bot.knowledge.enabledCount} nguồn đang bật` : 'Thêm nguồn và chạy lập chỉ mục', to: `/bots/${bot.id}/knowledge` },
    { label: 'Cấu hình đã publish', done: bot.publishedVersion > 0, detail: bot.publishedVersion ? `Phiên bản v${bot.publishedVersion} · ${formatDate(bot.publishedAt)}` : 'Publish để áp dụng cấu hình cho widget', to: `/bots/${bot.id}/ai` },
    { label: 'Domain và mã nhúng', done: bot.domains.length > 0 && Boolean(bot.domains.some(domain => domain.lastConnectedAt)), detail: bot.domains.some(domain => domain.lastConnectedAt) ? `Widget đã kết nối từ ${bot.domains.find(domain => domain.lastConnectedAt)?.origin}` : `${bot.domains.length} domain được phép · chưa ghi nhận kết nối`, to: `/bots/${bot.id}/installation` }
  ], [bot]);
  const allDone = checklist.every(item => item.done);

  const publishNow = async () => {
    setWorking(true);
    try { const data = await api<{ bot: BotDetail }>(`/api/bots/${bot.id}/publish`, { method: 'POST', body: JSON.stringify({ note: 'Publish từ trang tổng quan' }) }); setBot(data.bot); toast.success('Đã publish cấu hình. Widget sẽ dùng bản mới ngay lập tức.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể publish.'); }
    finally { setWorking(false); }
  };
  const toggleStatus = async () => {
    if (bot.status === 'archived') { toast.info('Hãy khôi phục chatbot trong Thiết lập trước.'); return; }
    setWorking(true);
    try { const next = bot.status === 'active' ? 'disabled' : 'active'; await api(`/api/bots/${bot.id}/status`, { method: 'POST', body: JSON.stringify({ status: next }) }); await reload(true); toast.success(next === 'active' ? 'Đã bật chatbot.' : 'Đã tạm dừng chatbot.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể cập nhật trạng thái.'); }
    finally { setWorking(false); }
  };
  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title" style={{ fontSize: 20 }}>Tổng quan chatbot</h2><p className="page-desc">Trạng thái kết nối, mức độ hoàn thiện và hoạt động 30 ngày gần nhất của {bot.name}.</p></div>
        <div className="page-actions">
          {bot.canEdit && bot.status !== 'archived' && bot.publishedVersion === 0 && <Button variant="primary" icon={Check} onClick={publishNow} loading={working}>Publish cấu hình</Button>}
          {bot.canEdit && bot.publishedVersion > 0 && bot.status !== 'archived' && <Button variant="secondary" icon={bot.status === 'active' ? Pause : Play} onClick={toggleStatus} loading={working}>{bot.status === 'active' ? 'Tạm dừng' : 'Bật chatbot'}</Button>}
          <Button variant="secondary" icon={RefreshCw} onClick={() => { reload(true); analyticsState.reload(true); conversationsState.reload(true); }} loading={analyticsState.loading || conversationsState.loading}>Làm mới</Button>
        </div>
      </div>
      {bot.status === 'archived' && <div className="notice warning" style={{ marginBottom: 14 }}><Clock3 size={15} aria-hidden /><span>Chatbot đang được lưu trữ và không phục vụ trên website. Bạn có thể khôi phục trong tab <Link className="text-link" to={`/bots/${bot.id}/settings`}>Thiết lập</Link>.</span></div>}
      {bot.status === 'draft' && <div className="notice info" style={{ marginBottom: 14 }}><Circle size={15} aria-hidden /><span>Chatbot đang ở bản nháp. Cấu hình sẽ chưa có hiệu lực với khách cho đến khi bạn publish.</span></div>}
      {bot.status === 'disabled' && <div className="notice warning" style={{ marginBottom: 14 }}><Pause size={15} aria-hidden /><span>Chatbot đang tạm dừng. Khách truy cập website sẽ không thấy widget cho đến khi bạn bật lại.</span></div>}
      <div className="metrics-strip cols-4">
        <div className="metric"><div className="metric-label">Hội thoại · 30 ngày</div><div className="metric-value">{m ? formatNumber(m.totalConversations) : '—'}</div><div className="metric-sub">{m ? `${formatNumber(m.uniqueVisitors)} khách ẩn danh` : 'Đang tải…'}</div></div>
        <div className="metric"><div className="metric-label">Tin nhắn · 30 ngày</div><div className="metric-value">{m ? formatNumber(m.totalMessages) : '—'}</div><div className="metric-sub">{m ? `${formatNumber(m.unanswered)} câu cần bổ sung kiến thức` : 'Đang tải…'}</div></div>
        <div className="metric"><div className="metric-label">Phản hồi tích cực</div><div className="metric-value">{m?.positiveRate === null || m?.positiveRate === undefined ? '—' : `${m.positiveRate}%`}</div><div className="metric-sub">{m ? `${m.positiveFeedback} thích · ${m.negativeFeedback} không thích` : 'Chưa có đánh giá'}</div></div>
        <div className="metric"><div className="metric-label">Chi phí AI ước tính</div><div className="metric-value">{m ? formatCurrency(m.estimatedCostUsd) : '—'}</div><div className="metric-sub">{m ? `${formatNumber(m.providerCalls)} lượt gọi · ${m.apiErrors} lỗi` : 'Đang tải…'}</div></div>
      </div>
      {(analyticsState.error || conversationsState.error) && <div style={{ marginBottom: 14 }}><ErrorBlock message={(analyticsState.error || conversationsState.error)?.message || 'Không tải được dữ liệu.'} onRetry={() => { analyticsState.reload(); conversationsState.reload(); }} /></div>}
      <div className="two-col" style={{ marginBottom: 18 }}>
        <section className="panel">
          <div className="panel-head"><div><h2 className="section-title">Thiết lập để chatbot sẵn sàng</h2><p className="section-desc">Bốn bước chính để chatbot có thể phục vụ khách trên website.</p></div><Badge tone={allDone ? 'success' : 'warning'}>{checklist.filter(i => i.done).length}/4 hoàn tất</Badge></div>
          <div>
            {checklist.map((item, index) => (
              <Link key={item.label} to={item.to} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '12px 18px', borderBottom: index < checklist.length - 1 ? '1px solid #eef0f2' : 0, color: 'inherit', textDecoration: 'none' }}>
                {item.done ? <CheckCircle2 size={18} style={{ color: 'var(--success)' }} aria-hidden /> : <Circle size={18} style={{ color: '#9ca3ad' }} aria-hidden />}
                <span className="grow" style={{ minWidth: 0 }}><span className="strong" style={{ fontSize: 13, color: item.done ? '#404852' : 'var(--text)' }}>{item.label}</span><span className="small muted" style={{ display: 'block', marginTop: 2 }}>{item.detail}</span></span>
                <span className="small accent-text nowrap">Mở</span>
              </Link>
            ))}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head"><div><h2 className="section-title">Mã nhúng của chatbot</h2><p className="section-desc">Một đoạn mã duy nhất; cấu hình mới áp dụng sau publish mà không cần sửa mã.</p></div></div>
          <div className="panel-pad stack sm">
            <pre className="embed-code" style={{ fontSize: 11 }}>{bot.embedCode || `<script src="…/widget.js" data-bot-id="${bot.widgetId}" defer></script>`}</pre>
            <div className="row between wrap"><CopyButton text={bot.embedCode || ''} label="Sao chép mã nhúng" /><Link to={`/bots/${bot.id}/installation`} className="row small accent-text" style={{ gap: 3 }}>Hướng dẫn cài đặt <ExternalLink size={12} /></Link></div>
            <div className="hint" style={{ marginTop: 2 }}>Domain hiện tại: {bot.domains.length ? bot.domains.map(domain => domain.origin).join(', ') : 'Chưa có domain'}</div>
          </div>
        </section>
      </div>
      <div className="two-col">
        <section className="panel">
          <div className="panel-head"><div><h2 className="section-title">Hội thoại gần đây</h2><p className="section-desc">Năm hội thoại cập nhật gần nhất của chatbot, không gồm Playground.</p></div><Link to={`/bots/${bot.id}/conversations`} className="small accent-text">Mở hộp thư</Link></div>
          {conversationsState.loading && !conversationsState.data ? <div className="page-loading" style={{ minHeight: 130 }}><span className="spinner" />Đang tải…</div> : conversationsState.data?.conversations.length ? (
            <div>{conversationsState.data.conversations.map(row => <button key={row.id} type="button" onClick={() => navigate(`/bots/${bot.id}/conversations?conversation=${row.id}`)} style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, width: '100%', padding: '11px 18px', border: 0, borderBottom: '1px solid #eef0f2', background: 'transparent', textAlign: 'left' }}><span style={{ minWidth: 0 }}><span className="strong small">{row.preview || '(Chưa có nội dung)'}</span><span className="tiny muted" style={{ display: 'block', marginTop: 4 }}>{formatRelative(row.lastMessageAt)} · {row.messageCount} tin nhắn · {row.pageUrl || row.websiteUrl || '—'}</span></span><StatusBadge status={row.status} /></button>)}</div>
          ) : <EmptyState icon={Clock3} title="Chưa có hội thoại" description="Khi khách bắt đầu trò chuyện trên website, cuộc hội thoại sẽ xuất hiện tại đây." />}
        </section>
        <section className="panel">
          <div className="panel-head"><div><h2 className="section-title">Thông tin cấu hình</h2><p className="section-desc">Các giá trị đang được lưu cho chatbot này.</p></div><Link to={`/bots/${bot.id}/settings`} className="small accent-text">Thiết lập</Link></div>
          <div className="panel-pad" style={{ paddingTop: 10 }}>
            <dl className="kv"><dt>Nhà cung cấp / model</dt><dd>{bot.providerName || 'Chưa có'} · {bot.draftConfig.ai.model || '—'}</dd></dl>
            <dl className="kv"><dt>Cache AI</dt><dd><Link to={`/bots/${bot.id}/cache`} className="text-link">Xem trạng thái &amp; từng mục cache →</Link></dd></dl>
            <dl className="kv"><dt>Lead Capture Form</dt><dd><Link to={`/bots/${bot.id}/lead-capture`} className="text-link">Thiết lập form, đồng ý dữ liệu &amp; email →</Link></dd></dl>
            <dl className="kv"><dt>Customer Leads</dt><dd><Link to={`/bots/${bot.id}/leads`} className="text-link">Xem thông tin khách hàng đã gửi →</Link></dd></dl>
            <dl className="kv"><dt>Knowledge Base</dt><dd>{formatNumber(bot.knowledge.chunkCount)} đoạn · {bot.knowledge.enabledCount}/{bot.knowledge.sourceCount} nguồn bật</dd></dl>
            <dl className="kv"><dt>Giới hạn tháng</dt><dd>{bot.monthlyRequestLimit > 0 ? `${formatNumber(bot.monthlyRequestLimit)} lượt` : 'Không giới hạn'} · {bot.monthlyBudgetUsd > 0 ? `$${bot.monthlyBudgetUsd}` : 'Không giới hạn ngân sách'}</dd></dl>
            <dl className="kv"><dt>Lưu lịch sử hội thoại</dt><dd>{formatNumber(bot.retentionDays)} ngày</dd></dl>
            <dl className="kv"><dt>Widget ID</dt><dd><code>{bot.widgetId}</code></dd></dl>
            <dl className="kv"><dt>Cập nhật gần nhất</dt><dd title={formatDate(bot.updatedAt)}>{formatRelative(bot.updatedAt)}</dd></dl>
          </div>
        </section>
      </div>
    </>
  );
}

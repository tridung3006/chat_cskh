import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowUpRight, Bot, ChevronRight, MessageCircleQuestion, RefreshCw, SearchX } from 'lucide-react';
import { api } from '../api';
import { useAsyncData, useDocumentTitle } from '../hooks';
import type { AnalyticsData, BotSummary } from '../types';
import { dateQuery, formatCurrency, formatDate, formatNumber, formatRelative, formatTokens, hostname, rangeDates, statusLabel } from '../utils';
import { Button, EmptyState, ErrorBlock, IconButton, PageHeader, SkeletonRows, StatusBadge } from '../ui';
import { TrendChart } from '../components/TrendChart';

export function Overview() {
  useDocumentTitle('Tổng quan');
  const navigate = useNavigate();
  const [range, setRange] = useState(() => rangeDates(30));
  const [botId, setBotId] = useState('');
  const botsState = useAsyncData(() => api<{ bots: BotSummary[] }>('/api/bots'), []);
  const analyticsState = useAsyncData(() => {
    const q = dateQuery(range.from, range.to); if (botId) q.set('botId', botId);
    return api<AnalyticsData>(`/api/analytics?${q.toString()}`);
  }, [range.from, range.to, botId]);
  const bots = botsState.data?.bots || [];
  const analytics = analyticsState.data;
  const metrics = analytics?.metrics;
  const activeBots = bots.filter(bot => bot.status === 'active');
  const selectedBot = bots.find(bot => bot.id === botId);
  const totalProviderErrors = analytics?.recentErrors.length || 0;
  const tableBots = useMemo(() => analytics?.perBot || [], [analytics]);
  const refresh = () => { botsState.reload(true); analyticsState.reload(true); };

  return (
    <>
      <PageHeader title="Tổng quan" description="Hiệu quả vận hành chatbot trên toàn hệ thống, dựa trên dữ liệu hội thoại thực tế." actions={<Button variant="secondary" icon={RefreshCw} onClick={refresh} loading={analyticsState.loading || botsState.loading}>Làm mới</Button>} />
      <div className="panel panel-pad-sm row wrap between" style={{ marginBottom: 16 }}>
        <div className="row wrap">
          <span className="small muted">Khoảng thời gian</span>
          <input className="input sm" style={{ width: 138 }} type="date" aria-label="Từ ngày" value={range.from} max={range.to} onChange={event => setRange(prev => ({ ...prev, from: event.target.value }))} />
          <span className="muted small">đến</span>
          <input className="input sm" style={{ width: 138 }} type="date" aria-label="Đến ngày" value={range.to} min={range.from} onChange={event => setRange(prev => ({ ...prev, to: event.target.value }))} />
          <select className="select sm" style={{ width: 200 }} aria-label="Lọc theo chatbot" value={botId} onChange={event => setBotId(event.target.value)}>
            <option value="">Tất cả chatbot</option>
            {bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
          </select>
        </div>
        <div className="row">
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => { setRange(rangeDates(30)); setBotId(''); }}>Đặt lại 30 ngày</button>
          {selectedBot && <Link to={`/bots/${selectedBot.id}`} className="row small accent-text" style={{ gap: 3 }}>Mở chatbot <ChevronRight size={13} /></Link>}
        </div>
      </div>

      {(botsState.error || analyticsState.error) && <div style={{ marginBottom: 14 }}><ErrorBlock message={(analyticsState.error || botsState.error)?.message || 'Không tải được dữ liệu tổng quan.'} onRetry={refresh} /></div>}

      <div className="metrics-strip" aria-label="Chỉ số chính">
        <div className="metric"><div className="metric-label">Tổng số chatbot</div><div className="metric-value">{botsState.loading && !botsState.data ? '—' : formatNumber(bots.length)}</div><div className="metric-sub">{bots.filter(b => b.status === 'draft').length} bản nháp · {bots.filter(b => b.status === 'archived').length} lưu trữ</div></div>
        <div className="metric"><div className="metric-label">Đang hoạt động</div><div className="metric-value">{botsState.loading && !botsState.data ? '—' : formatNumber(activeBots.length)}</div><div className="metric-sub">{bots.filter(b => b.status === 'disabled').length} tạm dừng</div></div>
        <div className="metric"><div className="metric-label">Tổng hội thoại</div><div className="metric-value">{metrics ? formatNumber(metrics.totalConversations) : '—'}</div><div className="metric-sub">{metrics ? `${formatNumber(metrics.uniqueVisitors)} khách ẩn danh` : 'Đang tải…'}</div></div>
        <div className="metric"><div className="metric-label">Tổng tin nhắn</div><div className="metric-value">{metrics ? formatNumber(metrics.totalMessages) : '—'}</div><div className="metric-sub">{metrics ? `${formatNumber(metrics.unanswered)} câu chưa có thông tin` : 'Đang tải…'}</div></div>
        <div className="metric"><div className="metric-label">Phản hồi tích cực</div><div className="metric-value">{metrics?.positiveRate === null || metrics?.positiveRate === undefined ? '—' : `${metrics.positiveRate}%`}</div><div className="metric-sub">{metrics ? `${formatNumber(metrics.positiveFeedback)} thích · ${formatNumber(metrics.negativeFeedback)} không thích` : 'Chưa có đánh giá'}</div></div>
        <div className="metric"><div className="metric-label">Chi phí AI ước tính</div><div className="metric-value">{metrics ? formatCurrency(metrics.estimatedCostUsd) : '—'}</div><div className="metric-sub">{metrics ? `${formatNumber(metrics.providerCalls)} lượt gọi · ${formatNumber(metrics.apiErrors)} lỗi` : 'Đang tải…'}</div></div>
      </div>

      <div className="two-col" style={{ marginBottom: 18 }}>
        <section className="panel">
          <div className="panel-head">
            <div><h2 className="section-title">Hội thoại theo thời gian</h2><p className="section-desc">Số hội thoại phát sinh mỗi ngày {selectedBot ? `của ${selectedBot.name}` : 'trên toàn hệ thống'}.</p></div>
            <span className="small muted">{metrics ? `${formatNumber(metrics.totalConversations)} trong kỳ` : ''}</span>
          </div>
          <div className="panel-pad">
            {analyticsState.loading && !analytics ? <div className="stack sm"><div className="skeleton" style={{ height: 20, width: '35%' }} /><div className="skeleton" style={{ height: 200 }} /></div> : <TrendChart data={analytics?.timeseries || []} metric="conversations" />}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head">
            <div><h2 className="section-title">Chatbot đang quản lý</h2><p className="section-desc">Trạng thái và khối lượng hội thoại tích lũy.</p></div>
            <Link to="/chatbots" className="row small accent-text" style={{ gap: 2 }}>Tất cả <ChevronRight size={13} /></Link>
          </div>
          <div>
            {botsState.loading && !botsState.data ? <div className="panel-pad"><SkeletonRows rows={4} /></div> : bots.length === 0 ? (
              <EmptyState icon={Bot} title="Chưa có chatbot" description="Tạo chatbot đầu tiên để bắt đầu thu thập hội thoại và báo cáo." action={<Link to="/chatbots" className="btn btn-primary btn-sm">Tạo chatbot</Link>} />
            ) : bots.slice(0, 5).map(bot => (
              <button key={bot.id} type="button" onClick={() => navigate(`/bots/${bot.id}`)} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '10px 16px', border: 0, borderBottom: '1px solid #eef0f2', background: 'transparent', textAlign: 'left' }}>
                <span className="bot-avatar">{bot.appearance.avatarUrl ? <img src={bot.appearance.avatarUrl} alt="" /> : bot.name.slice(0, 1).toUpperCase()}</span>
                <span className="grow" style={{ minWidth: 0 }}><span className="row" style={{ gap: 6 }}><span className="truncate strong" style={{ fontSize: 13 }}>{bot.name}</span></span><span className="small muted truncate" style={{ display: 'block', marginTop: 2 }}>{hostname(bot.websiteUrl)} · {bot.model || 'Chưa có model'}</span></span>
                <span style={{ textAlign: 'right', flexShrink: 0 }}><span className="strong" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatNumber(bot.conversationCount)}</span><span className="tiny muted" style={{ display: 'block' }}>hội thoại</span></span>
                <StatusBadge status={bot.status} />
              </button>
            ))}
            {bots.length > 5 && <div className="panel-foot">Còn {bots.length - 5} chatbot khác · <Link to="/chatbots" className="text-link">Xem danh sách</Link></div>}
          </div>
        </section>
      </div>

      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-head"><div><h2 className="section-title">Hiệu quả theo chatbot</h2><p className="section-desc">Các chỉ số được tính riêng cho từng chatbot trong khoảng thời gian đã chọn.</p></div></div>
        {analyticsState.loading && !analytics ? <div className="panel-pad"><SkeletonRows rows={3} /></div> : tableBots.length === 0 ? <EmptyState icon={Bot} title="Chưa có dữ liệu chatbot" description="Chatbot bạn tạo sẽ xuất hiện tại đây cùng số liệu thực tế." /> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Chatbot</th><th>Trạng thái</th><th>Hội thoại</th><th>Tin nhắn</th><th>Phản hồi tích cực</th><th>Chưa giải đáp</th><th>Token vào / ra</th><th>Chi phí ước tính</th><th /></tr></thead>
              <tbody>
                {tableBots.map(row => (
                  <tr key={row.botId} className="clickable" onClick={() => navigate(`/bots/${row.botId}`)}>
                    <td><div className="cell-main">{row.botName}</div><div className="cell-sub">{formatNumber(row.uniqueVisitors)} khách ẩn danh</div></td>
                    <td><StatusBadge status={row.status} /></td>
                    <td style={{ fontVariantNumeric: 'tabular-nums' }}>{formatNumber(row.totalConversations)}</td>
                    <td style={{ fontVariantNumeric: 'tabular-nums' }}>{formatNumber(row.totalMessages)}</td>
                    <td>{row.positiveRate === null ? <span className="muted">Chưa có đánh giá</span> : <><span className="strong">{row.positiveRate}%</span><div className="cell-sub">{row.positiveFeedback} thích · {row.negativeFeedback} không thích</div></>}</td>
                    <td style={{ fontVariantNumeric: 'tabular-nums' }}>{formatNumber(row.unanswered)}</td>
                    <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{formatTokens(row.inputTokens)} / {formatTokens(row.outputTokens)}</td>
                    <td style={{ fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(row.estimatedCostUsd)}{row.unpricedCalls > 0 && <div className="cell-sub">{row.unpricedCalls} lượt chưa có giá</div>}</td>
                    <td className="actions-cell"><ArrowUpRight size={14} className="muted" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid-2" style={{ marginBottom: 18 }}>
        <section className="panel">
          <div className="panel-head"><div><h2 className="section-title">Câu hỏi phổ biến của khách</h2><p className="section-desc">Nhóm theo nội dung câu hỏi khách đã gửi; không gồm Playground.</p></div><MessageCircleQuestion size={17} className="muted" aria-hidden /></div>
          <div className="panel-pad">
            {analytics?.topQuestions.length ? <div className="question-list">{analytics.topQuestions.slice(0, 6).map((item, index) => <div className="question-item" key={`${item.question}-${index}`}><div style={{ minWidth: 0 }}><div className="question-text">{item.question}</div><div className="question-meta">Lần hỏi gần nhất {formatRelative(item.lastAskedAt)}</div></div><span className="question-count">{formatNumber(item.count)} lượt</span></div>)}</div> : <div className="empty" style={{ padding: '20px 10px' }}><div className="empty-title">Chưa có câu hỏi</div><p className="empty-desc" style={{ marginBottom: 0 }}>Câu hỏi của khách sẽ xuất hiện sau khi widget bắt đầu nhận hội thoại.</p></div>}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head"><div><h2 className="section-title">Chưa tìm thấy thông tin phù hợp</h2><p className="section-desc">Không có đoạn kiến thức nào vượt ngưỡng truy xuất hoặc model trả về câu dự phòng.</p></div><SearchX size={17} className="muted" aria-hidden /></div>
          <div className="panel-pad">
            {analytics?.unansweredQuestions.length ? <div className="question-list">{analytics.unansweredQuestions.slice(0, 6).map((item, index) => <Link key={`${item.userMessageId}-${index}`} to={`${selectedBot ? `/bots/${selectedBot.id}/conversations` : '/conversations'}?conversation=${item.conversationId || ''}`} className="question-item" style={{ textDecoration: 'none' }}><div style={{ minWidth: 0 }}><div className="question-text">{item.question}</div><div className="question-meta">{formatRelative(item.latestAt)} · Bổ sung vào Knowledge Base</div></div><span className="question-count">{formatNumber(item.count)} lượt</span></Link>)}</div> : <div className="empty" style={{ padding: '20px 10px' }}><div className="empty-title">Chưa có câu hỏi bị bỏ sót</div><p className="empty-desc" style={{ marginBottom: 0 }}>Khi không tìm thấy nguồn phù hợp, câu hỏi sẽ được ghi nhận tại đây để bạn bổ sung kiến thức.</p></div>}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head"><div><h2 className="section-title">Lỗi kết nối AI và xử lý gần đây</h2><p className="section-desc">Lỗi từ nhà cung cấp AI hoặc quá trình gọi model trong kỳ. Thông tin nhạy cảm đã được lọc.</p></div><span className="row small muted"><AlertCircle size={14} />{analytics ? `${analytics.metrics.apiErrors} lỗi trong kỳ` : ''}</span></div>
        <div className="panel-pad" style={{ paddingTop: 8, paddingBottom: 8 }}>
          {analyticsState.loading && !analytics ? <SkeletonRows rows={3} /> : analytics?.recentErrors.length ? analytics.recentErrors.slice(0, 6).map(error => (
            <div className="error-item row top between" key={error.id}>
              <div style={{ minWidth: 0 }}><div className="row wrap" style={{ gap: 6 }}><span className="error-code">{error.code}</span><span className="strong small">{error.botName}</span><span className="muted tiny">{error.provider || 'AI'} · {error.model || '—'}</span></div><div className="muted small" style={{ marginTop: 4 }}>{error.message}</div></div>
              <div className="row small" style={{ flexShrink: 0 }}><span className="muted tiny nowrap">{formatDate(error.createdAt)}</span>{error.conversationId && <Link to={`/bots/${error.botId}/conversations?conversation=${error.conversationId}`} className="text-link">Xem</Link>}</div>
            </div>
          )) : <EmptyState icon={AlertCircle} title="Không có lỗi nào được ghi nhận" description="Các lỗi kết nối AI trong kỳ sẽ xuất hiện tại đây. Hiện chưa có bản ghi lỗi." />}
        </div>
      </section>
    </>
  );
}

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, BarChart3, ChevronRight, MessageCircleQuestion, PhoneCall, RefreshCw, SearchX } from 'lucide-react';
import { api } from '../api';
import { useAsyncData, useDocumentTitle } from '../hooks';
import type { AnalyticsData, BotSummary } from '../types';
import { dateQuery, formatCurrency, formatDate, formatMs, formatNumber, formatRelative, formatTokens, rangeDates, statusLabel } from '../utils';
import { Badge, Button, Collapsible, EmptyState, ErrorBlock, PageHeader, Segmented, SkeletonRows, StatusBadge } from '../ui';
import { TrendChart, MetricBars } from '../components/TrendChart';

export function Analytics({ fixedBotId }: { fixedBotId?: string }) {
  useDocumentTitle(fixedBotId ? 'Phân tích chatbot' : 'Phân tích');
  const [range, setRange] = useState(() => rangeDates(30));
  const [botFilter, setBotFilter] = useState('');
  const [metric, setMetric] = useState<'conversations' | 'messages' | 'costUsd'>('conversations');
  const activeBot = fixedBotId || botFilter;
  const botsState = useAsyncData(() => fixedBotId ? Promise.resolve({ bots: [] as BotSummary[] }) : api<{ bots: BotSummary[] }>('/api/bots'), [fixedBotId]);
  const query = useMemo(() => { const q = dateQuery(range.from, range.to); if (activeBot) q.set('botId', activeBot); return q.toString(); }, [range.from, range.to, activeBot]);
  const state = useAsyncData(() => api<AnalyticsData>(`/api/analytics?${query}`), [query]);
  const data = state.data; const m = data?.metrics;
  const setDays = (days: number) => setRange(rangeDates(days));
  const convLink = (id: string) => `${fixedBotId ? `/bots/${fixedBotId}/conversations` : '/conversations'}?conversation=${encodeURIComponent(id)}`;
  const refresh = () => { state.reload(true); botsState.reload(true); };
  return (
    <>
      <PageHeader title="Phân tích" description={fixedBotId ? 'Hiệu quả hoạt động và chi phí AI của chatbot này, được tính từ lịch sử hội thoại và usage log thực tế.' : 'Hiệu quả hoạt động và chi phí AI trên toàn bộ hệ thống hoặc theo từng chatbot.'} actions={<><Button variant="secondary" icon={RefreshCw} loading={state.loading} onClick={refresh}>Làm mới</Button>{fixedBotId && <Link to={`/bots/${fixedBotId}/settings`} className="btn btn-secondary">Ngân sách & giới hạn</Link>}</>} />
      <div className="panel panel-pad-sm row wrap between" style={{ marginBottom: 16 }}>
        <div className="row wrap">
          <span className="small muted">Khoảng thời gian</span>
          <input className="input sm" style={{ width: 138 }} type="date" aria-label="Từ ngày" value={range.from} max={range.to} onChange={event => setRange(prev => ({ ...prev, from: event.target.value }))} />
          <span className="small muted">đến</span>
          <input className="input sm" style={{ width: 138 }} type="date" aria-label="Đến ngày" value={range.to} min={range.from} onChange={event => setRange(prev => ({ ...prev, to: event.target.value }))} />
          {!fixedBotId && <select className="select sm" style={{ width: 190 }} aria-label="Lọc theo chatbot" value={botFilter} onChange={event => setBotFilter(event.target.value)}><option value="">Tất cả chatbot</option>{(botsState.data?.bots || []).map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}</select>}
        </div>
        <div className="row"><button type="button" className="btn btn-ghost btn-xs" onClick={() => setDays(7)}>7 ngày</button><button type="button" className="btn btn-ghost btn-xs" onClick={() => setDays(30)}>30 ngày</button><button type="button" className="btn btn-ghost btn-xs" onClick={() => setDays(90)}>90 ngày</button></div>
      </div>
      {state.error && <div style={{ marginBottom: 14 }}><ErrorBlock message={state.error.message} onRetry={() => state.reload()} /></div>}
      <div className="metrics-strip cols-5" aria-label="Chỉ số hiệu quả">
        <div className="metric"><div className="metric-label">Tổng hội thoại</div><div className="metric-value">{m ? formatNumber(m.totalConversations) : '—'}</div><div className="metric-sub">{m ? `${formatNumber(m.uniqueVisitors)} khách ẩn danh duy nhất` : 'Đang tải…'}</div></div>
        <div className="metric"><div className="metric-label">Tổng tin nhắn</div><div className="metric-value">{m ? formatNumber(m.totalMessages) : '—'}</div><div className="metric-sub">Tin nhắn khách và chatbot</div></div>
        <div className="metric"><div className="metric-label">Thời gian phản hồi TB</div><div className="metric-value">{m ? formatMs(m.avgResponseTimeMs) : '—'}</div><div className="metric-sub">{m ? `${formatNumber(m.providerCalls)} lượt gọi AI` : 'Đang tải…'}</div></div>
        <div className="metric"><div className="metric-label">Phản hồi tích cực</div><div className="metric-value">{m?.positiveRate === null || m?.positiveRate === undefined ? '—' : `${m.positiveRate}%`}</div><div className="metric-sub">{m ? `${formatNumber(m.positiveFeedback)} thích · ${formatNumber(m.negativeFeedback)} không thích` : 'Chưa có đánh giá'}</div></div>
        <div className="metric"><div className="metric-label">Cần hỗ trợ thêm</div><div className="metric-value">{m ? formatNumber(m.needsSupport) : '—'}</div><div className="metric-sub">Trạng thái hội thoại hiện tại</div></div>
      </div>
      <div className="metrics-strip" aria-label="Chỉ số chi phí và chất lượng">
        <div className="metric"><div className="metric-label">Chưa giải đáp</div><div className="metric-value">{m ? formatNumber(m.unanswered) : '—'}</div><div className="metric-sub">Câu dự phòng do thiếu nguồn</div></div>
        <div className="metric"><div className="metric-label">Lượt bấm kênh liên hệ</div><div className="metric-value">{m ? formatNumber(m.contactClicks) : '—'}</div><div className="metric-sub">Sự kiện từ widget</div></div>
        <div className="metric"><div className="metric-label">Input tokens</div><div className="metric-value">{m ? formatNumber(m.inputTokens) : '—'}</div><div className="metric-sub">Tổng token gửi vào model</div></div>
        <div className="metric"><div className="metric-label">Output tokens</div><div className="metric-value">{m ? formatNumber(m.outputTokens) : '—'}</div><div className="metric-sub">Tổng token model trả về</div></div>
        <div className="metric"><div className="metric-label">Chi phí AI ước tính</div><div className="metric-value">{m ? formatCurrency(m.estimatedCostUsd) : '—'}</div><div className="metric-sub">{m?.unpricedCalls ? `${m.unpricedCalls} lượt chưa có bảng giá` : 'Theo bảng giá trong Cài đặt'}</div></div>
        <div className="metric"><div className="metric-label">Lỗi API</div><div className="metric-value">{m ? formatNumber(m.apiErrors) : '—'}</div><div className="metric-sub">{m ? `${formatNumber(m.providerCalls)} lượt gọi AI` : 'Đang tải…'}</div></div>
      </div>
      <div style={{ marginBottom: 16 }}>
        <Collapsible title="Định nghĩa chỉ số & nguồn dữ liệu" description="Cách tính từng chỉ số để tránh hiểu sai báo cáo.">
          <div className="stack sm small muted" style={{ lineHeight: 1.6 }}>
            {data ? <><div><strong style={{ color: 'var(--text-2)' }}>Phản hồi tích cực:</strong> {data.definitions.positiveRate}</div><div><strong style={{ color: 'var(--text-2)' }}>Thời gian phản hồi trung bình:</strong> {data.definitions.averageResponseTime}</div><div><strong style={{ color: 'var(--text-2)' }}>Chi phí AI ước tính:</strong> {data.definitions.estimatedCost}</div><div><strong style={{ color: 'var(--text-2)' }}>Chưa giải đáp:</strong> {data.definitions.unanswered}</div><div><strong style={{ color: 'var(--text-2)' }}>Khách truy cập duy nhất:</strong> số visitor ID ẩn danh khác nhau có hội thoại trong kỳ; không nhận dạng cá nhân.</div></> : 'Đang tải định nghĩa…'}
          </div>
        </Collapsible>
      </div>
      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-head"><div><h2 className="section-title">Xu hướng theo ngày</h2><p className="section-desc">Dữ liệu thực tế từ hội thoại, tin nhắn và usage log; ngày được nhóm theo UTC.</p></div><Segmented value={metric} options={[{ value: 'conversations', label: 'Hội thoại' }, { value: 'messages', label: 'Tin nhắn' }, { value: 'costUsd', label: 'Chi phí' }]} onChange={setMetric} /></div>
        <div className="panel-pad">{state.loading && !data ? <div className="skeleton" style={{ height: 230 }} /> : <TrendChart data={data?.timeseries || []} metric={metric} />}</div>
      </section>
      <div className="grid-2" style={{ marginBottom: 18 }}>
        <section className="panel">
          <div className="panel-head"><div><h2 className="section-title">Câu hỏi phổ biến</h2><p className="section-desc">Nhóm theo nội dung câu hỏi khách đã gửi trong kỳ.</p></div><MessageCircleQuestion size={17} className="muted" aria-hidden /></div>
          <div className="panel-pad">{data?.topQuestions.length ? data.topQuestions.map((item, index) => <div className="question-item" key={index}><div style={{ minWidth: 0 }}><div className="question-text">{item.question}</div><div className="question-meta">Lần hỏi gần nhất {formatRelative(item.lastAskedAt)}</div></div><span className="question-count">{formatNumber(item.count)} lượt</span></div>) : <EmptyState icon={MessageCircleQuestion} title="Chưa có câu hỏi" description="Câu hỏi của khách trong khoảng thời gian này sẽ xuất hiện tại đây." />}</div>
        </section>
        <section className="panel">
          <div className="panel-head"><div><h2 className="section-title">Câu hỏi chưa được giải đáp</h2><p className="section-desc">Không tìm thấy nguồn phù hợp hoặc model dùng câu trả lời dự phòng. Bấm để mở hội thoại và tạo FAQ.</p></div><SearchX size={17} className="muted" aria-hidden /></div>
          <div className="panel-pad">{data?.unansweredQuestions.length ? data.unansweredQuestions.map((item, index) => <Link key={`${item.userMessageId}-${index}`} to={item.conversationId ? convLink(item.conversationId) : '#'} className="question-item" style={{ textDecoration: 'none' }}><div style={{ minWidth: 0 }}><div className="question-text">{item.question}</div><div className="question-meta">{formatRelative(item.latestAt)} · Mở hội thoại để bổ sung FAQ</div></div><span className="row question-count" style={{ gap: 4 }}>{formatNumber(item.count)} lượt <ChevronRight size={13} /></span></Link>) : <EmptyState icon={SearchX} title="Chưa có câu hỏi nào bị bỏ sót" description="Khi không có nguồn kiến thức phù hợp, câu hỏi sẽ được ghi nhận ở đây để quản trị viên bổ sung." />}</div>
        </section>
      </div>
      <div className="grid-2" style={{ marginBottom: 18 }}>
        <section className="panel">
          <div className="panel-head"><div><h2 className="section-title">Lượt bấm kênh liên hệ</h2><p className="section-desc">Số lần khách bấm các kênh Zalo, Messenger, hotline, email… trong widget.</p></div><PhoneCall size={17} className="muted" aria-hidden /></div>
          <div className="panel-pad">{data?.contactChannels.length ? <MetricBars items={data.contactChannels.map(channel => ({ label: channel.label, value: channel.count }))} /> : <EmptyState icon={PhoneCall} title="Chưa có lượt bấm kênh liên hệ" description="Kênh liên hệ được cấu hình trong Appearance → Kênh liên hệ. Lượt bấm sẽ được ghi nhận ẩn danh." />}</div>
        </section>
        <section className="panel">
          <div className="panel-head"><div><h2 className="section-title">Phản hồi của khách</h2><p className="section-desc">Chỉ đến từ nút thích/không thích trên câu trả lời của chatbot; không suy diễn từ việc chatbot đã trả lời.</p></div></div>
          <div className="panel-pad"><div className="grid-2" style={{ gap: 12 }}><div><div className="metric-label">Lượt thích</div><div className="metric-value" style={{ color: 'var(--success)' }}>{m ? formatNumber(m.positiveFeedback) : '—'}</div></div><div><div className="metric-label">Lượt không thích</div><div className="metric-value" style={{ color: 'var(--danger)' }}>{m ? formatNumber(m.negativeFeedback) : '—'}</div></div></div><div className="hint" style={{ marginTop: 14 }}>Tỷ lệ phản hồi tích cực = thích / (thích + không thích). Khi chưa có đánh giá, chỉ số hiển thị “—”, không mặc định là 100%.</div></div>
        </section>
      </div>
      {!fixedBotId && (
        <section className="panel" style={{ marginBottom: 18 }}>
          <div className="panel-head"><div><h2 className="section-title">Hiệu quả theo chatbot</h2><p className="section-desc">So sánh khối lượng, chất lượng phản hồi và chi phí giữa các chatbot.</p></div></div>
          {state.loading && !data ? <div className="panel-pad"><SkeletonRows rows={3} /></div> : data?.perBot.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Chatbot</th><th>Trạng thái</th><th>Hội thoại</th><th>Khách</th><th>Thời gian TB</th><th>Phản hồi tích cực</th><th>Chưa giải đáp</th><th>Lỗi API</th><th>Chi phí ước tính</th></tr></thead><tbody>{data.perBot.map(row => <tr key={row.botId}><td><Link to={`/bots/${row.botId}/analytics`} className="cell-main text-link" style={{ fontWeight: 550 }}>{row.botName}</Link></td><td><StatusBadge status={row.status} /></td><td>{formatNumber(row.totalConversations)}</td><td>{formatNumber(row.uniqueVisitors)}</td><td>{formatMs(row.avgResponseTimeMs)}</td><td>{row.positiveRate === null ? <span className="muted">—</span> : `${row.positiveRate}%`}</td><td>{formatNumber(row.unanswered)}</td><td>{formatNumber(row.apiErrors)}</td><td>{formatCurrency(row.estimatedCostUsd)}</td></tr>)}</tbody></table></div> : <EmptyState icon={BarChart3} title="Chưa có dữ liệu theo chatbot" />}
        </section>
      )}
      <section className="panel">
        <div className="panel-head"><div><h2 className="section-title">Lỗi API gần đây</h2><p className="section-desc">Lỗi kết nối hoặc xử lý từ nhà cung cấp AI; thông tin nhạy cảm đã được lọc trước khi lưu.</p></div><span className="row small muted"><AlertCircle size={14} />{m ? `${formatNumber(m.apiErrors)} lỗi trong kỳ` : ''}</span></div>
        <div className="panel-pad" style={{ paddingTop: 8, paddingBottom: 8 }}>{data?.recentErrors.length ? data.recentErrors.map(error => <div className="error-item row top between" key={error.id}><div style={{ minWidth: 0 }}><div className="row wrap" style={{ gap: 6 }}><span className="error-code">{error.code}</span><span className="strong small">{error.botName}</span><span className="muted tiny">{error.provider || 'AI'} · {error.model || '—'}</span></div><div className="muted small" style={{ marginTop: 4 }}>{error.message}</div></div><div className="row"><span className="tiny muted nowrap">{formatDate(error.createdAt)}</span>{error.conversationId && <Link className="small text-link" to={convLink(error.conversationId)}>Xem hội thoại</Link>}</div></div>) : <EmptyState icon={AlertCircle} title="Không có lỗi API trong kỳ" description="Các lỗi kết nối AI sẽ được ghi nhận ở đây cùng thời gian, model và mã lỗi đã lọc." />}</div>
      </section>
    </>
  );
}

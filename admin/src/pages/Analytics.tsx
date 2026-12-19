import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, BarChart3, CalendarDays, ChevronRight, Clock3, Link2, MessageCircleQuestion, MonitorSmartphone, PhoneCall, RefreshCw, SearchX } from 'lucide-react';
import { api } from '../api';
import { useAsyncData, useDocumentTitle } from '../hooks';
import type { AnalyticsData, BotSummary } from '../types';
import { CONTACT_ACTION_TYPES } from '../../../shared/contact-widget.js';
import { dateQuery, formatCurrency, formatDate, formatMs, formatNumber, formatRelative, formatTokens, rangeDates, statusLabel } from '../utils';
import { Badge, Button, Collapsible, EmptyState, ErrorBlock, PageHeader, Segmented, SkeletonRows, StatusBadge } from '../ui';
import { TrendChart } from '../components/TrendChart';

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
  const cw = data?.contactWidget;
  const actionText = (type: string) => CONTACT_ACTION_TYPES.find((item: { value: string; label: string }) => item.value === type)?.label || type || 'Liên hệ';
  const rateText = (value: number | null | undefined) => value === null || value === undefined ? '—' : `${value}%`;
  const maxDailyClicks = Math.max(1, ...(cw?.daily.map(day => day.clicks) || [0]));
  const maxHourlyClicks = Math.max(1, ...(cw?.hourly.map(hour => hour.clicks) || [0]));
  const totalDeviceClicks = Math.max(1, ...(cw?.devices.map(device => device.clicks) || [0]));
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
            {data ? <><div><strong style={{ color: 'var(--text-2)' }}>Phản hồi tích cực:</strong> {data.definitions.positiveRate}</div><div><strong style={{ color: 'var(--text-2)' }}>Thời gian phản hồi trung bình:</strong> {data.definitions.averageResponseTime}</div><div><strong style={{ color: 'var(--text-2)' }}>Chi phí AI ước tính:</strong> {data.definitions.estimatedCost}</div><div><strong style={{ color: 'var(--text-2)' }}>Chưa giải đáp:</strong> {data.definitions.unanswered}</div>{data.definitions.contactWidget && <div><strong style={{ color: 'var(--text-2)' }}>Contact Widget:</strong> {data.definitions.contactWidget}</div>}{data.definitions.aiOpens && <div><strong style={{ color: 'var(--text-2)' }}>Lượt mở AI Chatbot:</strong> {data.definitions.aiOpens}</div>}{data.definitions.timeBucket && <div><strong style={{ color: 'var(--text-2)' }}>Múi giờ phân bổ:</strong> {data.definitions.timeBucket}</div>}<div><strong style={{ color: 'var(--text-2)' }}>Khách truy cập duy nhất:</strong> số visitor ID ẩn danh khác nhau có hội thoại trong kỳ; không nhận dạng cá nhân.</div></> : 'Đang tải định nghĩa…'}
          </div>
        </Collapsible>
      </div>
      {cw && (
        <section className="panel" style={{ marginBottom: 18 }} aria-labelledby="contact-widget-analytics-title">
          <div className="panel-head">
            <div><h2 className="section-title" id="contact-widget-analytics-title">Contact Widget — hiệu quả liên hệ</h2><p className="section-desc">Hành trình liên hệ thực tế trên widget: hiển thị → mở danh sách → click kênh. Đây là sự kiện click, không phải xác nhận tin nhắn đã được gửi thành công qua nền tảng bên ngoài.</p></div>
            <div className="row" style={{ gap: 7 }}><span className="badge info"><Link2 size={12} aria-hidden /> Sự kiện ẩn danh</span><PhoneCall size={17} className="muted" aria-hidden /></div>
          </div>
          <div className="panel-pad">
            <div className="metrics-strip cols-5 contact-metrics" aria-label="Chỉ số Contact Widget">
              <div className="metric"><div className="metric-label">Lượt hiển thị widget</div><div className="metric-value">{formatNumber(cw.impressions)}</div><div className="metric-sub">Số lần widget thực sự được render trên trang</div></div>
              <div className="metric"><div className="metric-label">Lượt mở danh sách liên hệ</div><div className="metric-value">{formatNumber(cw.menuOpens)}</div><div className="metric-sub">Sự kiện mở menu từ nút nổi</div></div>
              <div className="metric"><div className="metric-label">Lượt click kênh / tỷ lệ</div><div className="metric-value">{formatNumber(cw.channelClicks)}</div><div className="metric-sub">Tỷ lệ click / lượt mở danh sách: {rateText(cw.channelClickRate)}</div></div>
              <div className="metric"><div className="metric-label">Lượt mở AI Chatbot</div><div className="metric-value">{formatNumber(cw.aiChatOpens)}</div><div className="metric-sub">Tỷ lệ mở / lượt hiển thị widget: {rateText(cw.aiOpenRate)}</div></div>
              <div className="metric"><div className="metric-label">Hội thoại AI thực tế</div><div className="metric-value">{formatNumber(cw.aiConversations)}</div><div className="metric-sub">Từ bảng hội thoại — không suy từ lượt click</div></div>
            </div>
            <div className="table-wrap" style={{ marginTop: 16 }}>
              <table className="data-table contact-channel-table">
                <thead><tr><th>Kênh liên hệ</th>{!fixedBotId && <th>Chatbot</th>}<th>Hành động</th><th className="num">Lượt click</th><th className="num">Tỷ lệ click</th><th className="num">Tỷ trọng</th><th className="num">Desktop</th><th className="num">Mobile</th></tr></thead>
                <tbody>
                  {cw.channels.length ? cw.channels.map(channel => (
                    <tr key={`${channel.botId}:${channel.channelId}`}>
                      <td><div className="strong small">{channel.label || channel.channelName}</div>{(channel.channelName && channel.channelName !== channel.label) && <div className="tiny muted">{channel.channelName}</div>}</td>
                      {!fixedBotId && <td className="small">{channel.botName}</td>}
                      <td><span className="badge neutral">{actionText(channel.actionType)}</span></td>
                      <td className="num strong">{formatNumber(channel.clicks)}</td>
                      <td className="num">{rateText(channel.clickRate)}</td>
                      <td className="num">{channel.sharePercent}%</td>
                      <td className="num">{formatNumber(channel.desktopClicks)}</td>
                      <td className="num">{formatNumber(channel.mobileClicks)}</td>
                    </tr>
                  )) : <tr><td colSpan={fixedBotId ? 7 : 8} className="small muted">Chưa có kênh nào được ghi nhận click trong kỳ. Hãy chắc chắn widget đã publish và khách đã bấm kênh trên website.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>Tỷ lệ click kênh = lượt click kênh / lượt mở danh sách liên hệ trong kỳ; có thể vượt 100% nếu một lần mở có nhiều click. Tỷ trọng = click kênh / tổng click kênh. “AI Chatbot” được tính như một kênh khi khách bấm từ danh sách; lượt mở cửa sổ AI được ghi riêng.</div>
            <div className="grid-2" style={{ gap: 14, marginTop: 16 }}>
              <div className="panel panel-pad-sm" style={{ background: '#fafbfc' }}>
                <div className="row between"><div className="builder-subtitle"><CalendarDays size={13} aria-hidden /> Click kênh theo ngày</div><span className="tiny muted">UTC</span></div>
                <div className="contact-day-bars" role="img" aria-label={`Biểu đồ cột click kênh theo ngày, cao nhất ${maxDailyClicks} click`}>
                  {cw.daily.map(day => <div key={day.date} className="contact-day-col" title={`${day.date}: ${formatNumber(day.clicks)} click · ${formatNumber(day.menuOpens)} lượt mở danh sách · ${formatNumber(day.impressions)} lượt hiển thị`}><div className="contact-day-track"><div className="contact-day-bar" style={{ height: `${day.clicks ? Math.max(4, Math.round(day.clicks / maxDailyClicks * 100)) : 0}%` }} /></div></div>)}
                </div>
                <div className="row between tiny muted"><span>{cw.daily[0]?.date || ''}</span><span>{cw.daily[cw.daily.length - 1]?.date || ''}</span></div>
              </div>
              <div className="panel panel-pad-sm" style={{ background: '#fafbfc' }}>
                <div className="row between"><div className="builder-subtitle"><Clock3 size={13} aria-hidden /> Phân bổ click theo giờ</div><span className="tiny muted">UTC · 0–23h</span></div>
                <div className="contact-hour-bars" role="img" aria-label={`Biểu đồ phân bổ click theo 24 giờ, cao nhất ${maxHourlyClicks} click`}>
                  {cw.hourly.map(hour => <div key={hour.hour} className="contact-hour-col" title={`${String(hour.hour).padStart(2, '0')}:00–${String(hour.hour).padStart(2, '0')}:59 (UTC): ${formatNumber(hour.clicks)} click`}><div className="contact-hour-bar" style={{ height: `${hour.clicks ? Math.max(4, Math.round(hour.clicks / maxHourlyClicks * 100)) : 0}%` }} /></div>)}
                </div>
                <div className="contact-hour-labels"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>23h</span></div>
              </div>
            </div>
            <div className="grid-2" style={{ gap: 14, marginTop: 14 }}>
              <div className="panel panel-pad-sm" style={{ background: '#fafbfc' }}>
                <div className="builder-subtitle"><MonitorSmartphone size={13} aria-hidden /> Click theo thiết bị</div>
                {cw.devices.map(device => {
                  const percent = Math.round(device.clicks / totalDeviceClicks * 1000) / 10;
                  return <div key={device.device} className="contact-device-row">
                    <span className="contact-device-name">{device.device === 'desktop' ? 'Desktop' : device.device === 'mobile' ? 'Mobile' : 'Không xác định'}</span>
                    <div className="contact-device-track" aria-hidden><div className="contact-device-fill" style={{ width: `${percent}%` }} /></div>
                    <span className="contact-device-value">{formatNumber(device.clicks)} · {percent}%</span>
                  </div>;
                })}
                <div className="hint" style={{ marginTop: 8 }}>Thiết bị được widget gửi kèm khi khách click; sự kiện cũ không có trường này nằm ở nhóm “Không xác định”.</div>
              </div>
              <div className="panel panel-pad-sm" style={{ background: '#fafbfc' }}>
                <div className="builder-subtitle"><Link2 size={13} aria-hidden /> Trang ghi nhận click</div>
                {cw.pages.length ? <div className="contact-page-list">{cw.pages.map(page => { const href = /^https?:\/\//i.test(page.url) ? page.url : ''; return href ? <a key={page.url} href={href} target="_blank" rel="noopener noreferrer" className="contact-page-row" title={`${page.url} — ${formatNumber(page.clicks)} click`}><span className="contact-page-url">{page.url}</span><strong>{formatNumber(page.clicks)}</strong></a> : <div key={page.url} className="contact-page-row"><span className="contact-page-url">{page.url}</span><strong>{formatNumber(page.clicks)}</strong></div>; })}</div> : <div className="hint">Chưa có click kênh kèm URL trang trong kỳ.</div>}
                <div className="hint" style={{ marginTop: 8 }}>Top 10 URL theo tổng click kênh; URL được widget gửi kèm sự kiện và không chứa tham số truy vấn bí mật.</div>
              </div>
            </div>
          </div>
        </section>
      )}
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
      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-head"><div><h2 className="section-title">Phản hồi của khách</h2><p className="section-desc">Chỉ đến từ nút thích/không thích trên câu trả lời của chatbot; không suy diễn từ việc chatbot đã trả lời.</p></div></div>
        <div className="panel-pad"><div className="grid-2" style={{ gap: 12, maxWidth: 440 }}><div><div className="metric-label">Lượt thích</div><div className="metric-value" style={{ color: 'var(--success)' }}>{m ? formatNumber(m.positiveFeedback) : '—'}</div></div><div><div className="metric-label">Lượt không thích</div><div className="metric-value" style={{ color: 'var(--danger)' }}>{m ? formatNumber(m.negativeFeedback) : '—'}</div></div></div><div className="hint" style={{ marginTop: 14 }}>Tỷ lệ phản hồi tích cực = thích / (thích + không thích). Khi chưa có đánh giá, chỉ số hiển thị “—”, không mặc định là 100%.</div></div>
      </section>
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

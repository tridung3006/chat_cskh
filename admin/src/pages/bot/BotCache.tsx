import { Coins, Database, Info, RefreshCw } from 'lucide-react';
import { api } from '../../api';
import { useAsyncData, useDocumentTitle } from '../../hooks';
import type { BotAnswerCacheOverview } from '../../types';
import { formatCurrency, formatDate, formatNumber, formatRelative, formatTokens } from '../../utils';
import { Badge, Button, EmptyState, ErrorBlock, PageHeader, SkeletonRows } from '../../ui';
import { useBot } from '../../components/BotLayout';

function ttlLabel(seconds: number) {
  if (seconds === 0) return 'Đang tắt';
  if (seconds % 3600 === 0) return `${formatNumber(seconds / 3600)} giờ`;
  if (seconds % 60 === 0) return `${formatNumber(seconds / 60)} phút`;
  return `${formatNumber(seconds)} giây`;
}

export function BotCache() {
  const { bot } = useBot();
  useDocumentTitle(`${bot.name} · Cache AI`);
  const state = useAsyncData(() => api<BotAnswerCacheOverview>(`/api/bots/${bot.id}/ai-cache`), [bot.id]);
  const data = state.data;
  return (
    <>
      <PageHeader title="Cache AI" description="Xem cache câu trả lời của bot này đang bật hay tắt, những câu trả lời nào đang được giữ và chi phí tiết kiệm ước tính."
        actions={<Button variant="secondary" icon={RefreshCw} onClick={() => state.reload(true)} loading={state.loading}>Làm mới</Button>} />
      {state.error && <div style={{ marginBottom: 14 }}><ErrorBlock message={state.error.message} onRetry={() => state.reload()} /></div>}
      <div className="notice info" style={{ marginBottom: 14 }}><Database size={15} aria-hidden /><span><strong>Phạm vi:</strong> chỉ câu trả lời cho <strong>lượt hỏi đầu tiên</strong> của một hội thoại chưa có lịch sử. Hỏi lại cùng câu trong cùng hội thoại, Playground, câu fallback và lượt lỗi provider không được cache.</span></div>
      {!data && state.loading ? <div className="panel"><SkeletonRows rows={4} /></div> : data && <>
        <div className="metrics-strip cols-4" style={{ marginBottom: 18 }}>
          <div className="metric"><div className="metric-label">Cache câu trả lời</div><div className="metric-value">{data.answerCacheEnabled ? 'Đang bật' : 'Đang tắt'}</div><div className="metric-sub">{data.answerCacheEnabled ? `TTL ${ttlLabel(data.ttlSeconds)} · tối đa ${formatNumber(data.maxEntries)} mục/bot` : 'AI_ANSWER_CACHE_TTL_SECONDS = 0'}</div></div>
          <div className="metric"><div className="metric-label">Cache prompt provider</div><div className="metric-value">{data.promptCacheEnabled ? 'Đang bật' : 'Đang tắt'}</div><div className="metric-sub">{data.promptCacheEnabled ? 'Breakpoint Anthropic + tự động OpenAI/DeepSeek' : 'Không gửi cache breakpoint Anthropic'}</div></div>
          <div className="metric"><div className="metric-label">Câu trả lời đang cache</div><div className="metric-value">{formatNumber(data.summary.activeEntries)}</div><div className="metric-sub">{formatNumber(data.summary.hits)} lượt trúng cache</div></div>
          <div className="metric"><div className="metric-label">Tiết kiệm ước tính</div><div className="metric-value">{formatCurrency(data.summary.savedCostUsd)}</div><div className="metric-sub">{formatTokens(data.summary.savedInputTokens)} token vào · {formatTokens(data.summary.savedOutputTokens)} token ra</div></div>
        </div>
        {!data.answerCacheEnabled && <div className="notice warning" style={{ marginBottom: 14 }}><Info size={15} aria-hidden /><span>Cache câu trả lời đang tắt toàn hệ thống. <code>AI_ANSWER_CACHE_TTL_SECONDS</code> đang là <code>0</code>; các mục bên dưới (nếu còn) sẽ không được phục vụ cho đến khi bật lại và khởi động lại server.</span></div>}
        <section className="panel" style={{ marginBottom: 18 }}>
          <div className="panel-head"><div><h2 className="section-title">Câu trả lời đang được cache</h2><p className="section-desc">Khóa cache gắn với bot, phiên bản publish, KB generation, provider/model/tham số và prompt thực tế. Đổi một trong các yếu tố này hoặc hết TTL sẽ làm cache cũ không còn được dùng.</p></div><Badge tone={data.summary.activeEntries ? 'success' : 'neutral'}>{formatNumber(data.summary.activeEntries)} mục</Badge></div>
          {data.entries.length === 0 ? <EmptyState icon={Database} title="Bot này chưa có cache câu trả lời" description={data.answerCacheEnabled ? 'Khi khách hỏi một câu hỏi đầu tiên có nguồn RAG và nhận câu trả lời thành công, câu trả lời đó sẽ xuất hiện tại đây sau lần hỏi kế tiếp trùng nội dung.' : 'Cache đang tắt toàn hệ thống; bot chưa ghi câu trả lời nào.'} /> : (
            <div className="table-wrap"><table className="data-table">
              <thead><tr><th>Câu hỏi</th><th>Câu trả lời đã cache</th><th>Model đã dùng</th><th>Trúng cache</th><th>Tiết kiệm ước tính</th><th>Hạn / lần trúng gần nhất</th></tr></thead>
              <tbody>{data.entries.map(entry => <tr key={entry.id}>
                <td style={{ minWidth: 220, maxWidth: 340 }}><div className="cell-main" style={{ whiteSpace: 'normal' }}>{entry.question || '— (cache tạo trước bản cập nhật, không lưu câu hỏi)'}</div><div className="cell-sub">Tạo {formatRelative(entry.createdAt)} · mã {entry.id}</div></td>
                <td style={{ minWidth: 250, maxWidth: 420 }}><div className="small" style={{ whiteSpace: 'normal' }}>{entry.answerPreview || '—'}</div><div className="cell-sub">{entry.inputTokens === null ? 'không có báo token' : `${formatTokens(entry.inputTokens)} token vào · ${formatTokens(entry.outputTokens || 0)} token ra`} · {entry.costUsd === null ? 'chưa có giá' : formatCurrency(entry.costUsd)} / lượt gốc</div></td>
                <td style={{ minWidth: 170 }}><div className="small">{entry.model || '—'}</div><div className="cell-sub">{entry.reportedModel ? `Provider báo: ${entry.reportedModel}` : 'Provider không báo tên model'}</div></td>
                <td><Badge tone={entry.hitCount > 0 ? 'success' : 'neutral'}>{formatNumber(entry.hitCount)}</Badge><div className="cell-sub">lần phục vụ miễn phí</div></td>
                <td style={{ minWidth: 150 }}><div className="strong small">{formatCurrency(entry.savedCostUsd)}</div><div className="cell-sub">{formatTokens(entry.savedInputTokens)} vào · {formatTokens(entry.savedOutputTokens)} ra</div></td>
                <td style={{ minWidth: 160 }}><div className="small" title={formatDate(entry.expiresAt)}>Hết hạn {formatRelative(entry.expiresAt)}</div><div className="cell-sub">{entry.lastHitAt ? `Trúng gần nhất ${formatRelative(entry.lastHitAt)}` : 'Chưa được trúng'}</div></td>
              </tr>)}</tbody>
            </table></div>
          )}
          <div className="panel-foot"><span className="muted">“Tiết kiệm ước tính” = số lần trúng cache × token/chi phí của lượt gọi gốc đã tạo cache; đây là ước tính, không phải hóa đơn thực hay số tiền được hoàn.</span></div>
        </section>
        <div className="two-col">
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Prompt cache từ provider</h2><p className="section-desc">Lũy kế từ usage log của hội thoại khách thật trên bot này. Đây là cache đầu vào của provider, giảm giá token chứ không làm câu trả lời miễn phí.</p></div><Coins size={17} className="muted" aria-hidden /></div>
            <div className="panel-pad">
              <dl className="kv"><dt>Lượt gọi có token đọc từ cache</dt><dd>{formatNumber(data.promptCache.callsWithCachedInput)}</dd></dl>
              <dl className="kv"><dt>Token đầu vào đọc từ cache</dt><dd>{formatNumber(data.promptCache.cachedInputTokens)}</dd></dl>
              <dl className="kv"><dt>Token cache ghi mới (Anthropic)</dt><dd>{formatNumber(data.promptCache.cacheCreationInputTokens)}</dd></dl>
              <div className="hint" style={{ marginTop: 8 }}>Giá trị lấy từ trường usage do provider trả về. DeepSeek/OpenAI có thể tự cache tiền tố ổn định; không nên hiểu số token này là số câu trả lời được cache.</div>
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Vì sao cùng câu hỏi vẫn có thể thấy chi phí?</h2><p className="section-desc">Các trường hợp lượt đó gọi model thật và được tính chi phí bình thường.</p></div><Info size={17} className="muted" aria-hidden /></div>
            <div className="panel-pad small muted" style={{ lineHeight: 1.7 }}>
              <div>• <strong>Hỏi tiếp trong cùng hội thoại:</strong> câu trả lời khi đó phụ thuộc lịch sử nên không dùng answer cache.</div>
              <div>• <strong>Cache đã hết hạn / đổi publish, model, prompt hoặc KB:</strong> khóa cũ không còn dùng được.</div>
              <div>• <strong>Playground, fallback, lỗi provider:</strong> không dùng hoặc không ghi cache.</div>
              <div>• Một lượt <strong>trúng answer cache</strong> sẽ có nhãn “Trúng cache AI”, token/cost = 0 và không ghi usage log.</div>
              <div>• Prompt cache chỉ giảm giá phần token đầu vào khớp cache; token cache hit của DeepSeek vẫn có đơn giá riêng, không phải 0đ. Giờ cao/thấp điểm tính theo UTC và lịch DeepSeek; chưa trừ ngày lễ Trung Quốc.</div>
              <div style={{ marginTop: 9 }}>Chi phí được ước tính theo bảng giá trong <strong>Cài đặt → Bảng giá AI</strong>, không thay thế hóa đơn của provider.</div>
            </div>
          </section>
        </div>
      </>}
    </>
  );
}

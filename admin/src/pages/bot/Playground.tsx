import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AlertCircle, Bot, Clock3, Coins, Cpu, Database, ExternalLink, Gauge, Info, MessageSquareText, RotateCcw, Send, Sparkles, Timer, Trash2 } from 'lucide-react';
import { api } from '../../api';
import { useDocumentTitle } from '../../hooks';
import type { BotDetail, ConversationMessage, PlaygroundResult } from '../../types';
import { cx, formatCurrency, formatDate, formatMs, formatTokens, shorten } from '../../utils';
import { Badge, Button, EmptyState, ErrorBlock, Field, Segmented, Switch, useToast } from '../../ui';
import { useBot } from '../../components/BotLayout';
import { Markdown } from '../../Markdown';

type PlayMessage = { id: string; role: 'user' | 'assistant'; content: string; createdAt: string; result?: PlaygroundResult; comparison?: PlaygroundResult | null };

function fromStored(message: ConversationMessage): PlayMessage | null {
  if (message.role === 'user') return { id: message.id, role: 'user', content: message.content, createdAt: message.createdAt };
  const result: PlaygroundResult = {
    ok: !message.errorCode, answer: message.content, sources: message.sources, latencyMs: message.latencyMs || 0,
    provider: message.provider, model: message.model || '', inputTokens: message.inputTokens, outputTokens: message.outputTokens,
    costUsd: message.costUsd, messageId: message.id, unanswered: message.unanswered,
    error: message.errorCode ? { code: message.errorCode, message: message.errorMessage || 'Lỗi không xác định' } : undefined
  };
  return { id: message.id, role: 'assistant', content: message.content, createdAt: message.createdAt, result, comparison: null };
}

export function Playground() {
  const { bot, reload } = useBot();
  useDocumentTitle(`${bot.name} · Playground`);
  const toast = useToast();
  const [messages, setMessages] = useState<PlayMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [compare, setCompare] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const conversationRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const storageKey = `cs_playground_${bot.id}`;
  const selected = useMemo(() => messages.find(message => message.id === selectedId && message.role === 'assistant') || null, [messages, selectedId]);
  const contactWidget = bot.draftConfig.appearance.contactWidget;
  const aiDisabled = contactWidget.mode === 'contact_only' || (contactWidget.mode === 'multi_channel' && !contactWidget.channels.some(channel => channel.enabled && channel.action.type === 'ai_chat'));
  const canUse = bot.accessLevel === 'editor' && bot.status !== 'archived' && !aiDisabled;

  useEffect(() => {
    let cancelled = false;
    setLoadingHistory(true); setMessages([]); setSelectedId(null); setInput(''); setCompare(false);
    const saved = sessionStorage.getItem(storageKey);
    conversationRef.current = saved || null;
    (async () => {
      if (!saved) { setLoadingHistory(false); return; }
      try {
        const data = await api<{ messages: ConversationMessage[] }>(`/api/bots/${bot.id}/playground/conversations/${saved}`);
        if (cancelled) return;
        const next = data.messages.map(fromStored).filter((item): item is PlayMessage => Boolean(item));
        setMessages(next);
        const lastAssistant = [...next].reverse().find(message => message.role === 'assistant');
        if (lastAssistant) setSelectedId(lastAssistant.id);
      } catch { if (!cancelled) { conversationRef.current = null; sessionStorage.removeItem(storageKey); } }
      finally { if (!cancelled) setLoadingHistory(false); }
    })();
    return () => { cancelled = true; };
  }, [bot.id, storageKey]);
  useEffect(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [messages, sending]);

  const reset = () => {
    if (sending) return;
    conversationRef.current = null; sessionStorage.removeItem(storageKey); setMessages([]); setSelectedId(null); setInput('');
    inputRef.current?.focus();
  };
  const send = async (override?: string) => {
    const question = (override ?? input).trim();
    if (!question) return;
    if (question.length < 2 || question.length > 1000) { toast.error('Câu hỏi phải từ 2 đến 1000 ký tự.'); return; }
    if (!canUse || sending) return;
    const tempId = `temp-${Date.now()}`;
    setInput(''); setSending(true);
    setMessages(prev => [...prev, { id: tempId, role: 'user', content: question, createdAt: new Date().toISOString() }]);
    try {
      const data = await api<{ conversationId: string; userMessage: { id: string; content: string; createdAt: string }; result: PlaygroundResult; comparison: PlaygroundResult | null }>(`/api/bots/${bot.id}/playground/chat`, { method: 'POST', body: JSON.stringify({ conversationId: conversationRef.current, message: question, compare }) });
      conversationRef.current = data.conversationId; sessionStorage.setItem(storageKey, data.conversationId);
      const assistantId = data.result.messageId || `assistant-${Date.now()}`;
      const userMessage: PlayMessage = { id: data.userMessage.id, role: 'user', content: question, createdAt: data.userMessage.createdAt };
      const assistantMessage: PlayMessage = { id: assistantId, role: 'assistant', content: data.result.ok ? data.result.answer || '' : '', createdAt: new Date().toISOString(), result: data.result, comparison: data.comparison || null };
      setMessages(prev => [...prev.filter(message => message.id !== tempId), userMessage, assistantMessage]);
      setSelectedId(assistantId);
      if (data.result.ok) await reload(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không thể gửi câu hỏi thử.';
      const errorResult: PlaygroundResult = { ok: false, latencyMs: 0, error: { code: 'REQUEST_FAILED', message }, sources: [] };
      const assistantId = `error-${Date.now()}`;
      setMessages(prev => [...prev, { id: assistantId, role: 'assistant', content: '', createdAt: new Date().toISOString(), result: errorResult }]);
      setSelectedId(assistantId); toast.error(message);
    } finally { setSending(false); inputRef.current?.focus(); }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); } };
  const chooseSuggestion = (question: string) => { setInput(question); inputRef.current?.focus(); };

  const ResultInfo = ({ result, label }: { result: PlaygroundResult; label?: string }) => (
    <div className="stack sm">
      <div className="row between"><span className="row" style={{ gap: 6 }}>{label ? <Badge tone={label.startsWith('Bản publish') ? 'info' : 'neutral'}>{label}</Badge> : null}<Badge tone={result.ok ? 'success' : 'danger'} dot>{result.ok ? 'Thành công' : 'Lỗi'}</Badge>{result.unanswered && <Badge tone="warning">Chưa đủ thông tin</Badge>}</span></div>
      {result.error && <div className="error-box"><strong>{result.error.code}</strong><br />{result.error.message}</div>}
      <dl className="kv"><dt><Timer size={13} style={{ verticalAlign: -2, marginRight: 4 }} />Thời gian phản hồi</dt><dd>{formatMs(result.latencyMs)}</dd></dl>
      <dl className="kv"><dt><Cpu size={13} style={{ verticalAlign: -2, marginRight: 4 }} />Model</dt><dd>{result.model || '—'}</dd></dl>
      <dl className="kv"><dt>Provider</dt><dd>{result.providerName || result.provider || '—'}</dd></dl>
      <dl className="kv"><dt>Token vào / ra</dt><dd>{formatTokens(result.inputTokens)} / {formatTokens(result.outputTokens)}</dd></dl>
      <dl className="kv"><dt><Coins size={13} style={{ verticalAlign: -2, marginRight: 4 }} />Chi phí ước tính</dt><dd>{result.costUsd === null || result.costUsd === undefined ? 'Chưa có bảng giá' : formatCurrency(result.costUsd)}</dd></dl>
      <div>
        <div className="inspector-label" style={{ marginTop: 6 }}><Database size={12} style={{ verticalAlign: -2, marginRight: 4 }} />Nguồn RAG được truy xuất {result.sources?.length ? `(${result.sources.length})` : ''}</div>
        {result.sources?.length ? result.sources.map((source, index) => (
          <div className="inspector-source" key={`${source.id}-${index}`}>
            <div className="row between top"><span className="strong small">{source.title}</span>{source.official && <Badge tone="success">Chính thức</Badge>}</div>
            <div className="tiny muted" style={{ marginTop: 2 }}>{source.sourceName || 'Nguồn kiến thức'} {source.score !== undefined ? `· điểm ${source.score.toFixed(2)}` : ''}</div>
            {source.snippet && <div className="small muted" style={{ marginTop: 5, lineHeight: 1.5 }}>{source.snippet}…</div>}
            {source.url && <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-link tiny row" style={{ marginTop: 5, gap: 3 }}>Mở nguồn <ExternalLink size={11} /></a>}
          </div>
        )) : <div className="small muted">Không có nguồn nào được truy xuất trong lượt này.</div>}
      </div>
    </div>
  );

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title" style={{ fontSize: 20 }}>Playground</h2><p className="page-desc">Chat thử với bản nháp đã lưu của {bot.name}. Câu hỏi thử không xuất hiện trong Hội thoại hay báo cáo của khách.</p></div>
        <div className="page-actions"><Badge tone="info" dot>Đang thử bản nháp{bot.publishedVersion ? ` · bản publish v${bot.publishedVersion}` : ''}</Badge></div>
      </div>
      {!canUse && <div className="notice warning" style={{ marginBottom: 14 }}><AlertCircle size={15} aria-hidden /><span>{bot.status === 'archived' ? 'Chatbot đang lưu trữ. Hãy khôi phục trong Thiết lập để kiểm thử.' : aiDisabled ? 'Chatbot đang ở chế độ Contact Only hoặc chưa bật kênh AI Chatbot. Playground không gọi nhà cung cấp AI; hãy dùng tab Contact Widget để quản lý kênh liên hệ.' : 'Bạn chỉ có quyền xem chatbot này, không thể gửi câu hỏi trong Playground.'}</span></div>}
      {bot.knowledge.chunkCount === 0 && <div className="notice warning" style={{ marginBottom: 14 }}><Database size={15} aria-hidden /><span>Knowledge Base chưa có chỉ mục. Chatbot sẽ trả lời bằng câu dự phòng và không gọi AI. Hãy thêm nguồn và lập chỉ mục trước để kiểm thử RAG.</span></div>}
      <div className="playground-layout">
        <section className="panel chat-panel">
          <div className="chat-panel-head">
            <div className="row" style={{ gap: 8 }}><span style={{ width: 7, height: 7, borderRadius: '50%', background: '#1f8a62' }} /><span className="strong small">Trò chuyện thử</span><span className="tiny muted-2">Bản nháp đã lưu lúc {formatDate(bot.draftUpdatedAt)}</span></div>
            <div className="row" style={{ gap: 9 }}><Switch checked={compare} onChange={setCompare} label="So sánh bản publish" disabled={!bot.publishedVersion} /><Button variant="ghost" size="xs" icon={RotateCcw} onClick={reset} disabled={sending || messages.length === 0}>Cuộc trò chuyện mới</Button></div>
          </div>
          {!bot.publishedVersion && <div className="hint" style={{ padding: '7px 14px', borderBottom: '1px solid var(--border)', background: '#fafbfc', margin: 0 }}>Chưa có bản publish để so sánh. Sau khi publish, bạn có thể bật “So sánh bản publish” để xem phản hồi của cả hai cấu hình.</div>}
          <div className="chat-scroll" ref={scrollRef} aria-live="polite">
            {loadingHistory ? <div className="page-loading" style={{ flex: 1 }}><span className="spinner" />Đang khôi phục cuộc trò chuyện thử…</div> : messages.length === 0 ? (
              <div className="chat-empty">
                <div className="empty-icon" style={{ margin: '0 auto 10px' }}><Sparkles size={18} aria-hidden /></div>
                <div className="title">Kiểm tra chatbot trước khi publish</div>
                <p className="small muted" style={{ lineHeight: 1.6, marginBottom: 12 }}>Gửi một câu hỏi khách hàng thường hỏi để xem câu trả lời, nguồn RAG, thời gian và chi phí ước tính. Mọi câu hỏi ở đây chỉ là dữ liệu thử nghiệm.</p>
                {bot.draftConfig.conversation.suggestedQuestions.filter(Boolean).length > 0 && <div className="row wrap" style={{ justifyContent: 'center' }}>{bot.draftConfig.conversation.suggestedQuestions.filter(Boolean).slice(0, 3).map((question, index) => <button key={index} type="button" className="btn btn-secondary btn-sm" onClick={() => chooseSuggestion(question)}>{shorten(question, 48)}</button>)}</div>}
              </div>
            ) : messages.map(message => message.role === 'user' ? (
              <div className="msg-row user" key={message.id}><span className="msg-avatar" aria-hidden>KH</span><div><div className="msg-bubble">{message.content}</div><div className="msg-meta"><span>{formatDate(message.createdAt)}</span></div></div></div>
            ) : (
              <div className="msg-row" key={message.id}>
                <span className="msg-avatar" aria-hidden>AI</span>
                <div style={{ minWidth: 0 }}>
                  {message.result?.ok ? <div className={cx('msg-bubble', selectedId === message.id && 'selected-bubble')} onClick={() => setSelectedId(message.id)} style={{ cursor: 'pointer', outline: selectedId === message.id ? '1px solid var(--accent-border)' : 'none' }}><Markdown text={message.content} /></div> : <div className="msg-error"><div className="row" style={{ gap: 5 }}><AlertCircle size={14} aria-hidden /><strong>{message.result?.error?.code || 'AI_ERROR'}</strong></div><div style={{ marginTop: 4 }}>{message.result?.error?.message || 'Không thể nhận phản hồi.'}</div></div>}
                  {message.comparison && <div className="msg-comparison"><div className="msg-comparison-label">{message.comparison.label || 'Bản publish'}</div>{message.comparison.ok ? <div className="msg-bubble" style={{ background: '#f7f9fc', border: '1px solid #dfe6f4' }}><Markdown text={message.comparison.answer || ''} /></div> : <div className="msg-error"><strong>{message.comparison.error?.code || 'AI_ERROR'}</strong> · {message.comparison.error?.message}</div>}</div>}
                  <div className="msg-meta"><button type="button" className="btn btn-ghost btn-xs" onClick={() => setSelectedId(message.id)} style={{ padding: '0 3px', height: 20 }}><Info size={12} aria-hidden />{selectedId === message.id ? 'Đang xem chi tiết' : 'Xem chi tiết kỹ thuật'}</button>{message.result && <><span>·</span><span>{formatMs(message.result.latencyMs)}</span>{message.result.inputTokens !== null && <><span>·</span><span>{formatTokens(message.result.inputTokens)} → {formatTokens(message.result.outputTokens)} token</span></>}</>}</div>
                </div>
              </div>
            ))}
            {sending && <div className="msg-row"><span className="msg-avatar" aria-hidden>AI</span><div className="msg-bubble row" style={{ gap: 8, color: 'var(--muted)' }}><span className="spinner" />Đang tìm trong Knowledge Base và gọi AI…</div></div>}
          </div>
          <div className="composer">
            <textarea ref={inputRef} className="textarea" rows={1} maxLength={1000} value={input} onChange={event => setInput(event.target.value)} onKeyDown={onKeyDown} placeholder="Nhập câu hỏi để kiểm thử… (Enter để gửi, Shift+Enter xuống dòng)" aria-label="Câu hỏi kiểm thử" disabled={!canUse || sending} />
            <Button variant="primary" icon={Send} loading={sending} disabled={!canUse || !input.trim()} onClick={() => send()}>Gửi</Button>
          </div>
        </section>
        <aside className="panel inspector">
          <div className="panel-head"><div><h2 className="section-title">Chi tiết kỹ thuật</h2><p className="section-desc">Chỉ hiển thị trong Admin Playground, không xuất hiện với khách.</p></div></div>
          {selected ? (
            <div>
              <div className="inspector-section"><div className="inspector-label">Bản nháp đang thử</div><ResultInfo result={selected.result!} /></div>
              {selected.comparison && <div className="inspector-section" style={{ background: '#fafbfd' }}><ResultInfo result={selected.comparison} label={selected.comparison.label || 'Bản publish'} /></div>}
              <div className="inspector-section"><div className="hint" style={{ margin: 0 }}>Chọn một bubble trả lời để xem chi tiết. Nguồn hiển thị ở đây là các đoạn thực sự được gửi vào ngữ cảnh model.</div></div>
            </div>
          ) : <div className="inspector-empty"><MessageSquareText size={24} style={{ margin: '0 auto 9px', display: 'block', color: '#8a919c' }} aria-hidden /><div className="strong" style={{ color: 'var(--text-2)', marginBottom: 4 }}>Chưa chọn phản hồi</div><p className="small muted" style={{ margin: 0, lineHeight: 1.55 }}>Gửi câu hỏi thử hoặc chọn một bubble trả lời để xem thời gian, token, chi phí, model và nguồn RAG.</p></div>}
        </aside>
      </div>
    </>
  );
}

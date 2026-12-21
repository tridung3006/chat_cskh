import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ChevronLeft, ChevronRight, Download, ExternalLink, Inbox, MessageSquare, PanelRight, PlusCircle, RefreshCw, Search, ThumbsDown, ThumbsUp, Trash2, UserRound, X } from 'lucide-react';
import { api, downloadCsv } from '../api';
import { useAsyncData, useDocumentTitle } from '../hooks';
import type { BotSummary, ConversationDetail, ConversationMessage, ConversationSummary } from '../types';
import { copyText, cx, dateQuery, formatCurrency, formatDate, formatMs, formatNumber, formatRelative, formatTokens, hostname, localDateInput, rangeDates, statusLabel } from '../utils';
import { ActionMenu, Badge, Button, ConfirmDialog, EmptyState, ErrorBlock, Field, IconButton, Modal, PageHeader, SkeletonRows, StatusBadge, useToast } from '../ui';
import { Markdown } from '../Markdown';

const statuses = [{ value: 'open', label: 'Đang mở' }, { value: 'needs_support', label: 'Cần hỗ trợ' }, { value: 'closed', label: 'Đã đóng' }];

export function Conversations({ fixedBotId }: { fixedBotId?: string }) {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  useDocumentTitle(fixedBotId ? 'Hội thoại chatbot' : 'Hội thoại');
  const [searchText, setSearchText] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [botFilter, setBotFilter] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('conversation'));
  const [showSide, setShowSide] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [faqTarget, setFaqTarget] = useState<ConversationMessage | null>(null);
  const [faqAnswer, setFaqAnswer] = useState('');
  const [faqSaving, setFaqSaving] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);
  const autoSelectedFor = useRef('');
  const pageSize = 25;
  const botsState = useAsyncData(() => fixedBotId ? Promise.resolve({ bots: [] as BotSummary[] }) : api<{ bots: BotSummary[] }>('/api/bots'), [fixedBotId]);

  useEffect(() => { const timer = window.setTimeout(() => { setAppliedSearch(searchText.trim()); setPage(1); }, 350); return () => window.clearTimeout(timer); }, [searchText]);
  useEffect(() => { setPage(1); }, [status, botFilter, from, to]);
  const activeBot = fixedBotId || botFilter;
  const query = useMemo(() => {
    const q = dateQuery(from, to);
    if (activeBot) q.set('botId', activeBot);
    if (status) q.set('status', status);
    if (appliedSearch) q.set('search', appliedSearch);
    q.set('page', String(page)); q.set('pageSize', String(pageSize));
    return q;
  }, [activeBot, status, appliedSearch, from, to, page]);
  const queryKey = query.toString();
  const listState = useAsyncData(() => api<{ conversations: ConversationSummary[]; pagination: { page: number; total: number; totalPages: number } }>(`/api/conversations?${queryKey}`), [queryKey]);
  const list = listState.data?.conversations || [];
  const pagination = listState.data?.pagination;
  const detailState = useAsyncData(() => selectedId ? api<{ conversation: ConversationDetail }>(`/api/conversations/${selectedId}`) : Promise.resolve(null), [selectedId]);
  const detail = detailState.data?.conversation || null;
  const filterKey = `${activeBot}|${status}|${appliedSearch}|${from}|${to}|${page}`;

  const selectConversation = (id: string | null) => {
    setSelectedId(id); setShowSide(false);
    setSearchParams(prev => { const next = new URLSearchParams(prev); if (id) next.set('conversation', id); else next.delete('conversation'); return next; }, { replace: true });
  };
  useEffect(() => {
    const fromUrl = searchParams.get('conversation');
    if (fromUrl && fromUrl !== selectedId) setSelectedId(fromUrl);
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!listState.data || autoSelectedFor.current === filterKey) return;
    autoSelectedFor.current = filterKey;
    if (!list.length) { if (selectedId) selectConversation(null); return; }
    const urlConversation = searchParams.get('conversation');
    if (selectedId && list.some(item => item.id === selectedId)) return;
    if (urlConversation && selectedId === urlConversation && !list.some(item => item.id === urlConversation)) return;
    selectConversation(list[0].id);
  }, [listState.data, filterKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const el = threadRef.current; if (el) el.scrollTop = el.scrollHeight; }, [detail?.id, detail?.messages.length]);
  const clearFilters = () => { setSearchText(''); setAppliedSearch(''); setStatus(''); setBotFilter(''); setFrom(''); setTo(''); setPage(1); };
  const hasFilters = Boolean(searchText || status || botFilter || from || to);
  const refresh = () => { listState.reload(true); if (selectedId) detailState.reload(true); if (!fixedBotId) botsState.reload(true); };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const q = dateQuery(from, to); q.set('botId', activeBot || ''); if (status) q.set('status', status); if (appliedSearch) q.set('search', appliedSearch);
      if (!activeBot) q.delete('botId');
      await downloadCsv(`/api/conversations/export.csv?${q.toString()}`, `chat-studio-hoi-thoai-${localDateInput()}.csv`);
      toast.success('Đã xuất lịch sử hội thoại ra CSV.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xuất CSV.'); }
    finally { setExporting(false); }
  };
  const changeStatus = async (next: string) => {
    if (!detail) return;
    setStatusSaving(true);
    try {
      const data = await api<{ conversation: ConversationDetail }>(`/api/conversations/${detail.id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
      detailState.setData({ conversation: data.conversation });
      await listState.reload(true);
      toast.success(`Đã chuyển trạng thái sang “${statusLabel(next)}”.`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể cập nhật trạng thái.'); }
    finally { setStatusSaving(false); }
  };
  const deleteConversation = async () => {
    if (!detail) return;
    setDeleting(true);
    try { await api(`/api/conversations/${detail.id}`, { method: 'DELETE' }); toast.success('Đã xóa cuộc hội thoại.'); setDeleteOpen(false); selectConversation(null); await listState.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xóa hội thoại.'); }
    finally { setDeleting(false); }
  };
  const openFaq = (message: ConversationMessage) => { setFaqTarget(message); setFaqAnswer(''); };
  const saveFaq = async () => {
    if (!detail || !faqTarget?.parentMessageId) return;
    if (faqAnswer.trim().length < 2) { toast.error('Vui lòng nhập câu trả lời cho FAQ.'); return; }
    setFaqSaving(true);
    try {
      await api(`/api/bots/${detail.botId}/knowledge/faq-from-message`, { method: 'POST', body: JSON.stringify({ messageId: faqTarget.parentMessageId, answer: faqAnswer.trim() }) });
      toast.success('Đã tạo FAQ chính thức và bắt đầu lập chỉ mục. Chatbot sẽ dùng câu trả lời sau khi tác vụ hoàn tất.');
      setFaqTarget(null); setFaqAnswer('');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể tạo FAQ.'); }
    finally { setFaqSaving(false); }
  };
  const parentQuestion = (message: ConversationMessage) => detail?.messages.find(item => item.id === message.parentMessageId)?.content || 'Câu hỏi từ hội thoại';
  const uniqueSources = useMemo(() => {
    if (!detail) return [];
    const map = new Map<string, { title: string; url: string; official?: boolean }>();
    for (const message of detail.messages) for (const source of message.sources || []) { const key = `${source.title}|${source.url || ''}`; if (!map.has(key)) map.set(key, { title: source.title, url: source.url || '', official: source.official }); }
    return [...map.values()];
  }, [detail]);
  const reportedModels = useMemo(() => [...new Set((detail?.messages || [])
    .filter(message => message.role === 'assistant' && (message.model || message.reportedModel))
    .map(message => `${message.model || '—'}${message.reportedModel ? ` → provider báo: ${message.reportedModel}` : ' → provider không báo tên model'}`))], [detail]);
  const contactEvents = useMemo(() => (detail?.events || []).filter(event => event.type === 'contact_click'), [detail]);
  const statusMenu = statuses.map(item => ({ label: item.label, onClick: () => changeStatus(item.value) }));

  return (
    <>
      <PageHeader title={fixedBotId ? 'Hội thoại' : 'Hội thoại'} description={fixedBotId ? 'Hộp thư hội thoại của chatbot này. Tìm kiếm, lọc, đánh giá chất trả lời và bổ sung FAQ từ câu hỏi chưa được giải đáp.' : 'Hộp thư hội thoại của tất cả chatbot. Dữ liệu được tách theo từng chatbot và chỉ tính hội thoại thật từ widget.'} actions={<><Button variant="secondary" icon={RefreshCw} onClick={refresh} loading={listState.loading}>Làm mới</Button><Button variant="secondary" icon={Download} onClick={exportCsv} loading={exporting}>Xuất CSV</Button></>} />
      <div className="panel panel-pad-sm row wrap" style={{ marginBottom: 14 }}>
        <div className="table-search" style={{ flex: '1 1 220px' }}><Search size={14} aria-hidden /><input className="input" style={{ paddingLeft: 29 }} placeholder="Tìm theo câu hỏi, nội dung, URL hoặc mã hội thoại…" value={searchText} onChange={event => setSearchText(event.target.value)} aria-label="Tìm kiếm hội thoại" /></div>
        {!fixedBotId && <select className="select sm" style={{ width: 180 }} aria-label="Lọc theo chatbot" value={botFilter} onChange={event => setBotFilter(event.target.value)}><option value="">Tất cả chatbot</option>{(botsState.data?.bots || []).map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}</select>}
        <select className="select sm" style={{ width: 150 }} aria-label="Lọc theo trạng thái" value={status} onChange={event => setStatus(event.target.value)}><option value="">Mọi trạng thái</option>{statuses.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
        <input className="input sm" style={{ width: 132 }} type="date" aria-label="Từ ngày" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)} />
        <span className="muted small">→</span>
        <input className="input sm" style={{ width: 132 }} type="date" aria-label="Đến ngày" value={to} min={from || undefined} onChange={event => setTo(event.target.value)} />
        {hasFilters && <Button variant="ghost" size="sm" icon={X} onClick={clearFilters}>Xóa lọc</Button>}
      </div>
      {listState.error && <div style={{ marginBottom: 14 }}><ErrorBlock message={listState.error.message} onRetry={() => listState.reload()} /></div>}
      <div className={cx('inbox', !fixedBotId && 'top-level', showSide && 'show-side')}>
        <section className={cx('inbox-list', selectedId && 'mobile-hidden')} aria-label="Danh sách hội thoại">
          <div className="inbox-list-head">
            <div className="row between"><span className="strong small">Hội thoại {pagination ? `· ${formatNumber(pagination.total)}` : ''}</span><span className="tiny muted-2">Sắp xếp mới nhất</span></div>
          </div>
          <div className="inbox-items">
            {listState.loading && !listState.data ? <div className="panel-pad"><SkeletonRows rows={6} height={46} /></div> : list.length === 0 ? (
              <EmptyState icon={Inbox} title="Không có hội thoại" description={hasFilters ? 'Không có hội thoại khớp bộ lọc hiện tại.' : 'Hội thoại thật từ widget sẽ xuất hiện tại đây khi khách bắt đầu trò chuyện.'} action={hasFilters ? <Button variant="secondary" size="sm" onClick={clearFilters}>Xóa bộ lọc</Button> : undefined} />
            ) : list.map(item => (
              <button key={item.id} type="button" className={cx('conversation-item', item.id === selectedId && 'active')} onClick={() => selectConversation(item.id)} aria-current={item.id === selectedId ? 'true' : undefined}>
                <div className="ci-top"><span className="ci-bot">{fixedBotId ? hostname(item.pageUrl || item.websiteUrl) : item.botName}</span><span className="ci-time" title={formatDate(item.lastMessageAt)}>{formatRelative(item.lastMessageAt)}</span></div>
                <div className="ci-preview">{item.preview || '(Chưa có nội dung)'}</div>
                <div className="ci-meta"><StatusBadge status={item.status} />{item.unansweredCount > 0 && <Badge tone="warning">Chưa đủ thông tin</Badge>}{item.rating === 1 && <ThumbsUp size={12} className="success-text" aria-label="Đánh giá tích cực" />}{item.rating === -1 && <ThumbsDown size={12} className="danger-text" aria-label="Đánh giá tiêu cực" />}<span className="tiny muted-2" style={{ marginLeft: 'auto' }}>{item.messageCount} tin nhắn</span></div>
              </button>
            ))}
          </div>
          {pagination && pagination.totalPages > 1 && <div className="table-footer" style={{ padding: '8px 10px' }}><span>{page}/{pagination.totalPages}</span><div className="pagination"><button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)} aria-label="Trang trước"><ChevronLeft size={14} /></button><button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage(p => p + 1)} aria-label="Trang sau"><ChevronRight size={14} /></button></div></div>}
        </section>
        <section className={cx('inbox-thread', !selectedId && 'mobile-hidden')} aria-label="Nội dung hội thoại">
          {!selectedId ? <div className="inbox-empty"><EmptyState icon={MessageSquare} title="Chọn một hội thoại" description="Chọn hội thoại ở cột bên trái để xem nội dung, nguồn kiến thức và trạng thái hỗ trợ." /></div> : detailState.loading && !detail ? <div className="page-loading" style={{ flex: 1 }}><span className="spinner" />Đang tải hội thoại…</div> : detailState.error ? <div style={{ padding: 14 }}><ErrorBlock message={detailState.error.message} onRetry={() => detailState.reload()} /></div> : detail ? (
            <>
              <div className="thread-head">
                <div className="row" style={{ minWidth: 0, gap: 8 }}><IconButton icon={ArrowLeft} label="Quay lại danh sách" className="mobile-only" onClick={() => selectConversation(null)} /><div style={{ minWidth: 0 }}><div className="row" style={{ gap: 6 }}><span className="strong" style={{ fontSize: 13 }}>{detail.botName}</span><StatusBadge status={detail.status} /></div><div className="tiny muted-2 truncate" style={{ marginTop: 2 }}>#{detail.id.slice(0, 8)} · {formatDate(detail.startedAt)} · {detail.pageUrl ? hostname(detail.pageUrl) : '—'}</div></div></div>
                <div className="row" style={{ flexShrink: 0, gap: 4 }}><ActionMenu align="right" items={[{ label: 'Đang mở', onClick: () => changeStatus('open') }, { label: 'Cần hỗ trợ', onClick: () => changeStatus('needs_support') }, { label: 'Đã đóng', onClick: () => changeStatus('closed') }, { divider: true }, { label: 'Xóa hội thoại', icon: Trash2, danger: true, onClick: () => setDeleteOpen(true) }]} /><Button variant="ghost" size="sm" icon={PanelRight} className="inbox-side-toggle" onClick={() => setShowSide(v => !v)}>Thông tin</Button></div>
              </div>
              <div className="thread-scroll" ref={threadRef}>
                {detail.messages.map((message, index) => {
                  const previous = detail.messages[index - 1]; const sameDay = previous && formatDate(previous.createdAt, false) === formatDate(message.createdAt, false);
                  return <div key={message.id}>
                    {(!previous || !sameDay) && <div className="thread-day">{formatDate(message.createdAt, false)}</div>}
                    {message.role === 'user' ? (
                      <div className="msg-row user"><span className="msg-avatar" aria-hidden><UserRound size={12} /></span><div style={{ minWidth: 0 }}><div className="msg-bubble">{message.content}</div><div className="msg-meta"><span>{formatDate(message.createdAt)}</span></div></div></div>
                    ) : (
                      <div className="msg-row"><span className="msg-avatar" aria-hidden>AI</span><div style={{ minWidth: 0 }}>
                        {message.errorCode ? <div className="msg-error"><div className="row" style={{ gap: 5 }}><AlertCircle size={14} aria-hidden /><strong>{message.errorCode}</strong></div><div style={{ marginTop: 4 }}>{message.errorMessage}</div><div className="tiny muted" style={{ marginTop: 5 }}>Không có phản hồi từ AI · {formatDate(message.createdAt)}</div></div> : <div className="msg-bubble"><Markdown text={message.content} /></div>}
                        {message.unanswered && message.parentMessageId && <div className="row wrap" style={{ marginTop: 6 }}><Badge tone="warning">Chưa đủ thông tin</Badge><Button variant="secondary" size="xs" icon={PlusCircle} onClick={() => openFaq(message)}>Tạo FAQ từ câu hỏi này</Button></div>}
                        {message.sources?.length > 0 && <div className="msg-sources">{message.sources.slice(0, 5).map((source, i) => source.url ? <a key={`${source.id}-${i}`} className="msg-source-link" href={source.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={11} aria-hidden />{source.title}</a> : <span key={`${source.id}-${i}`} className="row small muted" style={{ gap: 4 }}><ExternalLink size={11} />{source.title}</span>)}</div>}
                        <div className="msg-meta">{message.cacheHit && <Badge tone="success">Trúng cache AI</Badge>}{!message.cacheHit && message.reportedModel && <span title={`Tên model gửi provider: ${message.model || '—'}`}>· provider báo {message.reportedModel}</span>}{message.feedback?.rating === 1 && <span className="row success-text" style={{ gap: 3 }}><ThumbsUp size={11} />Khách thích</span>}{message.feedback?.rating === -1 && <span className="row danger-text" style={{ gap: 3 }}><ThumbsDown size={11} />Khách không thích</span>}{message.latencyMs !== null && message.latencyMs !== undefined && <span>{formatMs(message.latencyMs)}</span>}{message.outputTokens !== null && message.outputTokens !== undefined && <span>· {formatTokens(message.outputTokens)} token ra</span>}<span>· {formatDate(message.createdAt)}</span></div>
                      </div></div>
                    )}
                  </div>;
                })}
              </div>
              <div className="thread-foot-note">Tin nhắn chỉ đọc · {formatNumber(detail.messageCount)} tin nhắn · Cập nhật {formatRelative(detail.lastMessageAt)}</div>
            </>
          ) : null}
        </section>
        <aside className="inbox-side" aria-label="Thông tin hội thoại">
          {detail ? <>
            <div className="side-section"><div className="row between"><div className="side-title" style={{ marginBottom: 0 }}>Trạng thái hỗ trợ</div><IconButton icon={X} label="Đóng bảng thông tin" className="mobile-only" size="sm" onClick={() => setShowSide(false)} /></div><select className="select sm" style={{ marginTop: 8 }} value={detail.status} disabled={statusSaving || detail.status === undefined} onChange={event => changeStatus(event.target.value)} aria-label="Cập nhật trạng thái hội thoại">{statuses.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select><div className="hint">Đánh giá tiêu cực từ khách tự động chuyển hội thoại sang “Cần hỗ trợ”.</div></div>
            <div className="side-section"><div className="side-title">Thông tin hội thoại</div><dl className="kv"><dt>Mã hội thoại</dt><dd><button type="button" className="text-link tiny mono" onClick={async () => { await copyText(detail.id); toast.success('Đã sao chép mã hội thoại.'); }} title="Sao chép mã đầy đủ">{detail.id.slice(0, 8)}…</button></dd></dl><dl className="kv"><dt>Chatbot</dt><dd>{detail.botName}</dd></dl><dl className="kv"><dt>Bắt đầu</dt><dd>{formatDate(detail.startedAt)}</dd></dl><dl className="kv"><dt>Tin nhắn</dt><dd>{formatNumber(detail.messageCount)}</dd></dl><dl className="kv"><dt>Đánh giá</dt><dd>{detail.rating === 1 ? <span className="row success-text" style={{ gap: 4 }}><ThumbsUp size={12} />Tích cực</span> : detail.rating === -1 ? <span className="row danger-text" style={{ gap: 4 }}><ThumbsDown size={12} />Tiêu cực</span> : 'Chưa có'}</dd></dl><dl className="kv"><dt>Khách</dt><dd><code>{detail.visitorId ? `${detail.visitorId.slice(0, 10)}…` : 'Ẩn danh'}</code></dd></dl></div>
            <div className="side-section"><div className="side-title">Trang phát sinh</div>{detail.pageUrl ? <a href={detail.pageUrl} target="_blank" rel="noopener noreferrer" className="small accent-text break">{detail.pageUrl}</a> : <span className="small muted">Không có URL hợp lệ được gửi kèm.</span>}<div className="tiny muted" style={{ marginTop: 4 }}>Domain: {detail.websiteUrl || '—'}</div></div>
            <div className="side-section"><div className="side-title">Sử dụng AI</div><dl className="kv"><dt>Token vào / ra</dt><dd>{formatTokens(detail.usage.inputTokens)} / {formatTokens(detail.usage.outputTokens)}</dd></dl><dl className="kv"><dt>Token đọc từ prompt cache</dt><dd>{formatTokens(detail.usage.cachedInputTokens)}</dd></dl><dl className="kv"><dt>Lượt trúng cache câu trả lời</dt><dd>{formatNumber(detail.usage.answerCacheHits)}</dd></dl><dl className="kv"><dt>Chi phí ước tính</dt><dd>{formatCurrency(detail.usage.costUsd)}</dd></dl><dl className="kv"><dt>Model gửi / provider báo</dt><dd className="small">{reportedModels.length ? reportedModels.map(item => <div key={item}>{item}</div>) : '—'}</dd></dl><dl className="kv"><dt>Lỗi trong hội thoại</dt><dd>{formatNumber(detail.usage.errors)}</dd></dl><div className="hint">Lượt trúng cache câu trả lời không gọi provider và có chi phí 0. Prompt cache chỉ giảm giá token đầu vào theo bảng giá; xem chi tiết trong tab Cache AI.</div></div>
            <div className="side-section"><div className="side-title">Nguồn kiến thức đã dùng</div>{uniqueSources.length ? uniqueSources.slice(0, 8).map((source, index) => <div key={`${source.title}-${index}`} className="small" style={{ marginBottom: 6 }}>{source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer" className="row accent-text" style={{ gap: 4, alignItems: 'flex-start' }}><ExternalLink size={11} style={{ marginTop: 3 }} /><span className="break">{source.title}</span></a> : <span>{source.title}</span>}{source.official && <Badge tone="success" style={{ marginLeft: 15, marginTop: 3 }}>Chính thức</Badge>}</div>) : <div className="small muted">Chưa có nguồn nào được truy xuất.</div>}</div>
            <div className="side-section"><div className="side-title">Lượt bấm kênh liên hệ</div>{contactEvents.length ? contactEvents.map((event, index) => <div key={index} className="row between small" style={{ marginBottom: 4 }}><span>{event.metadata?.label || event.metadata?.channel || 'Liên hệ'}</span><span className="muted tiny">{formatDate(event.createdAt)}</span></div>) : <div className="small muted">Chưa có lượt bấm kênh liên hệ nào.</div>}</div>
            <div className="side-section"><Button variant="danger" size="sm" icon={Trash2} onClick={() => setDeleteOpen(true)} className="btn-block">Xóa hội thoại</Button></div>
          </> : <div className="inspector-empty">Chọn một hội thoại để xem thông tin chi tiết.</div>}
        </aside>
      </div>
      <ConfirmDialog open={deleteOpen} onClose={() => !deleting && setDeleteOpen(false)} title="Xóa cuộc hội thoại?" description="Toàn bộ tin nhắn và đánh giá của hội thoại này sẽ bị xóa vĩnh viễn. Số liệu sử dụng AI đã ghi nhận vẫn được giữ để đối soát chi phí." confirmLabel="Xóa vĩnh viễn" danger loading={deleting} onConfirm={deleteConversation} />
      <Modal open={!!faqTarget} onClose={() => !faqSaving && setFaqTarget(null)} title="Tạo FAQ từ câu hỏi chưa được giải đáp" description="Câu trả lời này sẽ trở thành kiến thức chính thức của chatbot và được dùng ở các câu hỏi tương tự." footer={<><Button variant="secondary" disabled={faqSaving} onClick={() => setFaqTarget(null)}>Hủy</Button><Button variant="primary" loading={faqSaving} onClick={saveFaq}>Lưu FAQ & lập chỉ mục</Button></>}>
        {faqTarget && <div className="stack"><Field label="Câu hỏi của khách"><textarea className="textarea" readOnly value={parentQuestion(faqTarget)} /></Field><Field label="Câu trả lời chính thức" htmlFor="faq-answer" hint="Viết câu trả lời đầy đủ, rõ ràng. FAQ mới được đánh dấu là nguồn chính thức và tự động lập chỉ mục trong nền."><textarea id="faq-answer" className="textarea tall" value={faqAnswer} onChange={event => setFaqAnswer(event.target.value)} placeholder="Nhập câu trả lời đúng theo chính sách của doanh nghiệp…" autoFocus /></Field><div className="notice info">Sau khi lưu, tác vụ lập chỉ mục chạy nền. Nếu tác vụ lỗi, phiên bản kiến thức trước vẫn tiếp tục phục vụ khách.</div></div>}
      </Modal>
    </>
  );
}

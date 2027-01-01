import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Clock3, Database, ExternalLink, Eye, FilePenLine, FileText, Globe2, Link2, ListChecks, Loader2, MessagesSquare, Network, Plus, RefreshCw, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import { api, apiUpload } from '../../api';
import { useAsyncData, useDocumentTitle, useInterval } from '../../hooks';
import type { BotDetail, IndexingJob, KnowledgeSource, KnowledgeSummary } from '../../types';
import { cx, formatDate, formatNumber, shorten, statusLabel } from '../../utils';
import { Badge, Button, ConfirmDialog, Drawer, EmptyState, ErrorBlock, Field, IconButton, PageHeader, SkeletonRows, StatusBadge, Switch, useToast } from '../../ui';
import { useBot } from '../../components/BotLayout';

type SourceType = KnowledgeSource['type'];
const sourceTypes: { value: SourceType; label: string; description: string; icon: typeof Globe2 }[] = [
  { value: 'crawl', label: 'Website Crawl', description: 'Đọc các trang cùng domain theo độ sâu', icon: Globe2 },
  { value: 'urls', label: 'URL cụ thể', description: 'Danh sách URL công khai chỉ định', icon: Link2 },
  { value: 'sitemap', label: 'Sitemap', description: 'Đọc các URL từ sitemap.xml', icon: Network },
  { value: 'file', label: 'Tệp tài liệu', description: 'PDF, DOCX, XLSX, TXT, CSV, Markdown', icon: FileText },
  { value: 'text', label: 'Nội dung nhập tay', description: 'Chính sách, mô tả, FAQ dạng văn bản', icon: FilePenLine },
  { value: 'faq', label: 'FAQ', description: 'Từng cặp câu hỏi và câu trả lời', icon: MessagesSquare }
];
const sourceIcon = (type: SourceType) => sourceTypes.find(item => item.value === type)?.icon || FileText;
const sourceLabel = (type: SourceType) => sourceTypes.find(item => item.value === type)?.label || type;
const DEFAULT_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
const DEFAULT_UPLOAD_MAX_FILES = 20;
const fileSizeLabel = (bytes: number) => bytes >= 1024 * 1024
  ? `${(bytes / 1024 / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`
  : `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('vi-VN')} KB`;
const fileFingerprint = (file: File) => `${file.name}\u0000${file.size}\u0000${file.lastModified}`;
type KnowledgePageData = {
  sources: KnowledgeSource[]; summary: KnowledgeSummary; jobs: IndexingJob[]; activeJob: IndexingJob | null;
  limits?: { uploadMaxBytes: number; uploadMaxFiles: number };
};

interface EditorState {
  id?: string; type: SourceType; name: string; isOfficial: boolean;
  startUrl: string; maxPages: number; maxDepth: number; respectRobots: boolean;
  urlsText: string; sitemapUrl: string; maxUrls: number;
  title: string; content: string; faq: { question: string; answer: string }[];
  fileName: string;
}

function newEditor(type: SourceType = 'text'): EditorState {
  return { type, name: '', isOfficial: false, startUrl: '', maxPages: 25, maxDepth: 2, respectRobots: true, urlsText: '', sitemapUrl: '', maxUrls: 50, title: '', content: '', faq: [{ question: '', answer: '' }], fileName: '' };
}

function editorFromSource(source: KnowledgeSource): EditorState {
  const c = source.config || {}; const base = newEditor(source.type);
  return {
    ...base, id: source.id, name: source.name, isOfficial: source.isOfficial,
    startUrl: c.startUrl || '', maxPages: Number(c.maxPages) || 25, maxDepth: Number(c.maxDepth) || 2, respectRobots: c.respectRobots !== false,
    urlsText: Array.isArray(c.urls) ? c.urls.join('\n') : '', sitemapUrl: c.sitemapUrl || '', maxUrls: Number(c.maxUrls) || 50,
    title: c.title || '', content: c.content || '', faq: Array.isArray(c.items) && c.items.length ? c.items.map((i: any) => ({ question: i.question || '', answer: i.answer || '' })) : [{ question: '', answer: '' }],
    fileName: c.fileName || ''
  };
}

function configSummary(source: KnowledgeSource) {
  const c = source.config || {};
  if (source.type === 'crawl') return `Tối đa ${c.maxPages || 25} trang · độ sâu ${c.maxDepth ?? 2}`;
  if (source.type === 'urls') return `${(c.urls || []).length} URL cụ thể`;
  if (source.type === 'sitemap') return `Tối đa ${c.maxUrls || 50} URL`;
  if (source.type === 'text') return `${formatNumber((c.content || '').length)} ký tự`;
  if (source.type === 'faq') return `${(c.items || []).length} cặp hỏi đáp`;
  if (source.type === 'file') return c.fileName || source.name;
  return '';
}

export function Knowledge() {
  const { bot } = useBot();
  useDocumentTitle(`${bot.name} · Knowledge Base`);
  const toast = useToast();
  const state = useAsyncData(() => api<KnowledgePageData>(`/api/bots/${bot.id}/knowledge`), [bot.id]);
  const sources = state.data?.sources || [];
  const summary = state.data?.summary;
  const activeJob = state.data?.activeJob;
  const uploadMaxBytes = state.data?.limits?.uploadMaxBytes || DEFAULT_UPLOAD_MAX_BYTES;
  const uploadMaxFiles = state.data?.limits?.uploadMaxFiles || DEFAULT_UPLOAD_MAX_FILES;
  useInterval(() => { state.reload(true); }, activeJob && (activeJob.status === 'queued' || activeJob.status === 'running') ? 1400 : null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [editingFiles, setEditingFiles] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number; fileName: string } | null>(null);
  const [editorError, setEditorError] = useState('');
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<{ source: KnowledgeSource; docs: { title: string; url: string; text: string }[]; totalDocuments: number; totalCharacters: number; truncated: boolean } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeSource | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<{ id: string; sourceId: string | null; sourceName: string; title: string; url: string; snippet: string; official: boolean; score: number }[] | null>(null);
  const [searching, setSearching] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const updateEditor = (patch: Partial<EditorState>) => setEditor(prev => prev ? { ...prev, ...patch } : prev);
  const openNew = (type: SourceType = 'crawl') => { setEditor(newEditor(type)); setEditingFiles([]); setEditorError(''); setUploadProgress(null); };
  const openEdit = (source: KnowledgeSource) => { setEditor(editorFromSource(source)); setEditingFiles([]); setEditorError(''); setUploadProgress(null); };
  const closeEditor = () => { if (!saving) { setEditor(null); setEditingFiles([]); setEditorError(''); setUploadProgress(null); } };
  const addSelectedFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files || []);
    event.target.value = '';
    if (!chosen.length) return;
    const existing = new Set(editingFiles.map(fileFingerprint));
    const additions = chosen.filter(file => !existing.has(fileFingerprint(file)));
    if (!additions.length) { setEditorError('Các tệp vừa chọn đã có trong danh sách chờ tải lên.'); return; }
    const next = [...editingFiles, ...additions];
    if (next.length > uploadMaxFiles) {
      setEditorError(`Mỗi lần chỉ có thể chọn tối đa ${uploadMaxFiles} tệp. Hiện đã chọn ${editingFiles.length}, không thêm ${next.length - editingFiles.length} tệp mới. Hãy bỏ bớt rồi chọn lại.`);
      return;
    }
    const tooLarge = next.filter(file => file.size > uploadMaxBytes);
    setEditingFiles(next);
    setEditorError(tooLarge.length ? `${tooLarge.length} tệp vượt quá giới hạn ${fileSizeLabel(uploadMaxBytes)} mỗi tệp; hãy bỏ các tệp quá lớn trước khi tải lên.` : '');
  };
  const removeSelectedFile = (index: number) => {
    setEditingFiles(prev => prev.filter((_, i) => i !== index));
    setEditorError('');
  };

  const saveSource = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!editor) return;
    setEditorError('');
    const isNewFileUpload = editor.type === 'file' && !editor.id;
    if (isNewFileUpload) {
      if (!editingFiles.length) { setEditorError('Hãy chọn ít nhất một tệp tài liệu cần tải lên.'); return; }
      if (editingFiles.length > uploadMaxFiles) { setEditorError(`Mỗi lần chỉ có thể tải lên tối đa ${uploadMaxFiles} tệp. Hãy bỏ bớt tệp rồi thử lại.`); return; }
      const tooLarge = editingFiles.filter(file => file.size > uploadMaxBytes);
      if (tooLarge.length) {
        setEditorError(`${tooLarge.length > 1 ? `${tooLarge.length} tệp` : `Tệp “${tooLarge[0].name}”`} vượt quá giới hạn ${fileSizeLabel(uploadMaxBytes)} mỗi tệp. Hãy bỏ bớt hoặc nén/chia nhỏ tệp rồi thử lại.`);
        return;
      }
    }
    setSaving(true);
    try {
      if (isNewFileUpload) {
        const files = editingFiles;
        const failures: { file: File; message: string }[] = [];
        let uploadedCount = 0;
        // Upload lần lượt để mỗi tệp chỉ chiếm một vùng đệm và không làm tăng đột biến RAM máy chủ.
        for (let index = 0; index < files.length; index++) {
          const file = files[index];
          setUploadProgress({ done: index, total: files.length, fileName: file.name });
          try {
            await apiUpload<{ source: KnowledgeSource; job: IndexingJob }>(`/api/bots/${bot.id}/knowledge/upload?isOfficial=${editor.isOfficial ? '1' : '0'}`, file, { 'Content-Type': 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name), 'x-file-type': file.type || 'application/octet-stream' });
            uploadedCount++;
          } catch (error) {
            failures.push({ file, message: error instanceof Error ? error.message : 'Không thể tải lên tệp.' });
          }
        }
        if (uploadedCount) await state.reload(true);
        if (failures.length) {
          setEditingFiles(failures.map(item => item.file));
          setEditorError(`Đã tải lên ${uploadedCount}/${files.length} tệp. ${failures.map(item => `“${item.file.name}”: ${item.message}`).join('; ')}${uploadedCount ? ' Các tệp lỗi vẫn được giữ để bạn thử lại.' : ''}`);
          if (uploadedCount) toast.info(`Đã tải lên ${uploadedCount} tệp; ${failures.length} tệp lỗi còn lại có thể thử lại.`);
          return;
        }
        toast.success(files.length === 1
          ? `Đã tải lên “${files[0].name}”. Đang trích xuất và lập chỉ mục.`
          : `Đã tải lên ${files.length} tệp. Mỗi tệp là một nguồn riêng và đang được trích xuất, lập chỉ mục trong nền.`);
        setEditor(null); setEditingFiles([]);
      } else {
        let config: any = {};
        if (editor.type === 'crawl') config = { startUrl: editor.startUrl.trim() || undefined, maxPages: editor.maxPages, maxDepth: editor.maxDepth, respectRobots: editor.respectRobots };
        else if (editor.type === 'urls') config = { urls: editor.urlsText.split(/\r?\n/).map(v => v.trim()).filter(Boolean) };
        else if (editor.type === 'sitemap') config = { sitemapUrl: editor.sitemapUrl.trim() || undefined, maxUrls: editor.maxUrls };
        else if (editor.type === 'text') config = { title: editor.title.trim(), content: editor.content };
        else if (editor.type === 'faq') config = { items: editor.faq };
        else if (editor.type === 'file') config = undefined;
        const body: any = { name: editor.name.trim() || undefined, isOfficial: editor.isOfficial };
        if (config !== undefined) body.config = config;
        if (editor.id) await api(`/api/bots/${bot.id}/knowledge/sources/${editor.id}`, { method: 'PATCH', body: JSON.stringify(body) });
        else await api(`/api/bots/${bot.id}/knowledge/sources`, { method: 'POST', body: JSON.stringify({ ...body, type: editor.type }) });
        toast.success(editor.id ? 'Đã cập nhật nguồn. Tác vụ lập chỉ mục mới đang được xếp hàng.' : 'Đã thêm nguồn. Đang trích xuất và lập chỉ mục trong nền.');
        setEditor(null); setEditingFiles([]);
        await state.reload(true);
      }
    } catch (error) { setEditorError(error instanceof Error ? error.message : 'Không thể lưu nguồn kiến thức.'); }
    finally { setSaving(false); setUploadProgress(null); }
  };
  const toggleSource = async (source: KnowledgeSource) => {
    setBusyId(source.id);
    try { await api(`/api/bots/${bot.id}/knowledge/sources/${source.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !source.enabled }) }); toast.success(source.enabled ? 'Đã tắt nguồn. Chỉ mục đang hoạt động sẽ được cập nhật.' : 'Đã bật nguồn. Đang lập chỉ mục lại.'); await state.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể đổi trạng thái nguồn.'); }
    finally { setBusyId(null); }
  };
  const reindexSource = async (source: KnowledgeSource) => {
    setBusyId(source.id);
    try { await api(`/api/bots/${bot.id}/knowledge/reindex`, { method: 'POST', body: JSON.stringify({ sourceId: source.id }) }); toast.success(source.type === 'file' ? 'Đã xếp hàng lập chỉ mục lại nguồn.' : 'Đã xếp hàng đọc lại và lập chỉ mục nguồn.'); await state.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể lập chỉ mục nguồn.'); }
    finally { setBusyId(null); }
  };
  const reindexAll = async () => {
    try { await api(`/api/bots/${bot.id}/knowledge/reindex`, { method: 'POST', body: JSON.stringify({}) }); toast.success('Đã bắt đầu lập chỉ mục toàn bộ Knowledge Base trong nền.'); await state.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể lập chỉ mục.'); }
  };
  const openPreview = async (source: KnowledgeSource) => {
    setPreviewLoading(true); setPreview(null);
    try { const data = await api<typeof preview>(`/api/bots/${bot.id}/knowledge/sources/${source.id}`); setPreview(data); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không tải được nội dung đã trích xuất.'); }
    finally { setPreviewLoading(false); }
  };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try { await api(`/api/bots/${bot.id}/knowledge/sources/${deleteTarget.id}`, { method: 'DELETE' }); toast.success('Đã xóa nguồn kiến thức.'); setDeleteTarget(null); await state.reload(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xóa nguồn.'); }
    finally { setDeleting(false); }
  };
  const submitSearch = async (event?: FormEvent) => {
    event?.preventDefault();
    const q = searchTerm.trim(); if (!q) { setSearchResults(null); return; }
    setSearching(true);
    try { const data = await api<{ results: any[] }>(`/api/bots/${bot.id}/knowledge/search?q=${encodeURIComponent(q)}`); setSearchResults(data.results); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể tìm kiếm kiến thức.'); }
    finally { setSearching(false); }
  };
  useEffect(() => { setSearchTerm(''); setSearchResults(null); }, [bot.id]);

  const stats = summary;
  return (
    <>
      <PageHeader title="Knowledge Base" description={`Nguồn kiến thức và chỉ mục RAG riêng của ${bot.name}. Không có dữ liệu nào được dùng chung với chatbot khác.`} actions={<><Button variant="secondary" icon={RefreshCw} loading={state.loading} onClick={() => state.reload()}>Làm mới</Button><Button variant="primary" icon={Plus} onClick={() => openNew('crawl')}>Thêm nguồn dữ liệu</Button></>} />
      <div className="metrics-strip cols-4">
        <div className="metric"><div className="metric-label">Nguồn dữ liệu</div><div className="metric-value">{stats ? formatNumber(stats.sourceCount) : '—'}</div><div className="metric-sub">{stats ? `${stats.enabledCount} đang bật · ${stats.failedCount} lỗi` : 'Đang tải…'}</div></div>
        <div className="metric"><div className="metric-label">Đoạn đã lập chỉ mục</div><div className="metric-value">{stats ? formatNumber(stats.chunkCount) : '—'}</div><div className="metric-sub">Chỉ tính phiên bản đang hoạt động</div></div>
        <div className="metric"><div className="metric-label">Trạng thái Knowledge Base</div><div className="metric-value" style={{ fontSize: 17, marginTop: 10 }}>{stats ? <StatusBadge status={stats.status} /> : '—'}</div><div className="metric-sub">Phiên bản cũ được giữ khi lỗi</div></div>
        <div className="metric"><div className="metric-label">Tác vụ gần nhất</div><div className="metric-value">{activeJob ? `${activeJob.progress}%` : stats?.failedCount ? 'Có lỗi' : 'Ổn định'}</div><div className="metric-sub">{activeJob ? `${statusLabel(activeJob.status)} · ${activeJob.processed}/${activeJob.total}` : 'Không có tác vụ đang chạy'}</div></div>
      </div>
      {state.error && <div style={{ marginBottom: 14 }}><ErrorBlock message={state.error.message} onRetry={() => state.reload()} /></div>}
      {activeJob && (activeJob.status === 'queued' || activeJob.status === 'running') && (
        <div className="panel panel-pad-sm" style={{ marginBottom: 14 }}>
          <div className="row between wrap" style={{ marginBottom: 8 }}><span className="row strong small"><span className="spinner" />{activeJob.status === 'queued' ? 'Đang chờ tác vụ trước hoàn tất…' : 'Đang trích xuất và lập chỉ mục trong nền'}</span><span className="small muted">{activeJob.processed}/{activeJob.total || '—'} nguồn · {activeJob.progress}%</span></div>
          <div style={{ height: 5, background: '#eef0f2', borderRadius: 3, overflow: 'hidden' }}><div style={{ height: '100%', width: `${Math.max(2, activeJob.progress)}%`, background: '#1f4ed8', borderRadius: 3, transition: 'width .3s ease' }} /></div>
          <div className="hint" style={{ marginTop: 7 }}>Chatbot vẫn đang phục vụ khách bằng phiên bản kiến thức đã publish trước đó. Bạn có thể rời trang, tác vụ tiếp tục chạy trên máy chủ.</div>
        </div>
      )}
      {!activeJob && state.data?.jobs?.[0]?.status === 'failed' && (
        <div className="notice danger" style={{ marginBottom: 14 }}><AlertCircle size={15} aria-hidden /><span className="grow"><strong>Lần lập chỉ mục gần nhất thất bại.</strong> {state.data.jobs[0].error || 'Không có mô tả lỗi.'}<br /><span className="small">Phiên bản kiến thức đang hoạt động trước đó vẫn được giữ nguyên.</span></span><Button variant="secondary" size="sm" icon={RotateCcw} onClick={reindexAll}>Thử lại toàn bộ</Button></div>
      )}
      <div className="notice info" style={{ marginBottom: 16 }}><Database size={15} aria-hidden /><span>Chỉ truy xuất các đoạn liên quan tới câu hỏi bằng tìm kiếm từ khóa tiếng Việt có dấu/không dấu; không gửi toàn bộ Knowledge Base vào LLM. Nguồn “chính thức” được ưu tiên khi xếp hạng.</span></div>
      <div className="grid-2" style={{ marginBottom: 16, alignItems: 'stretch' }}>
        <div className="panel panel-pad-sm">
          <div className="section-title" style={{ marginBottom: 6 }}>Thêm nguồn nhanh</div>
          <div className="row wrap">{sourceTypes.slice(0, 4).map(type => <button key={type.value} type="button" className="btn btn-secondary btn-sm" onClick={() => openNew(type.value)}><type.icon size={14} aria-hidden />{type.label}</button>)}<Button variant="secondary" size="sm" icon={FilePenLine} onClick={() => openNew('text')}>Nội dung</Button><Button variant="secondary" size="sm" icon={MessagesSquare} onClick={() => openNew('faq')}>FAQ</Button></div>
        </div>
        <form className="panel panel-pad-sm" onSubmit={submitSearch}>
          <label className="label" htmlFor="kb-search">Tìm kiếm trong Knowledge Base đang hoạt động</label>
          <div className="row"><div className="grow" style={{ position: 'relative' }}><Search size={14} style={{ position: 'absolute', left: 9, top: 10, color: 'var(--muted-2)' }} aria-hidden /><input id="kb-search" className="input" style={{ paddingLeft: 29 }} value={searchTerm} onChange={event => { setSearchTerm(event.target.value); if (!event.target.value) setSearchResults(null); }} placeholder="Nhập câu hỏi hoặc từ khóa, ví dụ: đổi trả" /></div><Button variant="secondary" type="submit" loading={searching} icon={Search}>Tìm</Button>{searchResults && <IconButton icon={X} label="Xóa kết quả tìm kiếm" onClick={() => { setSearchTerm(''); setSearchResults(null); }} />}</div>
        </form>
      </div>
      {searchResults && (
        <section className="panel" style={{ marginBottom: 16 }}>
          <div className="panel-head"><div><h2 className="section-title">Kết quả tìm kiếm cho “{searchTerm}”</h2><p className="section-desc">{searchResults.length} đoạn liên quan trong phiên bản đang hoạt động. Điểm càng cao càng phù hợp.</p></div><Button variant="ghost" size="sm" icon={X} onClick={() => { setSearchResults(null); setSearchTerm(''); }}>Đóng kết quả</Button></div>
          {searchResults.length === 0 ? <EmptyState icon={Search} title="Không tìm thấy nội dung phù hợp" description="Kiến thức có thể chưa được lập chỉ mục hoặc câu hỏi chưa có trong nguồn. Hãy thử từ khóa ngắn hơn." /> : <div className="panel-pad stack sm">{searchResults.map(result => <div className="inspector-source" key={result.id}><div className="row between top"><div className="row" style={{ gap: 6 }}><span className="strong small">{result.title}</span>{result.official && <Badge tone="success">Chính thức</Badge>}</div><span className="tiny muted">Điểm {result.score.toFixed(2)}</span></div><p className="small muted" style={{ margin: '5px 0 6px', lineHeight: 1.55 }}>{result.snippet}…</p><div className="row between"><span className="tiny muted-2">Nguồn: {result.sourceName}</span>{result.url && <a className="text-link tiny row" href={result.url} target="_blank" rel="noopener noreferrer" style={{ gap: 3 }}>Mở URL <ExternalLink size={11} /></a>}</div></div>)}</div>}
        </section>
      )}
      <section className="panel">
        <div className="table-toolbar">
          <div><h2 className="section-title">Nguồn dữ liệu của chatbot</h2><div className="small muted" style={{ marginTop: 2 }}>{sources.length} nguồn · {stats?.enabledCount || 0} đang bật</div></div>
          <Button variant="secondary" size="sm" icon={RotateCcw} onClick={reindexAll} disabled={!stats?.enabledCount || !!activeJob}>Re-index toàn bộ</Button>
        </div>
        {state.loading && !state.data ? <div className="panel-pad"><SkeletonRows rows={4} height={42} /></div> : sources.length === 0 ? (
          <EmptyState icon={Database} title="Knowledge Base đang trống" description="Thêm website crawl, URL, tệp tài liệu, nội dung nhập tay hoặc FAQ. Sau khi thêm, dữ liệu được trích xuất và lập chỉ mục trong nền." action={<Button variant="primary" icon={Plus} onClick={() => openNew('crawl')}>Thêm nguồn đầu tiên</Button>} />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Nguồn</th><th>Trạng thái</th><th>Chỉ mục</th><th>Cập nhật</th><th>Bật</th><th className="actions-cell">Thao tác</th></tr></thead>
              <tbody>
                {sources.map(source => { const Icon = sourceIcon(source.type); const isBusy = busyId === source.id; return (
                  <tr key={source.id}>
                    <td><div className="row top" style={{ gap: 9 }}><span className="provider-logo"><Icon size={15} strokeWidth={1.7} /></span><div style={{ minWidth: 0 }}><div className="row wrap" style={{ gap: 5 }}><span className="cell-main">{source.name}</span>{source.isOfficial && <Badge tone="success">Chính thức</Badge>}</div><div className="cell-sub">{sourceLabel(source.type)} · {configSummary(source)}</div>{source.lastError && source.status === 'failed' && <div className="tiny danger-text" style={{ marginTop: 5, maxWidth: 380 }}>{shorten(source.lastError, 160)}</div>}{source.lastWarning && <div className="tiny" style={{ marginTop: 5, maxWidth: 380, color: 'var(--warning)' }}>{shorten(source.lastWarning, 160)}</div>}</div></div></td>
                    <td><StatusBadge status={source.enabled ? source.status : 'disabled'} /></td>
                    <td><span className="strong" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatNumber(source.chunkCount)}</span><div className="cell-sub">đoạn</div></td>
                    <td><span className="small">{source.lastIndexedAt ? formatDate(source.lastIndexedAt) : 'Chưa xong'}</span>{source.lastIndexedAt && <div className="cell-sub">{formatDate(source.updatedAt, false)} cập nhật</div>}</td>
                    <td>{isBusy ? <Loader2 size={15} className="spin muted" aria-label="Đang xử lý" /> : <Switch checked={source.enabled} onChange={() => toggleSource(source)} label={`Bật nguồn ${source.name}`} />}</td>
                    <td className="actions-cell"><div className="row" style={{ justifyContent: 'flex-end', gap: 2 }}><IconButton icon={Eye} label="Xem trước nội dung đã trích xuất" onClick={() => openPreview(source)} /><IconButton icon={RotateCcw} label="Lập chỉ mục lại nguồn" onClick={() => reindexSource(source)} disabled={isBusy || !source.enabled} /><IconButton icon={FilePenLine} label="Chỉnh sửa nguồn" onClick={() => openEdit(source)} /><IconButton icon={Trash2} label="Xóa nguồn" onClick={() => setDeleteTarget(source)} /></div></td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Drawer open={!!editor} onClose={closeEditor} title={editor?.id ? 'Chỉnh sửa nguồn kiến thức' : 'Thêm nguồn kiến thức'} description={editor?.id ? 'Thay đổi nội dung sẽ tạo tác vụ lập chỉ mục mới; phiên bản cũ được giữ nếu tác vụ lỗi.' : 'Nguồn mới được xử lý trong nền, không làm gián đoạn chatbot đang hoạt động.'} wide footer={<><Button variant="secondary" disabled={saving} onClick={closeEditor}>Hủy</Button><Button variant="primary" loading={saving} onClick={() => saveSource()} icon={editor?.id ? CheckCircle2 : Plus}>{editor?.id ? 'Lưu thay đổi' : 'Thêm và lập chỉ mục'}</Button></>}>
        {editor && (
          <form className="stack" onSubmit={saveSource}>
            {editorError && <div className="error-box" role="alert">{editorError}</div>}
            {!editor.id && <Field label="Loại nguồn dữ liệu" htmlFor="source-type" hint="Sau khi lưu, loại nguồn không thể đổi; hãy xóa và tạo nguồn mới nếu cần.">
              <select id="source-type" className="select" value={editor.type} onChange={event => { const next = newEditor(event.target.value as SourceType); setEditor(prev => ({ ...next, name: prev?.name || '', isOfficial: prev?.isOfficial || false })); }}>
                {sourceTypes.map(type => <option key={type.value} value={type.value}>{type.label} — {type.description}</option>)}
              </select>
            </Field>}
            {editor.type === 'file' ? (
              <>
                {editor.id ? <div className="notice info"><FileText size={15} aria-hidden /><span>Tệp đã được trích xuất và lưu nội dung văn bản. Để thay nội dung tệp, hãy tạo nguồn tệp mới; tại đây bạn có thể đổi tên, đánh dấu chính thức hoặc bật/tắt.</span></div> : <>
                  <Field label="Tệp tài liệu" htmlFor="source-file" hint={`Hỗ trợ PDF, DOCX, XLSX, TXT, CSV, Markdown. Tối đa ${fileSizeLabel(uploadMaxBytes)} mỗi tệp; có thể chọn tối đa ${uploadMaxFiles} tệp trong một lượt. Nội dung được đọc trong tiến trình riêng, giới hạn tài nguyên.`}>
                    <input ref={fileInputRef} id="source-file" type="file" className="input" style={{ paddingTop: 5 }} multiple accept=".pdf,.docx,.xlsx,.txt,.csv,.md,.markdown" disabled={saving} onChange={addSelectedFiles} />
                  </Field>
                  {editingFiles.length > 0 && <div className="panel panel-pad-sm" style={{ background: '#fafbfc' }}>
                    <div className="row between wrap" style={{ gap: 8 }}><span className="strong small">Đã chọn {editingFiles.length}/{uploadMaxFiles} tệp</span><span className="small muted">Tổng {fileSizeLabel(editingFiles.reduce((sum, file) => sum + file.size, 0))}</span></div>
                    <div className="stack sm" style={{ marginTop: 8 }}>{editingFiles.map((file, index) => <div className="row between" key={fileFingerprint(file)} style={{ gap: 8 }}>
                      <div className="row" style={{ minWidth: 0, gap: 8 }}><FileText size={15} aria-hidden style={{ flexShrink: 0 }} /><div style={{ minWidth: 0 }}><div className="small strong" style={{ overflowWrap: 'anywhere' }}>{file.name}</div><div className="tiny muted">{fileSizeLabel(file.size)}</div></div></div>
                      <IconButton icon={X} label={`Bỏ tệp ${file.name}`} disabled={saving} onClick={() => removeSelectedFile(index)} />
                    </div>)}</div>
                    <div className="hint" style={{ marginTop: 8 }}>Mỗi tệp sẽ là một nguồn riêng và được tải lên lần lượt, rồi trích xuất/lập chỉ mục trong nền. Có thể chọn thêm tệp khác để nối vào danh sách; tên nguồn lấy theo tên tệp và có thể đổi sau khi tải lên.</div>
                  </div>}
                  {uploadProgress && <div className="notice info" role="status"><span className="spinner" aria-hidden /><span>Đang tải lên {Math.min(uploadProgress.done + 1, uploadProgress.total)}/{uploadProgress.total}: <strong>{uploadProgress.fileName}</strong></span></div>}
                </>}
                {editor.id && <Field label="Tên nguồn" htmlFor="source-name"><input id="source-name" className="input" value={editor.name} onChange={event => updateEditor({ name: event.target.value })} maxLength={120} /></Field>}
              </>
            ) : <>
              <Field label="Tên nguồn" htmlFor="source-name" hint={editor.type === 'faq' || editor.type === 'text' ? 'Có thể để trống để dùng tên mặc định.' : 'Tên hiển thị trong danh sách và làm tiêu đề nguồn trong câu trả lời.'}><input id="source-name" className="input" value={editor.name} onChange={event => updateEditor({ name: event.target.value })} maxLength={120} placeholder={editor.type === 'crawl' ? 'Website chính thức' : editor.type === 'faq' ? 'FAQ chính sách đổi trả' : 'Tên nguồn'} /></Field>
              {editor.type === 'crawl' && <div className="form-grid"><Field label="URL bắt đầu" className="span-2" htmlFor="crawl-start" hint="Phải cùng domain với website của chatbot. Để trống để dùng website chính."><input id="crawl-start" className="input" value={editor.startUrl} onChange={event => updateEditor({ startUrl: event.target.value })} placeholder={bot.websiteUrl} /></Field><Field label="Số trang tối đa" htmlFor="crawl-pages"><input id="crawl-pages" className="input" type="number" min={1} max={500} value={editor.maxPages} onChange={event => updateEditor({ maxPages: Number(event.target.value) })} /></Field><Field label="Độ sâu liên kết" htmlFor="crawl-depth" hint="0 = chỉ trang bắt đầu. Tối đa 5."><input id="crawl-depth" className="input" type="number" min={0} max={5} value={editor.maxDepth} onChange={event => updateEditor({ maxDepth: Number(event.target.value) })} /></Field><div className="span-2"><Switch checked={editor.respectRobots} onChange={value => updateEditor({ respectRobots: value })} label="Tôn trọng robots.txt của website" /></div></div>}
              {editor.type === 'urls' && <Field label="Danh sách URL" htmlFor="source-urls" hint="Mỗi dòng một URL công khai (HTTPS), tối đa 20 URL. Không cho phép địa chỉ mạng nội bộ."><textarea id="source-urls" className="textarea tall code" value={editor.urlsText} onChange={event => updateEditor({ urlsText: event.target.value })} placeholder={'https://example.com/chinh-sach-doi-tra\nhttps://example.com/van-chuyen'} /></Field>}
              {editor.type === 'sitemap' && <div className="form-grid"><Field label="URL sitemap" className="span-2" htmlFor="source-sitemap" hint="Phải cùng domain với website. Hỗ trợ sitemap index; trải rộng tối đa 8 sitemap con."><input id="source-sitemap" className="input" value={editor.sitemapUrl} onChange={event => updateEditor({ sitemapUrl: event.target.value })} placeholder={new URL('/sitemap.xml', bot.websiteUrl).href} /></Field><Field label="Số URL tối đa" htmlFor="source-sitemap-max"><input id="source-sitemap-max" className="input" type="number" min={1} max={500} value={editor.maxUrls} onChange={event => updateEditor({ maxUrls: Number(event.target.value) })} /></Field></div>}
              {editor.type === 'text' && <><Field label="Tiêu đề nội dung" htmlFor="source-title"><input id="source-title" className="input" value={editor.title} onChange={event => updateEditor({ title: event.target.value })} maxLength={200} placeholder="Ví dụ: Chính sách đổi trả" /></Field><Field label="Nội dung" htmlFor="source-content" hint="Nội dung văn bản thuần. Có thể dán chính sách, mô tả sản phẩm hoặc câu hỏi thường gặp."><textarea id="source-content" className="textarea tall" style={{ minHeight: 260 }} value={editor.content} onChange={event => updateEditor({ content: event.target.value })} placeholder="Dán nội dung cần chatbot sử dụng…" /></Field></>}
              {editor.type === 'faq' && <div className="stack sm"><div className="row between"><div><div className="label" style={{ marginBottom: 0 }}>Cặp câu hỏi và câu trả lời</div><div className="hint">Mỗi cặp là một đơn vị kiến thức độc lập; tối đa 200 cặp.</div></div><Button variant="secondary" size="sm" icon={Plus} onClick={() => updateEditor({ faq: [...editor.faq, { question: '', answer: '' }] })}>Thêm cặp</Button></div>{editor.faq.map((item, index) => <div key={index} className="panel panel-pad-sm" style={{ background: '#fafbfc' }}><div className="row between" style={{ marginBottom: 8 }}><span className="strong small">FAQ {index + 1}</span><IconButton icon={X} label={`Xóa FAQ ${index + 1}`} disabled={editor.faq.length <= 1} onClick={() => updateEditor({ faq: editor.faq.filter((_, i) => i !== index) })} /></div><Field label="Câu hỏi" htmlFor={`faq-question-${index}`}><input id={`faq-question-${index}`} className="input" value={item.question} onChange={event => updateEditor({ faq: editor.faq.map((f, i) => i === index ? { ...f, question: event.target.value } : f) })} placeholder="Ví dụ: Chính sách đổi trả như thế nào?" /></Field><div style={{ height: 8 }} /><Field label="Câu trả lời" htmlFor={`faq-answer-${index}`}><textarea id={`faq-answer-${index}`} className="textarea" value={item.answer} onChange={event => updateEditor({ faq: editor.faq.map((f, i) => i === index ? { ...f, answer: event.target.value } : f) })} placeholder="Câu trả lời chính thức, đầy đủ…" /></Field></div>)}</div>}
              <hr className="divider" />
              <Switch checked={editor.isOfficial} onChange={value => updateEditor({ isOfficial: value })} label="Đánh dấu là nguồn chính thức (ưu tiên khi truy xuất)" />
              {editor.id && bot.status !== 'archived' && <div className="hint">Lưu thay đổi sẽ tự động đọc lại và lập chỉ mục nguồn này.</div>}
            </>}
            {editor.type === 'file' && <div className="stack xs"><Switch checked={editor.isOfficial} onChange={value => updateEditor({ isOfficial: value })} label="Đánh dấu là nguồn chính thức (ưu tiên khi truy xuất)" /><div className="hint">Các tệp được lưu dưới dạng văn bản đã trích xuất; tệp gốc không được giữ lại sau khi xử lý.</div></div>}
          </form>
        )}
      </Drawer>
      <Drawer open={previewLoading || !!preview} onClose={() => { setPreview(null); setPreviewLoading(false); }} title="Nội dung đã trích xuất" description={preview ? `${preview.source.name} · ${formatNumber(preview.totalDocuments)} tài liệu · ${formatNumber(preview.totalCharacters)} ký tự` : 'Đang tải nội dung…'} wide>
        {previewLoading ? <div className="page-loading"><span className="spinner" />Đang tải bản xem trước…</div> : preview ? (
          <div className="stack">
            {preview.source.lastWarning && <div className="notice warning"><AlertCircle size={15} aria-hidden /><span>{preview.source.lastWarning}</span></div>}
            {preview.source.lastError && preview.source.status === 'failed' && <div className="error-box">{preview.source.lastError}</div>}
            <div className="row wrap"><StatusBadge status={preview.source.status} /><Badge>{sourceLabel(preview.source.type)}</Badge>{preview.source.isOfficial && <Badge tone="success">Chính thức</Badge>}<span className="small muted">{formatNumber(preview.source.chunkCount)} đoạn trong chỉ mục đang hoạt động</span></div>
            {preview.truncated && <div className="notice">Bản xem trước được rút gọn còn 30.000 ký tự đầu tiên.</div>}
            {preview.docs.length === 0 ? <EmptyState icon={Eye} title="Chưa có nội dung đã trích xuất" description="Nguồn đang chờ xử lý, đã tắt hoặc lần lập chỉ mục gần nhất thất bại." /> : preview.docs.map((doc, index) => <div key={index}><div className="row between" style={{ marginBottom: 6 }}><h3 className="section-title">{doc.title}</h3>{doc.url && <a className="text-link tiny" href={doc.url} target="_blank" rel="noopener noreferrer">Mở trang gốc</a>}</div><pre style={{ margin: 0, padding: '12px 13px', background: '#f7f8fa', border: '1px solid var(--border)', borderRadius: 6, fontSize: 12.5, lineHeight: 1.65, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'inherit', color: '#343a43' }}>{doc.text}</pre></div>)}
          </div>
        ) : null}
      </Drawer>
      <ConfirmDialog open={!!deleteTarget} onClose={() => !deleting && setDeleteTarget(null)} title="Xóa nguồn kiến thức?" description={deleteTarget ? `“${deleteTarget.name}” sẽ bị xóa khỏi Knowledge Base của ${bot.name}.` : ''} confirmLabel="Xóa nguồn" danger loading={deleting} onConfirm={confirmDelete}>
        <div className="notice danger"><AlertCircle size={15} aria-hidden /><span>Nội dung của nguồn sẽ bị xóa khỏi chỉ mục sau khi tác vụ lập chỉ mục mới hoàn tất. Nếu indexing lỗi, phiên bản kiến thức hiện tại vẫn được giữ nguyên.</span></div>
      </ConfirmDialog>
    </>
  );
}

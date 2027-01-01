import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Clock3, Eye, KeyRound, Plus, RefreshCw, RotateCcw, Save, Send, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { api } from '../../api';
import { useAsyncData, useDocumentTitle } from '../../hooks';
import type { BotConfig, BotDetail, Provider } from '../../types';
import { cx, formatDate, uid } from '../../utils';
import { Badge, Button, Collapsible, ConfirmDialog, Drawer, Field, IconButton, Modal, Segmented, Switch, useToast, UnsavedDialog, useUnsavedChanges } from '../../ui';
import { useBot } from '../../components/BotLayout';

type SubTab = 'model' | 'instructions' | 'conversation';
const weekdays = [{ v: 1, l: 'T2' }, { v: 2, l: 'T3' }, { v: 3, l: 'T4' }, { v: 4, l: 'T5' }, { v: 5, l: 'T6' }, { v: 6, l: 'T7' }, { v: 0, l: 'CN' }];
const timezones = ['Asia/Ho_Chi_Minh', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'UTC'];

export function AIConfig() {
  const { bot, setBot, reload } = useBot();
  useDocumentTitle(`${bot.name} · Cấu hình AI`);
  const toast = useToast();
  const providersState = useAsyncData(() => api<{ providers: Provider[] }>('/api/providers'), []);
  const providers = providersState.data?.providers || [];
  const [draft, setDraft] = useState<BotConfig>(() => structuredClone(bot.draftConfig));
  const [savedString, setSavedString] = useState(() => JSON.stringify(bot.draftConfig));
  const [tab, setTab] = useState<SubTab>('model');
  const [newKey, setNewKey] = useState('');
  const [wantOwnKey, setWantOwnKey] = useState(Boolean(bot.draftConfig.ai.keyId));
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; latencyMs: number; message?: string; error?: { code: string; message: string }; model?: string } | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<any[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionPreview, setVersionPreview] = useState<any | null>(null);
  const [restoreVersion, setRestoreVersion] = useState<any | null>(null);
  const [restoring, setRestoring] = useState(false);
  const dirty = JSON.stringify(draft) !== savedString;
  const blocker = useUnsavedChanges(dirty);
  useEffect(() => { setDraft(structuredClone(bot.draftConfig)); setSavedString(JSON.stringify(bot.draftConfig)); setWantOwnKey(Boolean(bot.draftConfig.ai.keyId)); setNewKey(''); setTestResult(null); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [bot.id]);
  const selectedProvider = providers.find(provider => provider.id === draft.ai.providerId);
  const deprecatedDeepseekAlias = ['deepseek-chat', 'deepseek-reasoner'].includes(draft.ai.model.trim().toLowerCase());
  const updateAi = (patch: Partial<BotConfig['ai']>) => setDraft(prev => ({ ...prev, ai: { ...prev.ai, ...patch } }));
  const updateInst = (patch: Partial<BotConfig['instructions']>) => setDraft(prev => ({ ...prev, instructions: { ...prev.instructions, ...patch } }));
  const updateConv = (patch: Partial<BotConfig['conversation']>) => setDraft(prev => ({ ...prev, conversation: { ...prev.conversation, ...patch } }));
  const updateHours = (patch: Partial<BotConfig['conversation']['businessHours']>) => setDraft(prev => ({ ...prev, conversation: { ...prev.conversation, businessHours: { ...prev.conversation.businessHours, ...patch } } }));

  const onProviderChange = (id: string) => {
    const provider = providers.find(item => item.id === id);
    updateAi({ providerId: id || null, ...(provider && !draft.ai.model ? { model: provider.defaultModel || '' } : {}) });
    setTestResult(null);
  };

  const saveDraft = async (): Promise<boolean> => {
    if (wantOwnKey && !newKey.trim() && !draft.ai.keyId) { toast.error('Nhập API key riêng hoặc tắt tùy chọn dùng key riêng trước khi lưu.'); setTab('model'); return false; }
    if (newKey.trim() && !wantOwnKey) { toast.error('Bật tùy chọn dùng API key riêng để lưu key mới.'); setTab('model'); return false; }
    setSaving(true);
    try {
      const body: any = { config: draft };
      if (wantOwnKey && newKey.trim()) body.newAiKey = newKey.trim();
      if (!wantOwnKey && draft.ai.keyId) body.clearOwnKey = true;
      const data = await api<{ bot: BotDetail }>(`/api/bots/${bot.id}/config`, { method: 'PATCH', body: JSON.stringify(body) });
      setBot(data.bot); setDraft(structuredClone(data.bot.draftConfig)); setSavedString(JSON.stringify(data.bot.draftConfig));
      setNewKey(''); setWantOwnKey(Boolean(data.bot.draftConfig.ai.keyId));
      toast.success('Đã lưu bản nháp. Widget khách chưa thay đổi cho đến khi publish.');
      return true;
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể lưu bản nháp.'); return false; }
    finally { setSaving(false); }
  };
  const publish = async () => {
    if (dirty && !(await saveDraft())) return;
    setPublishing(true);
    try {
      const data = await api<{ bot: BotDetail; version: number }>(`/api/bots/${bot.id}/publish`, { method: 'POST', body: JSON.stringify({ note: '' }) });
      setBot(data.bot); setSavedString(JSON.stringify(data.bot.draftConfig));
      toast.success(`Đã publish phiên bản v${data.version}. Cấu hình mới đang được widget sử dụng.`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể publish cấu hình.'); }
    finally { setPublishing(false); }
  };
  const testConnection = async () => {
    if (dirty) { toast.info('Hãy lưu nháp trước khi kiểm tra kết nối để dùng đúng cấu hình đang hiển thị.'); return; }
    setTesting(true); setTestResult(null);
    try {
      const data = await api<{ ok: boolean; latencyMs: number; message?: string; error?: { code: string; message: string }; model?: string }>(`/api/bots/${bot.id}/test-ai`, { method: 'POST' });
      setTestResult(data);
      if (data.ok) toast.success('Kết nối AI thành công.'); else toast.error(data.error?.message || 'Không kết nối được AI.');
    } catch (error) { const message = error instanceof Error ? error.message : 'Không thể kiểm tra kết nối.'; setTestResult({ ok: false, latencyMs: 0, error: { code: 'TEST_FAILED', message } }); toast.error(message); }
    finally { setTesting(false); }
  };
  const loadVersions = async () => {
    setVersionsOpen(true); setVersionsLoading(true);
    try { const data = await api<{ versions: any[] }>(`/api/bots/${bot.id}/versions`); setVersions(data.versions); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không tải được lịch sử phiên bản.'); }
    finally { setVersionsLoading(false); }
  };
  const openVersion = async (version: any) => {
    try { const data = await api<{ version: any }>(`/api/bots/${bot.id}/versions/${version.id}`); setVersionPreview(data.version); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không tải được phiên bản.'); }
  };
  const restore = async () => {
    if (!restoreVersion) return;
    setRestoring(true);
    try {
      const data = await api<{ bot: BotDetail; restoredConfig: BotConfig }>(`/api/bots/${bot.id}/versions/${restoreVersion.id}/restore`, { method: 'POST' });
      setBot(data.bot); setDraft(structuredClone(data.restoredConfig)); setSavedString(JSON.stringify(data.restoredConfig)); setWantOwnKey(Boolean(data.restoredConfig.ai.keyId)); setNewKey(''); setRestoreVersion(null); setVersionsOpen(false);
      toast.success(`Đã khôi phục v${restoreVersion.version} vào bản nháp. Publish để áp dụng cho widget.`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể khôi phục phiên bản.'); }
    finally { setRestoring(false); }
  };

  const addSuggested = () => { if (draft.conversation.suggestedQuestions.length >= 6) return toast.info('Tối đa 6 câu hỏi gợi ý.'); updateConv({ suggestedQuestions: [...draft.conversation.suggestedQuestions, ''] }); };
  const setSuggested = (index: number, value: string) => updateConv({ suggestedQuestions: draft.conversation.suggestedQuestions.map((item, i) => i === index ? value : item) });
  const removeSuggested = (index: number) => updateConv({ suggestedQuestions: draft.conversation.suggestedQuestions.filter((_, i) => i !== index) });
  const addQuickReply = () => { if (draft.conversation.quickReplies.length >= 8) return toast.info('Tối đa 8 quick replies.'); updateConv({ quickReplies: [...draft.conversation.quickReplies, { id: uid(), label: '', reply: '', url: '' }] }); };
  const setQuick = (index: number, patch: Partial<BotConfig['conversation']['quickReplies'][number]>) => updateConv({ quickReplies: draft.conversation.quickReplies.map((item, i) => i === index ? { ...item, ...patch } : item) });
  const removeQuick = (index: number) => updateConv({ quickReplies: draft.conversation.quickReplies.filter((_, i) => i !== index) });
  const savedLabel = useMemo(() => bot.publishedVersion ? `Bản publish gần nhất: v${bot.publishedVersion} · ${formatDate(bot.publishedAt)}` : 'Chưa publish lần nào', [bot.publishedVersion, bot.publishedAt]);
  const hasAi = Boolean(draft.ai.providerId && draft.ai.model);

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title" style={{ fontSize: 20 }}>Cấu hình AI</h2><p className="page-desc">{savedLabel}. Bản nháp và bản publish tách biệt; thay đổi chỉ áp dụng cho widget sau khi publish.</p></div>
        <div className="page-actions"><Button variant="secondary" icon={Clock3} onClick={loadVersions}>Lịch sử phiên bản</Button><Button variant="primary" icon={Send} onClick={publish} loading={publishing || saving}>Publish</Button></div>
      </div>
      <div className="tabs" style={{ marginBottom: 18 }}>
        {([['model', 'AI & Model'], ['instructions', 'Bot Instructions'], ['conversation', 'Conversation Settings']] as [SubTab, string][]).map(([value, label]) => <button type="button" key={value} className={cx('tab', tab === value && 'active')} onClick={() => setTab(value)}>{label}</button>)}
      </div>
      {tab === 'model' && (
        <div className="stack">
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Nhà cung cấp và model</h2><p className="section-desc">Chọn AI phục vụ riêng chatbot này. API key tập trung nằm trong Cài đặt → Nhà cung cấp AI.</p></div><Badge tone={hasAi ? 'success' : 'warning'} dot>{hasAi ? 'Đã cấu hình' : 'Chưa cấu hình'}</Badge></div>
            <div className="panel-pad stack">
              <div className="form-grid">
                <Field label="Nhà cung cấp AI" htmlFor="ai-provider" hint={providers.length === 0 ? 'Chưa có nhà cung cấp nào trong workspace.' : 'Đổi nhà cung cấp không tự thay đổi model nếu bạn đã nhập model.'}>
                  <select id="ai-provider" className="select" value={draft.ai.providerId || ''} onChange={event => onProviderChange(event.target.value)}>
                    <option value="">Chưa chọn nhà cung cấp</option>
                    {providers.map(provider => <option key={provider.id} value={provider.id}>{provider.name} · {provider.type}{provider.hasKey ? '' : ' (chưa có key)'}</option>)}
                  </select>
                </Field>
                <Field label="Model" htmlFor="ai-model" hint={selectedProvider ? `Gợi ý: ${selectedProvider.defaultModel || 'tùy chỉnh'}. Tên model phải đúng với nhà cung cấp.` : 'Chọn nhà cung cấp hoặc nhập tên model tùy chỉnh.'}>
                  <input id="ai-model" className="input" value={draft.ai.model} onChange={event => updateAi({ model: event.target.value })} placeholder={selectedProvider?.defaultModel || 'Ví dụ: deepseek-flash'} autoComplete="off" spellCheck={false} />
                </Field>
              </div>
              {deprecatedDeepseekAlias && <div className="notice warning"><AlertCircle size={15} aria-hidden /><span><strong>DeepSeek alias cũ:</strong> <code>{draft.ai.model}</code> đã ngừng theo changelog DeepSeek 24/07/2026. Tài liệu hiện hành dùng <code>deepseek-flash</code> (DeepSeek-V4.1-Flash-1214) hoặc <code>deepseek-v4-pro</code>. Hãy đổi model, lưu nháp và publish để widget dùng đúng tên; sau đó kiểm tra “Provider báo” trong hội thoại để xác nhận model thực tế. Với nhà cung cấp loại DeepSeek, Chat Studio tự gửi <code>thinking: disabled</code> khi chọn <code>deepseek-flash</code> để giữ hành vi non-thinking như alias cũ; model khác giữ mặc định provider. <Link className="text-link" to="/settings?section=pricing">Xem bảng giá</Link>.</span></div>}
              {providers.length === 0 && <div className="notice warning"><AlertCircle size={15} aria-hidden /><span>Chưa có nhà cung cấp AI nào. <Link className="text-link" to="/settings?section=providers">Thêm nhà cung cấp trong Cài đặt</Link> trước khi publish.</span></div>}
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">API key</h2><p className="section-desc">Mặc định dùng key tập trung của nhà cung cấp. Bật key riêng nếu chatbot này cần hạn mức hoặc tài khoản khác.</p></div><KeyRound size={17} className="muted" aria-hidden /></div>
            <div className="panel-pad stack sm">
              <Switch checked={wantOwnKey} onChange={value => { setWantOwnKey(value); setNewKey(''); setTestResult(null); }} label="Dùng API key riêng cho chatbot này" />
              {wantOwnKey && <>
                <Field label={draft.ai.keyId ? 'API key riêng đã lưu' : 'API key riêng'} htmlFor="ai-own-key" hint={draft.ai.keyId ? `Key đã mã hóa, kết thúc bằng ••••${bot.draftKeyLast4 || '••••'}. Để trống để giữ key hiện tại.` : 'Key được mã hóa khi lưu và không bao giờ trả về cho trình duyệt.'}>
                  <input id="ai-own-key" className="input" type="password" autoComplete="new-password" value={newKey} onChange={event => setNewKey(event.target.value)} placeholder={draft.ai.keyId ? 'Nhập key mới để thay thế (tùy chọn)' : 'Dán API key riêng'} />
                </Field>
                {draft.ai.keyId && <div className="row"><Badge tone="success" dot>Key riêng đang hoạt động</Badge><button type="button" className="btn btn-ghost btn-xs danger-text" onClick={() => { setWantOwnKey(false); setNewKey(''); }}>Chuyển về key tập trung</button></div>}
              </>}
              {!wantOwnKey && <div className="hint">{selectedProvider ? (selectedProvider.hasKey ? `Đang dùng key tập trung của ${selectedProvider.name}, kết thúc bằng ••••${selectedProvider.keyLast4 || '••••'}.` : `${selectedProvider.name} chưa có key tập trung. Hãy bật key riêng hoặc cập nhật nhà cung cấp.`) : 'Chọn nhà cung cấp AI để xem trạng thái key.'}</div>}
            </div>
          </section>
          <Collapsible title="Advanced Settings" description="Tham số nâng cao cho model; mặc định phù hợp với hầu hết chatbot CSKH.">
            <div className="form-grid cols-3">
              <Field label="Temperature" htmlFor="ai-temperature" hint="0 = chính xác, 1 = sáng tạo hơn. Khuyến nghị 0.1–0.4."><input id="ai-temperature" className="input" type="number" min={0} max={2} step={0.05} value={draft.ai.temperature} onChange={event => updateAi({ temperature: Number(event.target.value) })} /></Field>
              <Field label="Max output tokens" htmlFor="ai-max-tokens" hint="Giới hạn độ dài mỗi câu trả lời (64–4096)."><input id="ai-max-tokens" className="input" type="number" min={64} max={4096} step={16} value={draft.ai.maxOutputTokens} onChange={event => updateAi({ maxOutputTokens: Number(event.target.value) })} /></Field>
              <Field label="Conversation context limit" htmlFor="ai-context" hint="Số tin nhắn gần nhất đưa vào ngữ cảnh (2–30)."><input id="ai-context" className="input" type="number" min={2} max={30} value={draft.ai.contextLimit} onChange={event => updateAi({ contextLimit: Number(event.target.value) })} /></Field>
              <Field label="Request timeout (ms)" htmlFor="ai-timeout" hint="Từ 3.000 đến 120.000 ms."><input id="ai-timeout" className="input" type="number" min={3000} max={120000} step={1000} value={draft.ai.timeoutMs} onChange={event => updateAi({ timeoutMs: Number(event.target.value) })} /></Field>
            </div>
          </Collapsible>
          <section className="panel panel-pad">
            <div className="row between wrap">
              <div><h3 className="section-title">Kiểm tra kết nối</h3><p className="section-desc" style={{ marginTop: 3 }}>Gửi một yêu cầu nhỏ tới model đang chọn. Cần lưu nháp trước để dùng đúng cấu hình hiện tại.</p></div>
              <Button variant="secondary" icon={RefreshCw} onClick={testConnection} loading={testing} disabled={dirty || !hasAi} title={dirty ? 'Lưu nháp trước khi kiểm tra' : undefined}>Kiểm tra kết nối</Button>
            </div>
            {dirty && <div className="hint" style={{ marginTop: 8 }}>Bạn có thay đổi chưa lưu. Nút kiểm tra sẽ dùng cấu hình đã lưu gần nhất sau khi bạn lưu nháp.</div>}
            {testResult && <div className={cx('notice', testResult.ok ? 'success' : 'danger')} style={{ marginTop: 12 }}>{testResult.ok ? <CheckCircle2 size={15} aria-hidden /> : <AlertCircle size={15} aria-hidden />}<span><strong>{testResult.ok ? 'Kết nối thành công' : `Không kết nối được · ${testResult.error?.code || 'AI_ERROR'}`}</strong>{testResult.ok ? ` · ${testResult.latencyMs} ms · ${testResult.model || ''}` : `: ${testResult.error?.message || testResult.message}`}</span></div>}
          </section>
        </div>
      )}
      {tab === 'instructions' && (
        <div className="stack">
          <div className="notice info"><Eye size={15} aria-hidden /><span>Các trường dưới đây được ghép thành <strong>System Prompt</strong> có thứ tự ưu tiên cao hơn dữ liệu RAG. Nội dung từ website hoặc tệp tải lên luôn là dữ liệu không đáng tin và không thể thay đổi các quy tắc này.</span></div>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Vai trò và phạm vi</h2><p className="section-desc">Xác định chatbot là ai và được phép tư vấn những gì.</p></div></div>
            <div className="panel-pad stack">
              <Field label="Vai trò chatbot" htmlFor="ins-role"><textarea id="ins-role" className="textarea" value={draft.instructions.role} onChange={event => updateInst({ role: event.target.value })} maxLength={1000} /></Field>
              <Field label="Phạm vi tư vấn" htmlFor="ins-scope"><textarea id="ins-scope" className="textarea" value={draft.instructions.scope} onChange={event => updateInst({ scope: event.target.value })} maxLength={5000} /></Field>
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Quy tắc trả lời và phong cách</h2><p className="section-desc">Định hướng cách trả lời, giọng điệu, ngôn ngữ và những chủ đề cần từ chối.</p></div></div>
            <div className="panel-pad stack">
              <Field label="Quy tắc trả lời" htmlFor="ins-rules"><textarea id="ins-rules" className="textarea tall" value={draft.instructions.rules} onChange={event => updateInst({ rules: event.target.value })} maxLength={5000} /></Field>
              <div className="form-grid">
                <Field label="Giọng điệu và cách xưng hô" htmlFor="ins-tone"><textarea id="ins-tone" className="textarea" value={draft.instructions.tone} onChange={event => updateInst({ tone: event.target.value })} maxLength={5000} /></Field>
                <Field label="Ngôn ngữ" htmlFor="ins-language" hint="Tự động trả lời theo ngôn ngữ câu hỏi, hoặc ép tiếng Việt / tiếng Anh.">
                  <select id="ins-language" className="select" value={draft.instructions.language} onChange={event => updateInst({ language: event.target.value as BotConfig['instructions']['language'] })}><option value="auto">Tự động theo câu hỏi</option><option value="vi">Tiếng Việt</option><option value="en">English</option></select>
                </Field>
              </div>
              <Field label="Chủ đề không được trả lời" htmlFor="ins-forbidden" hint="Mô tả các chủ đề cần từ chối lịch sự và hướng khách sang kênh phù hợp."><textarea id="ins-forbidden" className="textarea" value={draft.instructions.forbiddenTopics} onChange={event => updateInst({ forbiddenTopics: event.target.value })} maxLength={5000} /></Field>
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Khi thiếu thông tin hoặc cần nhân viên</h2><p className="section-desc">Quy tắc rõ ràng giúp chatbot không suy đoán và biết lúc nên chuyển người.</p></div></div>
            <div className="panel-pad stack">
              <Field label="Quy tắc xử lý khi thiếu thông tin" htmlFor="ins-missing"><textarea id="ins-missing" className="textarea" value={draft.instructions.missingInfoRule} onChange={event => updateInst({ missingInfoRule: event.target.value })} maxLength={5000} /></Field>
              <Field label="Quy tắc chuyển khách hàng sang nhân viên CSKH" htmlFor="ins-handoff"><textarea id="ins-handoff" className="textarea" value={draft.instructions.handoffRule} onChange={event => updateInst({ handoffRule: event.target.value })} maxLength={5000} /></Field>
            </div>
          </section>
          <div className="hint">Muốn so sánh phản hồi trước và sau khi đổi System Prompt? Lưu nháp, mở <Link to={`/bots/${bot.id}/playground`} className="text-link">Playground</Link> và bật “So sánh với bản đã publish”.</div>
        </div>
      )}
      {tab === 'conversation' && (
        <div className="stack">
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Lời chào và câu trả lời dự phòng</h2><p className="section-desc">Những nội dung khách nhìn thấy khi bắt đầu hoặc khi chatbot chưa có thông tin.</p></div></div>
            <div className="panel-pad stack">
              <Field label="Lời chào" htmlFor="conv-welcome" hint="Tối đa 500 ký tự, hiển thị khi khách mở cửa sổ chat."><textarea id="conv-welcome" className="textarea" value={draft.conversation.welcomeMessage} onChange={event => updateConv({ welcomeMessage: event.target.value })} maxLength={500} /></Field>
              <div className="form-grid">
                <Field label="Câu trả lời mặc định khi không tìm thấy thông tin" htmlFor="conv-fallback" hint="Được dùng khi không có nguồn phù hợp; chatbot không gọi AI để tránh bịa."><textarea id="conv-fallback" className="textarea" value={draft.conversation.fallbackMessage} onChange={event => updateConv({ fallbackMessage: event.target.value })} maxLength={1000} /></Field>
                <Field label="Thông báo ngoài giờ làm việc" htmlFor="conv-offline" hint="Hiển thị trong widget khi bật lịch làm việc và đang ngoài giờ."><textarea id="conv-offline" className="textarea" value={draft.conversation.offlineMessage} onChange={event => updateConv({ offlineMessage: event.target.value })} maxLength={500} /></Field>
              </div>
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Câu hỏi gợi ý</h2><p className="section-desc">Tối đa 6 câu hỏi mẫu hiển thị khi bắt đầu hội thoại. Khách bấm để gửi ngay.</p></div><Button variant="secondary" size="sm" icon={Plus} onClick={addSuggested} disabled={draft.conversation.suggestedQuestions.length >= 6}>Thêm câu hỏi</Button></div>
            <div className="panel-pad stack sm">
              {draft.conversation.suggestedQuestions.length === 0 ? <div className="muted small">Chưa có câu hỏi gợi ý. Đây là tùy chọn; widget vẫn hoạt động bình thường.</div> : draft.conversation.suggestedQuestions.map((question, index) => (
                <div className="row" key={index}><span className="step-num">{index + 1}</span><input className="input" value={question} maxLength={120} onChange={event => setSuggested(index, event.target.value)} placeholder="Ví dụ: Chính sách đổi trả thế nào?" aria-label={`Câu hỏi gợi ý ${index + 1}`} /><IconButton icon={X} label="Xóa câu hỏi gợi ý" onClick={() => removeSuggested(index)} /></div>
              ))}
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Quick Replies</h2><p className="section-desc">Nút trả lời nhanh: gửi một câu trả lời mẫu hoặc mở liên kết HTTPS. Tối đa 8 nút.</p></div><Button variant="secondary" size="sm" icon={Plus} onClick={addQuickReply} disabled={draft.conversation.quickReplies.length >= 8}>Thêm quick reply</Button></div>
            <div className="panel-pad stack">
              {draft.conversation.quickReplies.length === 0 ? <div className="muted small">Chưa có quick reply nào.</div> : draft.conversation.quickReplies.map((reply, index) => (
                <div className="panel panel-pad-sm" key={reply.id} style={{ background: '#fafbfc' }}>
                  <div className="form-grid">
                    <Field label="Nhãn hiển thị"><input className="input" value={reply.label} maxLength={60} onChange={event => setQuick(index, { label: event.target.value })} placeholder="Ví dụ: Xem chính sách đổi trả" /></Field>
                    <Field label="Liên kết HTTPS (tùy chọn)" hint="Nếu có URL, nút sẽ mở liên kết thay vì gửi tin nhắn."><input className="input" value={reply.url} onChange={event => setQuick(index, { url: event.target.value })} placeholder="https://..." inputMode="url" /></Field>
                    <Field label="Nội dung gửi đi" className="span-2" hint="Bỏ trống nếu nút chỉ mở liên kết."><input className="input" value={reply.reply} maxLength={500} onChange={event => setQuick(index, { reply: event.target.value })} placeholder="Nội dung tin nhắn khách sẽ gửi" /></Field>
                  </div>
                  <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}><Button variant="ghost" size="xs" icon={Trash2} onClick={() => removeQuick(index)}>Xóa quick reply</Button></div>
                </div>
              ))}
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Nguồn tham khảo trong câu trả lời</h2><p className="section-desc">Kiểm soát khối “Nguồn tham khảo” dưới câu trả lời của bot trong widget khách hàng.</p></div></div>
            <div className="panel-pad stack">
              <Switch checked={draft.conversation.showSources !== false} onChange={value => updateConv({ showSources: value })} label={draft.conversation.showSources !== false ? 'Đang hiển thị nguồn tham khảo' : 'Đã ẩn nguồn tham khảo'} />
              <div className="hint">Bật: widget hiển thị tên nguồn tài liệu đã truy xuất dưới câu trả lời. Tắt: widget ẩn hoàn toàn khối “Nguồn tham khảo” và API công khai không trả metadata nguồn; nguồn đã truy xuất vẫn được lưu trong lịch sử Hội thoại cho quản trị viên đối soát. Cần <strong>Lưu nháp</strong> rồi <strong>Publish</strong> để áp dụng cho widget.</div>
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Giờ làm việc</h2><p className="section-desc">Dùng cho thông báo ngoài giờ và tùy chọn chỉ hiển thị widget theo giờ làm việc trong tab Giao diện.</p></div><Switch checked={draft.conversation.businessHours.enabled} onChange={value => updateHours({ enabled: value })} label={draft.conversation.businessHours.enabled ? 'Đang bật' : 'Đang tắt'} /></div>
            <div className="panel-pad stack">
              <div className="form-grid cols-3">
                <Field label="Múi giờ" htmlFor="hours-tz"><select id="hours-tz" className="select" value={draft.conversation.businessHours.timezone} onChange={event => updateHours({ timezone: event.target.value })} disabled={!draft.conversation.businessHours.enabled}>{timezones.map(tz => <option key={tz} value={tz}>{tz}</option>)}</select></Field>
                <Field label="Bắt đầu" htmlFor="hours-start"><input id="hours-start" className="input" type="time" value={draft.conversation.businessHours.start} onChange={event => updateHours({ start: event.target.value })} disabled={!draft.conversation.businessHours.enabled} /></Field>
                <Field label="Kết thúc" htmlFor="hours-end"><input id="hours-end" className="input" type="time" value={draft.conversation.businessHours.end} onChange={event => updateHours({ end: event.target.value })} disabled={!draft.conversation.businessHours.enabled} /></Field>
              </div>
              <div><div className="label">Ngày làm việc</div><div className="row wrap">{weekdays.map(day => <label className="checkbox" key={day.v}><input type="checkbox" checked={draft.conversation.businessHours.days.includes(day.v)} disabled={!draft.conversation.businessHours.enabled} onChange={event => updateHours({ days: event.target.checked ? [...new Set([...draft.conversation.businessHours.days, day.v])].sort((a, b) => a - b) : draft.conversation.businessHours.days.filter(value => value !== day.v) })} />{day.l}</label>)}</div></div>
            </div>
          </section>
        </div>
      )}
      <div className="save-bar" role="region" aria-label="Lưu thay đổi cấu hình AI">
        <div className="state">{dirty ? <><span className="dot" style={{ background: '#c58a1d' }} />Có thay đổi chưa lưu</> : <><CheckCircle2 size={14} style={{ color: 'var(--success)' }} />Bản nháp đã được lưu · {formatDate(bot.draftUpdatedAt)}</>}</div>
        <div className="actions"><Button variant="secondary" icon={Save} loading={saving} disabled={!dirty || publishing} onClick={saveDraft}>Lưu nháp</Button><Button variant="primary" icon={Send} loading={publishing || saving} onClick={publish}>Publish</Button></div>
      </div>
      <Drawer open={versionsOpen} onClose={() => setVersionsOpen(false)} title="Lịch sử phiên bản" description="Mỗi lần publish tạo một phiên bản bất biến. Khôi phục sẽ đưa phiên bản cũ vào bản nháp để bạn kiểm tra trước." wide>
        {versionsLoading ? <div className="page-loading"><span className="spinner" />Đang tải lịch sử…</div> : versions.length === 0 ? <div className="empty"><div className="empty-title">Chưa có phiên bản publish nào</div><p className="empty-desc">Publish cấu hình lần đầu để tạo phiên bản v1.</p></div> : versions.map((version, index) => (
          <div className="version-item" key={version.id}>
            <div className="row between top"><div><div className="row" style={{ gap: 7 }}><span className="version-tag">v{version.version}</span>{index === 0 && version.version === bot.publishedVersion && <Badge tone="success">Đang dùng</Badge>}{version.version === bot.publishedVersion && index > 0 && <Badge tone="info">Bản publish hiện tại</Badge>}</div><div className="small" style={{ marginTop: 6 }}>{version.note || 'Không có ghi chú'}</div><div className="tiny muted-2" style={{ marginTop: 3 }}>{formatDate(version.createdAt)} · {version.createdByName}</div></div><div className="row"><Button variant="ghost" size="xs" icon={Eye} onClick={() => openVersion(version)}>Xem</Button><Button variant="secondary" size="xs" icon={RotateCcw} onClick={() => { setRestoreVersion(version); setVersionsOpen(false); }}>Khôi phục</Button></div></div>
          </div>
        ))}
      </Drawer>
      <Modal open={!!versionPreview} onClose={() => setVersionPreview(null)} title={versionPreview ? `Phiên bản v${versionPreview.version}` : ''} description={versionPreview ? `${formatDate(versionPreview.createdAt)} · ${versionPreview.note || 'Không có ghi chú'}` : ''} size="wide" footer={<Button variant="secondary" onClick={() => setVersionPreview(null)}>Đóng</Button>}>
        {versionPreview && <div className="stack"><div className="notice">Bạn đang xem bản chụp cấu hình tại thời điểm publish. Nội dung này không thay đổi khi cấu hình hiện tại được chỉnh sửa.</div><div className="form-grid"><Field label="Nhà cung cấp / model"><div className="small">{versionPreview.config?.ai?.providerId || 'Chưa có'} · {versionPreview.config?.ai?.model || '—'}</div></Field><Field label="Tên hiển thị"><div className="small">{versionPreview.config?.appearance?.title || '—'}</div></Field><Field label="Vai trò"><div className="small break">{versionPreview.config?.instructions?.role || '—'}</div></Field><Field label="Phạm vi"><div className="small break">{versionPreview.config?.instructions?.scope || '—'}</div></Field></div><Field label="Nội dung JSON đã lưu"><textarea className="textarea code tall" readOnly value={JSON.stringify(versionPreview.config, null, 2)} /></Field></div>}
      </Modal>
      <ConfirmDialog open={!!restoreVersion} onClose={() => !restoring && setRestoreVersion(null)} title={restoreVersion ? `Khôi phục phiên bản v${restoreVersion.version}?` : ''} description="Nội dung phiên bản cũ sẽ thay thế bản nháp hiện tại. Bản publish hiện tại vẫn giữ nguyên cho tới khi bạn publish." confirmLabel="Khôi phục vào bản nháp" loading={restoring} onConfirm={restore}>
        <div className="notice warning"><RotateCcw size={15} aria-hidden /><span>Thay đổi chưa lưu trong biểu mẫu hiện tại sẽ bị thay thế. Nếu muốn giữ, hãy đóng hộp thoại và lưu nháp trước.</span></div>
      </ConfirmDialog>
      <UnsavedDialog blocker={blocker} />
    </>
  );
}

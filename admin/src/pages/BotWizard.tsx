import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Circle, Eye, Palette, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { useAsyncData } from '../hooks';
import type { BotDetail, Provider, ProviderDefaults } from '../types';
import { cx, isEmail } from '../utils';
import { Button, Field, Modal, useToast } from '../ui';

const steps = [
  { label: 'Tên & website', description: 'Thông tin cơ bản' },
  { label: 'Cấu hình AI', description: 'Nhà cung cấp và model' },
  { label: 'Hướng dẫn', description: 'Vai trò, phạm vi, quy tắc' },
  { label: 'Giao diện', description: 'Màu sắc và lời chào' },
  { label: 'Hoàn tất', description: 'Kiểm tra và tạo' }
];

export function BotWizard({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (botId: string, published: boolean) => void }) {
  const toast = useToast();
  const providersState = useAsyncData(() => api<{ providers: Provider[]; defaults: Record<string, ProviderDefaults> }>('/api/providers'), [open]);
  const providers = providersState.data?.providers || [];
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    name: '', websiteUrl: '', providerId: '', model: '', role: '', scope: '', rules: '',
    title: '', primaryColor: '#1f4ed8', position: 'right' as 'right' | 'left', welcomeMessage: ''
  });
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  useEffect(() => {
    if (!open) return;
    setStep(0); setError(''); setForm({ name: '', websiteUrl: '', providerId: '', model: '', role: '', scope: '', rules: '', title: '', primaryColor: '#1f4ed8', position: 'right', welcomeMessage: '' });
  }, [open]);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm(prev => ({ ...prev, [key]: value }));
  const selectedProvider = providers.find(p => p.id === form.providerId);
  const stepErrors = useMemo(() => {
    const errors: string[] = [];
    if (step === 0) {
      if (form.name.trim().length < 2) errors.push('Tên chatbot cần ít nhất 2 ký tự.');
      try { const url = new URL(/^[a-z]+:\/\//i.test(form.websiteUrl) ? form.websiteUrl : `https://${form.websiteUrl}`); if (!['https:', 'http:'].includes(url.protocol)) errors.push('Website phải là URL hợp lệ.'); } catch { errors.push('Nhập website hợp lệ, ví dụ https://example.com.'); }
    }
    return errors;
  }, [step, form.name, form.websiteUrl]);
  const next = () => { if (stepErrors.length) { setError(stepErrors[0]); return; } setError(''); setStep(value => Math.min(steps.length - 1, value + 1)); };
  const create = async (publish: boolean) => {
    setError('');
    if (form.name.trim().length < 2) { setStep(0); setError('Tên chatbot cần ít nhất 2 ký tự.'); return; }
    setWorking(true);
    try {
      const config: any = {};
      if (form.providerId || form.model) config.ai = { providerId: form.providerId || null, model: form.model.trim() };
      if (form.role || form.scope || form.rules) config.instructions = { ...(form.role ? { role: form.role } : {}), ...(form.scope ? { scope: form.scope } : {}), ...(form.rules ? { rules: form.rules } : {}) };
      if (form.welcomeMessage) config.conversation = { welcomeMessage: form.welcomeMessage };
      config.appearance = { title: form.title.trim() || form.name.trim(), primaryColor: form.primaryColor, position: form.position };
      const created = await api<{ bot: BotDetail }>('/api/bots', { method: 'POST', body: JSON.stringify({ name: form.name.trim(), websiteUrl: form.websiteUrl.trim(), aiProviderId: form.providerId || null, aiModel: form.model.trim(), config }) });
      let published = false;
      if (publish) {
        try { await api(`/api/bots/${created.bot.id}/publish`, { method: 'POST', body: JSON.stringify({ note: 'Tạo từ onboarding' }) }); published = true; }
        catch (publishError) { toast.error(publishError instanceof Error ? publishError.message : 'Chatbot đã được tạo nháp nhưng chưa thể publish.'); onCreated(created.bot.id, false); return; }
      }
      onCreated(created.bot.id, published);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Không thể tạo chatbot.'); }
    finally { setWorking(false); }
  };
  const canPublish = Boolean(form.providerId && form.model.trim() && providers.find(p => p.id === form.providerId)?.hasKey);
  const footer = (
    <>
      {step > 0 && <Button variant="secondary" icon={ChevronLeft} onClick={() => { setError(''); setStep(value => value - 1); }} disabled={working}>Quay lại</Button>}
      <span className="grow" />
      {step < steps.length - 1 && <Button variant="ghost" onClick={() => { setError(''); setStep(value => value + 1); }} disabled={working}>Bỏ qua bước này</Button>}
      {step < steps.length - 1 ? <Button variant="primary" icon={ChevronRight} onClick={next}>Tiếp tục</Button> : <><Button variant="secondary" loading={working} onClick={() => create(false)}>Chỉ tạo bản nháp</Button><Button variant="primary" loading={working} icon={Check} disabled={!canPublish} title={!canPublish ? 'Cần nhà cung cấp AI có API key và model để publish' : undefined} onClick={() => create(true)}>Tạo & publish</Button></>}
    </>
  );
  return (
    <Modal open={open} onClose={() => { if (!working) onClose(); }} title="Tạo chatbot mới" description="Bạn có thể bỏ qua bất kỳ bước nào và hoàn tất cấu hình sau. Chatbot mới luôn bắt đầu ở trạng thái bản nháp." size="xl" footer={footer}>
      <div className="wizard-grid">
        <div>
          {error && <div className="error-box" role="alert" style={{ marginBottom: 14 }}>{error}</div>}
          {step === 0 && <div className="stack"><div><h3 className="section-title">Chatbot này dùng cho website nào?</h3><p className="section-desc">Tên giúp bạn phân biệt các chatbot trong hệ thống; website dùng để xác định domain đầu tiên được phép nhúng.</p></div><div className="form-grid"><Field label="Tên chatbot" className="span-2" htmlFor="wiz-name"><input id="wiz-name" className="input" value={form.name} maxLength={80} onChange={event => set('name', event.target.value)} placeholder="Ví dụ: Trợ lý thời trang" autoFocus /></Field><Field label="Website" className="span-2" htmlFor="wiz-website" hint="Đây cũng là domain mặc định trong Installation. Có thể thêm domain khác sau."><input id="wiz-website" className="input" value={form.websiteUrl} onChange={event => set('websiteUrl', event.target.value)} placeholder="https://example.com" inputMode="url" /></Field></div></div>}
          {step === 1 && <div className="stack"><div><h3 className="section-title">Chọn nhà cung cấp và model</h3><p className="section-desc">API key được quản lý tập trung tại Settings hoặc dùng key riêng trong cấu hình AI. Không bắt buộc hoàn tất ở bước này.</p></div>{providersState.loading && !providersState.data ? <div className="page-loading" style={{ minHeight: 140 }}><span className="spinner" />Đang tải nhà cung cấp…</div> : providers.length === 0 ? <div className="notice warning"><ShieldCheck size={15} aria-hidden /><span>Chưa có nhà cung cấp AI. Bạn vẫn có thể tạo bản nháp, sau đó vào <strong>Cài đặt → Nhà cung cấp AI</strong> để thêm DeepSeek, OpenAI, Gemini, Anthropic hoặc endpoint tương thích OpenAI.</span></div> : <div className="form-grid"><Field label="Nhà cung cấp AI" className="span-2" htmlFor="wiz-provider"><select id="wiz-provider" className="select" value={form.providerId} onChange={event => { const id = event.target.value; const provider = providers.find(p => p.id === id); set('providerId', id); if (!form.model && provider?.defaultModel) set('model', provider.defaultModel); }}><option value="">Cấu hình sau</option>{providers.map(provider => <option key={provider.id} value={provider.id}>{provider.name} · {provider.type}{provider.hasKey ? '' : ' (chưa có key)'}</option>)}</select></Field><Field label="Model" className="span-2" htmlFor="wiz-model" hint={selectedProvider ? `Gợi ý mặc định: ${selectedProvider.defaultModel || 'chưa có'}. Có thể nhập tên model bất kỳ mà nhà cung cấp hỗ trợ.` : 'Nhập tên model sau khi chọn nhà cung cấp.'}><input id="wiz-model" className="input" value={form.model} onChange={event => set('model', event.target.value)} placeholder={selectedProvider?.defaultModel || 'deepseek-flash'} autoComplete="off" /></Field></div>}</div>}
          {step === 2 && <div className="stack"><div><h3 className="section-title">Hướng dẫn cho chatbot</h3><p className="section-desc">Bạn có thể để trống để dùng hướng dẫn mặc định an toàn. Các trường này được ghép thành System Prompt khi gọi model.</p></div><Field label="Vai trò" htmlFor="wiz-role" hint="Chatbot là ai và phục vụ khách theo cách nào?"><textarea id="wiz-role" className="textarea" value={form.role} onChange={event => set('role', event.target.value)} placeholder="Ví dụ: Bạn là trợ lý tư vấn thời trang của cửa hàng…" /></Field><Field label="Phạm vi tư vấn" htmlFor="wiz-scope"><textarea id="wiz-scope" className="textarea" value={form.scope} onChange={event => set('scope', event.target.value)} placeholder="Ví dụ: Chỉ tư vấn sản phẩm, chính sách đổi trả, vận chuyển và bảo hành…" /></Field><Field label="Quy tắc trả lời bổ sung" htmlFor="wiz-rules"><textarea id="wiz-rules" className="textarea" value={form.rules} onChange={event => set('rules', event.target.value)} placeholder="Giọng điệu, xưng hô, điều cần tránh…" /></Field><div className="notice info"><Eye size={15} aria-hidden /><span>Sau khi tạo, bạn có thể tinh chỉnh đầy đủ quy tắc, chủ đề cấm, cách xử lý khi thiếu thông tin và quy tắc chuyển nhân viên trong tab <strong>AI Configuration</strong>.</span></div></div>}
          {step === 3 && <div className="stack"><div><h3 className="section-title">Giao diện ban đầu</h3><p className="section-desc">Có thể thay đổi toàn bộ màu sắc, kích thước, kênh liên hệ và quy tắc hiển thị trong tab Appearance.</p></div><div className="form-grid"><Field label="Tên hiển thị trên widget" htmlFor="wiz-title"><input id="wiz-title" className="input" value={form.title} onChange={event => set('title', event.target.value)} placeholder={form.name || 'Trợ lý tư vấn'} maxLength={80} /></Field><Field label="Màu chủ đạo" htmlFor="wiz-color"><div className="input-affix"><input type="color" value={form.primaryColor} onChange={event => set('primaryColor', event.target.value)} aria-label="Chọn màu chủ đạo" /><input id="wiz-color" value={form.primaryColor} onChange={event => set('primaryColor', event.target.value)} maxLength={7} /></div></Field><Field label="Lời chào" className="span-2" htmlFor="wiz-welcome"><textarea id="wiz-welcome" className="textarea" value={form.welcomeMessage} onChange={event => set('welcomeMessage', event.target.value)} placeholder="Xin chào! Tôi có thể giúp gì cho bạn?" maxLength={500} /></Field><Field label="Vị trí widget"><div className="segmented" role="group" aria-label="Vị trí widget"><button type="button" className={form.position === 'right' ? 'active' : ''} onClick={() => set('position', 'right')}>Góc phải</button><button type="button" className={form.position === 'left' ? 'active' : ''} onClick={() => set('position', 'left')}>Góc trái</button></div></Field></div></div>}
          {step === 4 && <div className="stack"><div><h3 className="section-title">Sẵn sàng tạo chatbot</h3><p className="section-desc">Kiểm tra nhanh thông tin trước khi tạo. Bạn có thể tạo bản nháp hoặc publish ngay nếu AI đã được cấu hình.</p></div><div className="panel"><div className="panel-pad"><dl className="kv"><dt>Tên chatbot</dt><dd>{form.name || '—'}</dd></dl><dl className="kv"><dt>Website</dt><dd>{form.websiteUrl || '—'}</dd></dl><dl className="kv"><dt>Nhà cung cấp AI</dt><dd>{selectedProvider?.name || 'Cấu hình sau'}</dd></dl><dl className="kv"><dt>Model</dt><dd>{form.model || '—'}</dd></dl><dl className="kv"><dt>Màu chủ đạo</dt><dd>{form.primaryColor}</dd></dl><dl className="kv"><dt>Vị trí</dt><dd>{form.position === 'right' ? 'Góc phải' : 'Góc trái'}</dd></dl></div></div>{!canPublish && <div className="notice warning"><ShieldCheck size={15} aria-hidden /><span>Chưa thể publish ngay: cần nhà cung cấp AI có API key và tên model. Bạn có thể chọn <strong>Chỉ tạo bản nháp</strong>, hoàn tất cấu hình rồi publish sau.</span></div>}<div className="notice info"><Check size={15} aria-hidden /><span>Sau khi tạo, bạn sẽ được đưa đến trang của chatbot để kiểm thử trong Playground, publish cấu hình và lấy mã nhúng.</span></div></div>}
        </div>
        <aside aria-label="Các bước tạo chatbot">
          <div className="step-list">
            {steps.map((item, index) => (
              <button key={item.label} type="button" className={cx('step-btn', index === step && 'active', index < step && 'done')} onClick={() => { if (!working) { setError(''); setStep(index); } }} aria-current={index === step ? 'step' : undefined}>
                <span className="step-num">{index < step ? <Check size={12} /> : index + 1}</span>
                <span><span style={{ display: 'block' }}>{item.label}</span><span className="tiny muted-2" style={{ display: 'block', marginTop: 1 }}>{item.description}</span></span>
              </button>
            ))}
          </div>
          <div className="hint" style={{ marginTop: 16 }}>Không cần hoàn tất tất cả bước. Bản nháp được lưu ngay sau khi tạo và có thể tiếp tục cấu hình sau.</div>
        </aside>
      </div>
    </Modal>
  );
}

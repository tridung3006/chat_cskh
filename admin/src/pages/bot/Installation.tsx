import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Clock3, Code2, Copy, ExternalLink, Globe2, Plus, RefreshCw, ShieldCheck, Trash2, Wifi } from 'lucide-react';
import { api } from '../../api';
import { useAsyncData, useDocumentTitle } from '../../hooks';
import type { BotDetail, DomainInfo } from '../../types';
import { cx, formatDate, formatRelative, hostname } from '../../utils';
import { Badge, Button, ConfirmDialog, CopyButton, EmptyState, ErrorBlock, Field, IconButton, SkeletonRows, StatusBadge, useToast } from '../../ui';
import { useBot } from '../../components/BotLayout';

const platforms = [
  { name: 'Website HTML thông thường', text: 'Mở tệp HTML của template, dán mã ngay trước thẻ đóng </head>.' },
  { name: 'WordPress', text: 'Dùng plugin chèn header/footer (như “WPCode”) hoặc theme header.php; dán mã trong khu vực <head>.' },
  { name: 'Shopify', text: 'Online Store → Themes → Edit code → theme.liquid; dán trước </head> trong thẻ <head>.' },
  { name: 'Haravan', text: 'Giao diện → Chỉnh sửa mã nguồn → layout/theme.liquid; dán trước </head>.' },
  { name: 'Magento', text: 'Content → Design → Configuration → HTML Head → Scripts and Style Sheets; thêm script và lưu.' },
  { name: 'Mọi CMS khác', text: 'Tìm mục Custom code / Header scripts / Google Tag Manager và thêm script vào vị trí trước </head>.' }
];

export function Installation() {
  const { bot, reload: reloadBot } = useBot();
  useDocumentTitle(`${bot.name} · Cài đặt mã nhúng`);
  const toast = useToast();
  const state = useAsyncData(() => api<{ installation: { embedCode: string; widgetId: string; scriptUrl: string; domains: DomainInfo[]; published: boolean; enabled: boolean } }>(`/api/bots/${bot.id}/installation`), [bot.id]);
  const [domain, setDomain] = useState('');
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkingResult, setCheckingResult] = useState<any | null>(null);
  const [removeTarget, setRemoveTarget] = useState<DomainInfo | null>(null);
  const [removing, setRemoving] = useState(false);
  const info = state.data?.installation;
  const domains = info?.domains || [];
  const editable = bot.canEdit && bot.status !== 'archived';
  useEffect(() => { setCheckingResult(null); setDomain(''); }, [bot.id]);
  const add = async () => {
    if (!domain.trim()) { toast.error('Nhập domain hoặc URL website, ví dụ https://example.com.'); return; }
    setAdding(true);
    try { await api(`/api/bots/${bot.id}/domains`, { method: 'POST', body: JSON.stringify({ origin: domain.trim() }) }); toast.success('Đã thêm domain vào danh sách được phép.'); setDomain(''); await state.reload(true); await reloadBot(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể thêm domain.'); }
    finally { setAdding(false); }
  };
  const remove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try { await api(`/api/bots/${bot.id}/domains`, { method: 'DELETE', body: JSON.stringify({ origin: removeTarget.origin }) }); toast.success(`Đã xóa ${removeTarget.origin} khỏi danh sách.`); setRemoveTarget(null); await state.reload(true); await reloadBot(true); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể xóa domain.'); }
    finally { setRemoving(false); }
  };
  const check = async () => {
    setChecking(true);
    try { const data = await api<any>(`/api/bots/${bot.id}/installation/check`, { method: 'POST' }); setCheckingResult(data.checks); await state.reload(true); toast[data.checks.published && data.checks.enabled ? 'success' : 'info'](data.checks.published && data.checks.enabled ? 'Backend đã sẵn sàng nhận kết nối widget.' : 'Backend chưa sẵn sàng: cần publish và bật chatbot.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Không thể kiểm tra kết nối.'); }
    finally { setChecking(false); }
  };
  const anyConnected = domains.some(item => item.lastConnectedAt);
  const ready = Boolean(info?.published && info?.enabled);
  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title" style={{ fontSize: 20 }}>Cài đặt mã nhúng</h2><p className="page-desc">Một đoạn mã duy nhất cho mỗi chatbot. Chỉ cần dán một lần; mọi thay đổi cấu hình sau này được áp dụng khi bạn publish.</p></div>
        <div className="page-actions"><Button variant="secondary" icon={RefreshCw} onClick={() => state.reload()} loading={state.loading}>Làm mới</Button><Button variant="secondary" icon={Wifi} onClick={check} loading={checking}>Kiểm tra kết nối widget</Button></div>
      </div>
      {state.error && <div style={{ marginBottom: 14 }}><ErrorBlock message={state.error.message} onRetry={() => state.reload()} /></div>}
      {info && !ready && <div className="notice warning" style={{ marginBottom: 14 }}><AlertCircle size={15} aria-hidden /><span className="grow">{!info.published ? 'Chatbot chưa có phiên bản publish nào — widget sẽ chưa hiển thị.' : 'Chatbot đang tắt hoặc ở bản nháp — widget sẽ chưa hiển thị với khách.'} {bot.canEdit && <Link className="text-link" to={!info.published ? `/bots/${bot.id}/ai` : `/bots/${bot.id}`}>{!info.published ? 'Đi đến cấu hình AI để publish' : 'Bật chatbot trong Tổng quan'}</Link>}</span></div>}
      <div className="metrics-strip cols-4">
        <div className="metric"><div className="metric-label">Trạng thái widget</div><div className="metric-value" style={{ fontSize: 17, marginTop: 10 }}><StatusBadge status={!info ? 'draft' : ready ? 'active' : info.published ? 'disabled' : 'draft'} /></div><div className="metric-sub">{ready ? 'Sẵn sàng phục vụ trên website' : 'Chưa sẵn sàng cho khách'}</div></div>
        <div className="metric"><div className="metric-label">Phiên bản cấu hình</div><div className="metric-value">{bot.publishedVersion ? `v${bot.publishedVersion}` : '—'}</div><div className="metric-sub">{bot.publishedAt ? `Publish ${formatRelative(bot.publishedAt)}` : 'Chưa publish'}</div></div>
        <div className="metric"><div className="metric-label">Domain được phép</div><div className="metric-value">{domains.length}</div><div className="metric-sub">{domains.filter(item => item.lastConnectedAt).length} domain đã ghi nhận kết nối</div></div>
        <div className="metric"><div className="metric-label">Kết nối gần nhất</div><div className="metric-value" style={{ fontSize: 16, marginTop: 10 }}>{anyConnected ? formatRelative(domains.filter(item => item.lastConnectedAt).sort((a, b) => String(b.lastConnectedAt).localeCompare(String(a.lastConnectedAt)))[0].lastConnectedAt) : 'Chưa có'}</div><div className="metric-sub">{anyConnected ? 'Từ trình duyệt thật trên domain' : 'Chưa ghi nhận trình duyệt nào'}</div></div>
      </div>
      {checkingResult && <div className={cx('notice', checkingResult.published && checkingResult.enabled ? 'success' : 'warning')} style={{ marginBottom: 14 }}><ShieldCheck size={15} aria-hidden /><span><strong>Kết quả kiểm tra backend:</strong> Widget ID hợp lệ {checkingResult.widgetIdValid ? '✓' : '✗'} · Tệp widget tồn tại {checkingResult.scriptFilePresent ? '✓' : '✗'} · Đã publish {checkingResult.published ? '✓' : '✗'} · Đang bật {checkingResult.enabled ? '✓' : '✗'} · {checkingResult.domainCount} domain hợp lệ. <span className="muted">Lần kiểm tra này không thể thay thế việc mở website thật để ghi nhận kết nối từ trình duyệt.</span></span></div>}
      <div className="two-col">
        <div className="stack">
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Mã nhúng của {bot.name}</h2><p className="section-desc">Dán đoạn mã dưới đây ngay trước thẻ đóng <code>&lt;/head&gt;</code> của website. Không cần cài package hay chỉnh sửa backend của website.</p></div><Code2 size={17} className="muted" aria-hidden /></div>
            <div className="panel-pad stack sm">
              {state.loading && !info ? <div className="skeleton" style={{ height: 110 }} /> : <pre className="embed-code">{info?.embedCode}</pre>}
              <div className="row wrap between"><CopyButton text={info?.embedCode || ''} label="Sao chép mã nhúng" /><span className="row tiny muted" style={{ gap: 4 }}><ShieldCheck size={12} />Không chứa API key hay System Prompt</span></div>
              <div className="hint">Mã chỉ chứa URL tới widget và Public Widget ID <code>{bot.widgetId}</code>. Không thay đổi mã này khi cập nhật cấu hình chatbot; chỉ cần publish bản mới.</div>
            </div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Allowed Domains</h2><p className="section-desc">Backend chỉ chấp nhận yêu cầu widget từ đúng origin trong danh sách này. Mỗi chatbot có danh sách riêng.</p></div><Globe2 size={17} className="muted" aria-hidden /></div>
            <div className="panel-pad stack sm">
              <form className="row wrap" onSubmit={event => { event.preventDefault(); add(); }}>
                <div className="grow" style={{ minWidth: 200 }}><label className="label" htmlFor="allow-domain">Thêm domain được phép</label><input id="allow-domain" className="input" value={domain} onChange={event => setDomain(event.target.value)} placeholder="https://example.com" disabled={!editable} inputMode="url" /></div>
                <Button variant="secondary" type="submit" icon={Plus} loading={adding} disabled={!editable} style={{ marginTop: 20 }}>Thêm domain</Button>
              </form>
              <div className="hint">Chỉ nhập origin (scheme + domain), ví dụ https://shop.example.com. Không cần đường dẫn. Subdomain phải được thêm riêng nếu khác origin. HTTP chỉ cho phép với localhost khi bật rõ cấu hình phát triển.</div>
              <hr className="divider tight" />
              {state.loading && !info ? <SkeletonRows rows={2} /> : domains.length === 0 ? <EmptyState icon={Globe2} title="Chưa có domain nào" description="Thêm domain của website để cho phép widget gọi backend. Nếu không có domain, widget từ chối mọi yêu cầu." /> : domains.map(item => (
                <div key={item.origin} className="row top between" style={{ gap: 12, padding: '9px 0', borderBottom: '1px solid #eef0f2' }}>
                  <div className="row top" style={{ gap: 9, minWidth: 0 }}><span className="provider-logo"><Globe2 size={15} /></span><div style={{ minWidth: 0 }}><div className="strong small break">{item.origin}</div><div className="tiny muted" style={{ marginTop: 3 }}>{item.lastConnectedAt ? `Kết nối lần cuối ${formatDate(item.lastConnectedAt)}` : 'Chưa ghi nhận kết nối từ trình duyệt'}{item.lastCheckedAt ? ` · Kiểm tra ${formatRelative(item.lastCheckedAt)}` : ''}</div></div></div>
                  <div className="row" style={{ flexShrink: 0 }}><Badge tone={item.lastConnectedAt ? 'success' : 'neutral'} dot>{item.lastConnectedAt ? 'Đã kết nối' : 'Chờ kết nối'}</Badge>{editable && <IconButton icon={Trash2} label={`Xóa domain ${item.origin}`} onClick={() => setRemoveTarget(item)} />}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
        <div className="stack">
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Hướng dẫn cài đặt</h2><p className="section-desc">Bốn bước để đưa chatbot lên website thật.</p></div></div>
            <div className="panel-pad"><div className="install-steps"><div className="install-step"><div><div className="strong small">Sao chép mã nhúng</div><div className="hint" style={{ margin: 0 }}>Dùng nút “Sao chép mã nhúng” ở cột bên trái; không chỉnh sửa mã.</div></div></div><div className="install-step"><div><div className="strong small">Dán trước thẻ đóng &lt;/head&gt;</div><div className="hint" style={{ margin: 0 }}>Dán vào template, theme hoặc mục custom header scripts của website.</div></div></div><div className="install-step"><div><div className="strong small">Publish cấu hình và bật chatbot</div><div className="hint" style={{ margin: 0 }}>Widget chỉ phục vụ khi chatbot ở trạng thái hoạt động và đã có bản publish. Mọi cập nhật sau đó áp dụng không cần đổi mã.</div></div></div><div className="install-step"><div><div className="strong small">Mở website, tải lại trang và kiểm tra</div><div className="hint" style={{ margin: 0 }}>Nút chat sẽ xuất hiện theo quy tắc hiển thị. Gửi thử một câu hỏi; khi đó domain sẽ chuyển sang “Đã kết nối”.</div></div></div></div></div>
          </section>
          <section className="panel">
            <div className="panel-head"><div><h2 className="section-title">Theo nền tảng website</h2><p className="section-desc">Vị trí chèn mã tùy giao diện và phiên bản; hướng dẫn dưới đây là gợi ý phổ biến.</p></div></div>
            <div className="panel-pad" style={{ paddingTop: 12 }}><div className="platform-list">{platforms.map(platform => <div key={platform.name} className="platform-item"><div className="platform-name">{platform.name}</div><p>{platform.text}</p></div>)}</div></div>
          </section>
          <section className="panel panel-pad">
            <div className="row top" style={{ gap: 10 }}><ShieldCheck size={18} style={{ color: 'var(--success)', marginTop: 1 }} aria-hidden /><div><h3 className="section-title">Cách widget được bảo vệ</h3><div className="stack xs" style={{ marginTop: 7 }}><div className="small muted">Widget dùng Shadow DOM để CSS và JavaScript không xung đột với website. Nó tải bất đồng bộ, không chặn trang và tự ẩn nếu backend gặp lỗi.</div><div className="small muted">Public Widget ID không phải khóa bí mật. Backend kiểm tra domain, rate limit theo IP/phiên/chatbot, ngân sách và chỉ trả cấu hình công khai; API key và System Prompt không bao giờ gửi ra client.</div><div className="small muted">Hội thoại của mỗi chatbot được lưu tách biệt bằng Bot ID. Không có endpoint công khai nào cho phép đọc hội thoại nếu không có mã truy cập phiên.</div></div></div></div>
          </section>
        </div>
      </div>
      <ConfirmDialog open={!!removeTarget} onClose={() => !removing && setRemoveTarget(null)} title="Xóa domain khỏi danh sách?" description={removeTarget ? `${removeTarget.origin} sẽ không còn được phép tải hoặc gọi widget của chatbot này.` : ''} confirmLabel="Xóa domain" danger loading={removing} onConfirm={remove}>
        <div className="notice warning"><AlertCircle size={15} aria-hidden /><span>Nếu website đang dùng mã nhúng trên domain này, widget sẽ ngừng hoạt động ngay sau khi xóa.</span></div>
      </ConfirmDialog>
    </>
  );
}

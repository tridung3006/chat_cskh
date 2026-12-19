import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, LockKeyhole, MessageSquareText, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth';
import { useDocumentTitle } from '../hooks';
import { Button, Field } from '../ui';

export function Login() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  useDocumentTitle('Đăng nhập');
  if (!loading && user) return <Navigate to="/" replace />;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) { setError('Vui lòng nhập email và mật khẩu.'); return; }
    setSubmitting(true); setError('');
    try {
      await login(email.trim(), password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== '/login' ? from : '/', { replace: true });
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Không thể đăng nhập.'); }
    finally { setSubmitting(false); }
  };
  return (
    <div className="login-page">
      <div className="login-form-side">
        <a className="brand" href="/admin/" aria-label="Chat Studio">
          <span className="brand-mark"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden><path d="M2.5 3.2h11v7.3H7.2L4 12.8v-2.3H2.5V3.2Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round"/><path d="M5.3 6.1h5.4M5.3 8.2h3.4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round"/></svg></span>
          <span>Chat Studio</span>
        </a>
        <div className="login-form-wrap">
          <div className="login-dots" aria-hidden><span /><span /><span /></div>
          <h1 className="login-title">Đăng nhập quản trị</h1>
          <p className="login-desc">Quản lý chatbot, kiến thức và hội thoại của doanh nghiệp trong một không gian tập trung.</p>
          <form onSubmit={submit} noValidate>
            <div className="stack">
              <Field label="Email" htmlFor="login-email">
                <input id="login-email" className="input" type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} placeholder="ban@doanhnghiep.vn" autoFocus />
              </Field>
              <Field label="Mật khẩu" htmlFor="login-password">
                <input id="login-password" className="input" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="Nhập mật khẩu" />
              </Field>
              {error && <div className="error-box" role="alert">{error}</div>}
              <Button type="submit" variant="primary" loading={submitting} icon={ArrowRight} className="btn-block" style={{ height: 38 }}>Đăng nhập</Button>
            </div>
          </form>
          <p className="hint" style={{ marginTop: 16 }}><LockKeyhole size={12} style={{ verticalAlign: -2, marginRight: 4 }} aria-hidden />Phiên đăng nhập được bảo vệ bằng cookie HttpOnly. Không có tài khoản mặc định.</p>
        </div>
        <div className="login-foot">Chat Studio 2.0 · Nền tảng chatbot tự lưu trữ</div>
      </div>
      <div className="login-art" aria-hidden>
        <div className="login-art-inner">
          <div className="login-art-card">
            <div className="login-art-top"><MessageSquareText size={15} /><span>Trợ lý tư vấn · Website chính thức</span><span className="badge success" style={{ marginLeft: 'auto' }}><span className="dot" />Trực tuyến</span></div>
            <div className="login-art-body">
              <div className="login-art-bubble">Xin chào! Tôi có thể giúp gì cho bạn hôm nay?</div>
              <div className="login-art-bubble user">Chính sách đổi trả trong bao nhiêu ngày?</div>
              <div className="login-art-bubble">Sản phẩm được đổi trả trong vòng 30 ngày nếu còn nguyên tem mác và hóa đơn mua hàng.</div>
              <div className="row wrap" style={{ paddingTop: 4 }}>
                <span className="badge neutral">Nguồn: Chính sách đổi trả</span>
                <span className="badge success"><ShieldCheck size={12} />Có trích dẫn</span>
              </div>
            </div>
          </div>
          <p className="login-art-caption"><strong>Mỗi website một trợ lý riêng.</strong> Cấu hình, kiến thức, giao diện và lịch sử hội thoại được tách biệt theo từng chatbot; chỉ cần dán một đoạn mã vào website để bắt đầu.</p>
        </div>
      </div>
    </div>
  );
}

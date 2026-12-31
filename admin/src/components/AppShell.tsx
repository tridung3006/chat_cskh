import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BarChart3, Bot, ChevronRight, ClipboardList, LayoutDashboard, LogOut, Menu, MessageSquare, PanelLeftClose, PanelLeftOpen, Settings } from 'lucide-react';
import { useAuth } from '../auth';
import { cx } from '../utils';
import { IconButton } from '../ui';

const navigation = [
  { to: '/', label: 'Tổng quan', icon: LayoutDashboard, end: true },
  { to: '/chatbots', label: 'Chatbots', icon: Bot },
  { to: '/conversations', label: 'Hội thoại', icon: MessageSquare },
  { to: '/leads', label: 'Customer Leads', icon: ClipboardList },
  { to: '/analytics', label: 'Phân tích', icon: BarChart3 },
  { to: '/settings', label: 'Cài đặt', icon: Settings }
];

const roleLabel = { owner: 'Chủ sở hữu', admin: 'Quản trị viên', agent: 'Thành viên' };
const crumbLabel = (pathname: string) => {
  if (pathname === '/') return 'Tổng quan';
  if (pathname.startsWith('/bots/')) return 'Chatbot';
  if (pathname.startsWith('/chatbots')) return 'Chatbots';
  if (pathname.startsWith('/conversations')) return 'Hội thoại';
  if (pathname.startsWith('/leads')) return 'Customer Leads';
  if (pathname.startsWith('/analytics')) return 'Phân tích';
  if (pathname.startsWith('/settings')) return 'Cài đặt';
  return 'Chat Studio';
};

function Brand() {
  return (
    <NavLink to="/" className="brand" aria-label="Chat Studio – Tổng quan">
      <span className="brand-mark"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden><path d="M2.5 3.2h11v7.3H7.2L4 12.8v-2.3H2.5V3.2Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round"/><path d="M5.3 6.1h5.4M5.3 8.2h3.4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round"/></svg></span>
      <span className="brand-text">Chat Studio</span>
    </NavLink>
  );
}

export function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('cs_sidebar_collapsed') === '1');
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => { localStorage.setItem('cs_sidebar_collapsed', collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  const signOut = async () => { await logout(); navigate('/login', { replace: true }); };
  if (!user) return null;
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'AD';
  return (
    <div className={cx('app-shell', collapsed && 'collapsed', mobileOpen && 'mobile-open')}>
      {mobileOpen && <button type="button" className="sidebar-backdrop" aria-label="Đóng thanh điều hướng" onClick={() => setMobileOpen(false)} />}
      <aside className="sidebar" aria-label="Điều hướng chính">
        <div className="sidebar-head">
          <Brand />
          <IconButton icon={collapsed ? PanelLeftOpen : PanelLeftClose} label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'} className="sidebar-collapse desktop-only" onClick={() => setCollapsed(value => !value)} />
        </div>
        <div className="sidebar-scroll">
          <div className="nav-section-title">Không gian làm việc</div>
          <nav aria-label="Menu chính">
            {navigation.map(item => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => cx('nav-link', isActive && 'active')} title={collapsed ? item.label : undefined}>
                <item.icon size={16} strokeWidth={1.75} aria-hidden /><span className="nav-label">{item.label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="sidebar-foot">
          <span className="user-avatar" aria-hidden>{initials}</span>
          <div className="user-meta">
            <div className="user-name">{user.name}</div>
            <div className="user-role">{roleLabel[user.role]}</div>
          </div>
          <IconButton icon={LogOut} label="Đăng xuất" onClick={signOut} />
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <IconButton icon={Menu} label="Mở thanh điều hướng" className="mobile-only" onClick={() => setMobileOpen(true)} />
            <div className="topbar-breadcrumbs">
              <span>Không gian làm việc</span><ChevronRight size={12} aria-hidden /><strong>{crumbLabel(location.pathname)}</strong>
            </div>
          </div>
          <div className="topbar-right">
            <span className="badge neutral desktop-only" title="Ứng dụng tự lưu trữ, dữ liệu nằm trên máy chủ của bạn">Tự lưu trữ</span>
          </div>
        </header>
        <main className="content"><Outlet /></main>
      </div>
    </div>
  );
}

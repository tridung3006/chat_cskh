import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { Bot, ChevronDown, PanelLeft, Settings2 } from 'lucide-react';
import { api } from '../api';
import { useAsyncData, useDocumentTitle } from '../hooks';
import type { BotDetail, BotSummary } from '../types';
import { cx, hostname, statusLabel } from '../utils';
import { ErrorBlock, LoadingBlock, StatusBadge } from '../ui';

export interface BotContextValue {
  bot: BotDetail;
  reload: (quiet?: boolean) => Promise<void>;
  setBot: (bot: BotDetail) => void;
}
export function useBot() { return useOutletContext<BotContextValue>(); }

const tabs = [
  { path: '', label: 'Tổng quan', end: true },
  { path: 'ai', label: 'Cấu hình AI' },
  { path: 'knowledge', label: 'Knowledge Base' },
  { path: 'appearance', label: 'Giao diện' },
  { path: 'playground', label: 'Playground' },
  { path: 'conversations', label: 'Hội thoại' },
  { path: 'leads', label: 'Customer Leads' },
  { path: 'lead-capture', label: 'Lead Capture Form' },
  { path: 'analytics', label: 'Phân tích' },
  { path: 'installation', label: 'Cài đặt mã nhúng' },
  { path: 'cache', label: 'Cache AI' },
  { path: 'settings', label: 'Thiết lập' }
];

export function BotLayout() {
  const { botId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const state = useAsyncData(() => api<{ bot: BotDetail }>(`/api/bots/${botId}`), [botId]);
  const botsState = useAsyncData(() => api<{ bots: BotSummary[] }>('/api/bots'), [botId]);
  const bot = state.data?.bot || null;
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);
  useDocumentTitle(bot?.name || 'Chatbot');
  useEffect(() => {
    if (!switcherOpen) return;
    const onPointer = (event: PointerEvent) => { if (!switcherRef.current?.contains(event.target as Node)) setSwitcherOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setSwitcherOpen(false); };
    document.addEventListener('pointerdown', onPointer); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [switcherOpen]);
  if (state.loading && !bot) return <LoadingBlock label="Đang tải chatbot…" />;
  if (state.error || !bot) return <ErrorBlock message={state.error?.message || 'Không tìm thấy chatbot hoặc bạn không có quyền truy cập.'} />;
  const reload = async (quiet = false) => { await state.reload(quiet); await botsState.reload(true); };
  const setBot = (next: BotDetail) => state.setData({ bot: next });
  const suffix = location.pathname.split(`/bots/${botId}`)[1]?.replace(/^\//, '') || '';
  const currentSection = tabs.find(tab => tab.path && suffix === tab.path)?.path || '';
  const switchTo = (id: string) => { setSwitcherOpen(false); if (id !== bot.id) navigate(`/bots/${id}${currentSection ? `/${currentSection}` : ''}`); };
  return (
    <>
      <div className="bot-context">
        <span className="bot-avatar lg" aria-hidden>{bot.assetUrls.avatar ? <img src={bot.assetUrls.avatar} alt="" /> : bot.name.slice(0, 1).toUpperCase()}</span>
        <div className="bot-selector-wrap" ref={switcherRef}>
          <button type="button" className="bot-selector-btn" aria-haspopup="listbox" aria-expanded={switcherOpen} onClick={() => setSwitcherOpen(value => !value)}>
            <span className="name">{bot.name}</span><ChevronDown size={15} strokeWidth={1.8} className="muted" aria-hidden />
          </button>
          {switcherOpen && (
            <div className="menu left" role="listbox" aria-label="Chuyển nhanh chatbot" style={{ width: 292, maxHeight: 360, overflowY: 'auto' }}>
              <div className="menu-label">Chuyển nhanh chatbot</div>
              {(botsState.data?.bots || []).map(item => (
                <button key={item.id} type="button" role="option" aria-selected={item.id === bot.id} className="menu-item" onClick={() => switchTo(item.id)} style={{ whiteSpace: 'normal', gap: 9 }}>
                  <span className="bot-avatar" style={{ width: 24, height: 24, fontSize: 10, borderRadius: 5 }}>{item.appearance.avatarUrl ? <img src={item.appearance.avatarUrl} alt="" /> : item.name.slice(0, 1).toUpperCase()}</span>
                  <span className="grow" style={{ minWidth: 0 }}><span className="truncate" style={{ display: 'block', fontWeight: item.id === bot.id ? 600 : 450 }}>{item.name}</span><span className="tiny muted-2">{hostname(item.websiteUrl)}</span></span>
                  <span className={cx('dot')} style={{ color: item.status === 'active' ? 'var(--success)' : item.status === 'disabled' ? 'var(--warning)' : 'var(--muted-2)' }} title={statusLabel(item.status)} />
                </button>
              ))}
              <div className="menu-sep" />
              <Link to="/chatbots" className="menu-item" onClick={() => setSwitcherOpen(false)}><PanelLeft size={14} aria-hidden />Quản lý tất cả chatbot</Link>
            </div>
          )}
        </div>
        <StatusBadge status={bot.status} />
        <div className="bot-context-meta">
          <span className="website">{hostname(bot.websiteUrl)}</span>
          {bot.publishedVersion > 0 && <><span>·</span><span>Bản publish v{bot.publishedVersion}</span></>}
        </div>
        <div className="right">
          <Link to={`/bots/${bot.id}/playground`} className="btn btn-secondary btn-sm">Mở Playground</Link>
        </div>
      </div>
      <nav className="tabs bot-tabs" aria-label="Các phần của chatbot">
        {tabs.map(tab => (
          <NavLink key={tab.path} to={`/bots/${bot.id}${tab.path ? `/${tab.path}` : ''}`} end={tab.end} className={({ isActive }) => cx('tab', isActive && 'active')}>{tab.label}</NavLink>
        ))}
      </nav>
      <Outlet context={{ bot, reload, setBot } satisfies BotContextValue} />
    </>
  );
}

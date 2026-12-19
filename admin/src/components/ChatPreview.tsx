import { ExternalLink, Mail, MessageCircle, MessageSquare, Phone, Send } from 'lucide-react';
import type { BotConfig, BotDetail } from '../types';
import { isWithinBusinessHours } from '../utils';

const iconFor = (type: string) => ({ zalo: MessageCircle, messenger: MessageSquare, whatsapp: MessageCircle, hotline: Phone, email: Mail, custom: ExternalLink } as Record<string, typeof Mail>)[type] || ExternalLink;

function contrastText(hex: string) {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16), g = parseInt(value.slice(2, 4), 16), b = parseInt(value.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? '#17191d' : '#ffffff';
}

export function ChatPreview({ config, device = 'desktop', assetUrls }: { config: BotConfig; device?: 'desktop' | 'mobile'; assetUrls?: BotDetail['assetUrls'] }) {
  const a = config.appearance;
  const c = config.conversation;
  const font = a.font === 'serif' ? 'Georgia, "Times New Roman", serif' : a.font === 'system' ? '"Segoe UI", system-ui, sans-serif' : '"Inter Variable", Inter, "Segoe UI", sans-serif';
  const headerText = contrastText(a.primaryColor);
  const mix = (percent: number) => `color-mix(in srgb, ${a.primaryColor} ${percent}%, ${a.backgroundColor})`;
  const avatar = assetUrls?.avatar || assetUrls?.logo || '';
  const enabledChannels = a.contactChannels.filter(ch => ch.enabled && ch.href).slice(0, 4);
  const withinHours = isWithinBusinessHours(c.businessHours);
  const initial = (a.title || 'AI').trim().slice(0, 1).toUpperCase();
  const window = (
    <div className={`widget-preview ${device === 'mobile' ? 'mobile-sized' : 'desktop-sized'}`} style={{ background: a.backgroundColor, color: a.textColor, borderRadius: a.borderRadius, fontFamily: font, ...(device === 'desktop' ? { width: Math.min(a.width, 420), height: Math.min(a.height, 620) } : { height: Math.min(a.height, 500) }) }} aria-label="Bản xem trước chatbot">
      <div className="wp-header" style={{ background: a.primaryColor, color: headerText }}>
        <div className="wp-avatar" style={{ background: `color-mix(in srgb, ${a.primaryColor} 20%, ${a.backgroundColor})`, color: headerText }}>
          {avatar ? <img src={avatar} alt="" /> : initial}
        </div>
        <div className="wp-headtext">
          <div className="wp-title">{a.title || 'Trợ lý tư vấn'}</div>
          <div className="wp-subtitle">{a.subtitle || 'Hỗ trợ trực tuyến'}</div>
        </div>
        <button type="button" className="wp-close" aria-label="Đóng bản xem trước" tabIndex={-1} onClick={event => event.preventDefault()}>×</button>
      </div>
      <div className="wp-body">
        {c.welcomeMessage && <div className="wp-welcome" style={{ background: mix(8), border: `1px solid ${mix(16)}` }}>{c.welcomeMessage}</div>}
        {c.suggestedQuestions.length > 0 && <div className="wp-chips">{c.suggestedQuestions.slice(0, 3).map((question, index) => <span key={index} className="wp-chip" style={{ borderColor: mix(22), color: a.textColor }}>{question}</span>)}</div>}
        {c.quickReplies.length > 0 && <div className="wp-chips">{c.quickReplies.slice(0, 3).map(reply => <span key={reply.id} className="wp-chip" style={{ borderColor: mix(22), color: a.primaryColor, fontWeight: 550 }}>{reply.label}{reply.url ? ' ↗' : ''}</span>)}</div>}
        {c.businessHours.enabled && !withinHours && c.offlineMessage && (
          <div className="wp-offline" style={{ borderColor: mix(20), background: mix(5) }}>{c.offlineMessage}</div>
        )}
        {enabledChannels.length > 0 && <div className="wp-contact-row">{enabledChannels.map(channel => { const Icon = iconFor(channel.type); return <span key={channel.id} className="wp-contact-chip" style={{ borderColor: mix(20), color: a.primaryColor }}><Icon size={11} aria-hidden />{channel.label}</span>; })}</div>}
      </div>
      <div className="wp-footer" style={{ borderColor: `color-mix(in srgb, ${a.textColor} 13%, ${a.backgroundColor})`, background: a.backgroundColor }}>
        <div className="wp-input" style={{ borderColor: `color-mix(in srgb, ${a.textColor} 18%, ${a.backgroundColor})`, color: `color-mix(in srgb, ${a.textColor} 55%, ${a.backgroundColor})` }}>{a.placeholder || 'Nhập tin nhắn...'}</div>
        <span className="wp-send" style={{ background: a.primaryColor, color: headerText }} aria-hidden><Send size={13} /></span>
      </div>
      {a.showBranding && <div className="wp-branding" style={{ color: a.textColor }}>Được vận hành bởi Chat Studio</div>}
    </div>
  );
  if (device === 'mobile') {
    return (
      <div className="phone-frame">
        <div className="phone-screen">
          <div className="phone-status"><span>9:41</span><span>● ● ▰</span></div>
          <div className="phone-site"><span style={{ fontWeight: 600 }}>Website của bạn</span><span>☰</span></div>
          {window}
        </div>
      </div>
    );
  }
  return window;
}

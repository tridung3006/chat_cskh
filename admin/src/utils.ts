const vi = 'vi-VN';
export function cx(...values: (string | false | null | undefined)[]) { return values.filter(Boolean).join(' '); }
export function formatNumber(value: number | null | undefined) { return value === null || value === undefined ? '—' : new Intl.NumberFormat(vi).format(value); }
export function formatCurrency(value: number | null | undefined, digits = 4) {
  if (value === null || value === undefined) return '—';
  if (value === 0) return '$0';
  if (Math.abs(value) < 0.01) return `$${value.toFixed(Math.max(4, digits))}`;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: value < 1 ? 4 : 2 }).format(value);
}
export function formatDate(value: string | null | undefined, withTime = true) {
  if (!value) return '—';
  const d = new Date(value); if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(vi, withTime ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}
export function formatRelative(value: string | null | undefined) {
  if (!value) return '—';
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  const rtf = new Intl.RelativeTimeFormat(vi, { numeric: 'auto' });
  if (abs < 60) return rtf.format(seconds, 'second');
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour');
  return rtf.format(Math.round(seconds / 86400), 'day');
}
export function formatMs(ms: number | null | undefined) {
  if (ms === null || ms === undefined) return '—';
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}
export function formatTokens(value: number | null | undefined) { return value === null || value === undefined ? '—' : new Intl.NumberFormat('en-US', { notation: value >= 100000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value); }
export function formatBytes(bytes: number) { if (bytes < 1024) return `${bytes} B`; if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`; return `${(bytes / 1048576).toFixed(1)} MB`; }
export function localDateInput(date = new Date()) { const y = date.getFullYear(); const m = String(date.getMonth() + 1).padStart(2, '0'); const d = String(date.getDate()).padStart(2, '0'); return `${y}-${m}-${d}`; }
export function rangeDates(days = 30) { const end = new Date(); const start = new Date(); start.setDate(end.getDate() - (days - 1)); return { from: localDateInput(start), to: localDateInput(end) }; }
export function dateQuery(from: string, to: string) {
  const q = new URLSearchParams();
  if (from) q.set('from', new Date(`${from}T00:00:00`).toISOString());
  if (to) q.set('to', new Date(`${to}T23:59:59.999`).toISOString());
  return q;
}
export function hostname(url: string) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } }
export function shorten(value: string, max = 80) { return value.length > max ? `${value.slice(0, max - 1)}…` : value; }
export function statusLabel(value: string) {
  return ({ active: 'Đang hoạt động', disabled: 'Tạm dừng', draft: 'Bản nháp', archived: 'Đã lưu trữ', ready: 'Sẵn sàng', pending: 'Chờ xử lý', processing: 'Đang xử lý', failed: 'Lỗi', indexing: 'Đang lập chỉ mục', not_started: 'Chưa lập chỉ mục', partial: 'Một phần', open: 'Đang mở', needs_support: 'Cần hỗ trợ', closed: 'Đã đóng', queued: 'Trong hàng đợi', running: 'Đang chạy', completed: 'Hoàn tất' } as Record<string, string>)[value] || value;
}
export function statusTone(value: string): 'success' | 'warning' | 'danger' | 'neutral' | 'info' {
  if (['active', 'ready', 'completed', 'open'].includes(value)) return 'success';
  if (['draft', 'pending', 'processing', 'indexing', 'queued', 'running', 'partial', 'needs_support'].includes(value)) return 'warning';
  if (['failed'].includes(value)) return 'danger';
  if (['disabled', 'archived', 'closed', 'not_started'].includes(value)) return 'neutral';
  return 'neutral';
}
export function uid() { return crypto.randomUUID(); }
export function isEmail(value: string) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
export function clamp(value: number, min: number, max: number) { return Math.max(min, Math.min(max, value)); }
export function isWithinBusinessHours(hours: { enabled: boolean; timezone: string; days: number[]; start: string; end: string }, date = new Date()) {
  if (!hours.enabled) return true;
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: hours.timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const get = (type: string) => parts.find(p => p.type === type)?.value || '';
    const weekday = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as Record<string, number>)[get('weekday')];
    const minutes = Number(get('hour')) * 60 + Number(get('minute'));
    const [sh, sm] = hours.start.split(':').map(Number); const [eh, em] = hours.end.split(':').map(Number);
    const start = sh * 60 + sm; const end = eh * 60 + em;
    if (start <= end) return hours.days.includes(weekday) && minutes >= start && minutes < end;
    return (hours.days.includes(weekday) && minutes >= start) || (hours.days.includes((weekday + 6) % 7) && minutes < end);
  } catch { return true; }
}
export async function copyText(text: string) {
  if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return; }
  const area = document.createElement('textarea'); area.value = text; area.style.position = 'fixed'; area.style.opacity = '0'; document.body.append(area); area.select();
  const ok = document.execCommand('copy'); area.remove(); if (!ok) throw new Error('Clipboard unavailable');
}

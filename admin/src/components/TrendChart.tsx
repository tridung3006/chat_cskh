import { useRef, useState } from 'react';
import { formatCurrency, formatDate, formatNumber } from '../utils';
import type { AnalyticsData } from '../types';

type Metric = 'conversations' | 'messages' | 'costUsd';
const labels: Record<Metric, string> = { conversations: 'Hội thoại', messages: 'Tin nhắn', costUsd: 'Chi phí ước tính' };

function compact(value: number, metric: Metric) {
  if (metric === 'costUsd') return formatCurrency(value, value < 0.1 ? 4 : 2);
  return new Intl.NumberFormat('vi-VN', { notation: value >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value);
}

export function TrendChart({ data, metric = 'conversations', height = 236 }: { data: AnalyticsData['timeseries']; metric?: Metric; height?: number }) {
  const [hover, setHover] = useState<{ index: number; left: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const W = 760, H = height, pad = { left: 42, right: 14, top: 16, bottom: 28 };
  const innerW = W - pad.left - pad.right, innerH = H - pad.top - pad.bottom;
  const values = data.map(item => Number(item[metric]) || 0);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!data.length || total <= 0) {
    return <div className="chart-empty">Chưa có dữ liệu {labels[metric].toLowerCase()} trong khoảng thời gian này.</div>;
  }
  const maxRaw = Math.max(...values);
  const max = metric === 'costUsd' ? (maxRaw <= 1 ? Math.ceil(maxRaw * 100) / 100 : Math.ceil(maxRaw)) : Math.max(1, Math.ceil(maxRaw * 1.12));
  const tickCount = 4;
  const band = innerW / data.length;
  const barW = Math.min(22, Math.max(3, band * 0.54));
  const y = (value: number) => pad.top + innerH - (value / max) * innerH;
  const labelEvery = Math.max(1, Math.ceil(data.length / 7));
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => max * i / tickCount);
  return (
    <div className="chart-wrap" ref={wrapRef} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Biểu đồ ${labels[metric].toLowerCase()} theo ngày`}>
        {ticks.map(tick => { const yy = y(tick); return <g key={tick}><line x1={pad.left} x2={W - pad.right} y1={yy} y2={yy} className="chart-grid-line" /><text x={pad.left - 8} y={yy + 3.5} textAnchor="end" className="chart-axis-text">{compact(tick, metric)}</text></g>; })}
        {data.map((item, index) => {
          const value = Number(item[metric]) || 0;
          const x = pad.left + index * band + (band - barW) / 2;
          const yy = y(value);
          const h = Math.max(0, pad.top + innerH - yy);
          const active = hover?.index === index;
          return (
            <g key={item.date}>
              {h > 0 && <rect x={x} y={yy} width={barW} height={h} rx={Math.min(2, barW / 3)} className="chart-bar" opacity={active ? 1 : 0.86} onMouseEnter={() => { if (wrapRef.current) { const rect = wrapRef.current.getBoundingClientRect(); const svgLeft = rect.left + ((W - innerW) / W) * rect.width + pad.left / W * rect.width; const centerX = rect.left + (x + barW / 2) / W * rect.width; setHover({ index, left: centerX }); } }} />}
              <rect x={pad.left + index * band} y={pad.top} width={band} height={innerH} fill="transparent" onMouseEnter={() => { if (wrapRef.current) { const rect = wrapRef.current.getBoundingClientRect(); const centerX = rect.left + (x + barW / 2) / W * rect.width; setHover({ index, left: centerX }); } }} />
              {(index % labelEvery === 0 || index === data.length - 1) && <text x={pad.left + index * band + band / 2} y={H - 8} textAnchor="middle" className="chart-axis-text">{data[index].date.slice(8, 10)}/{data[index].date.slice(5, 7)}</text>}
            </g>
          );
        })}
      </svg>
      {hover && data[hover.index] && (
        <div className="chart-tooltip" style={{ left: Math.max(8, Math.min(hover.left - (wrapRef.current?.getBoundingClientRect().left || 0) - 65, (wrapRef.current?.clientWidth || 300) - 148)), top: 8 }}>
          <div style={{ opacity: .72, marginBottom: 2 }}>{formatDate(`${data[hover.index].date}T12:00:00`, false)}</div>
          <div><strong>{compact(Number(data[hover.index][metric]) || 0, metric)}</strong> {labels[metric].toLowerCase()}</div>
          <div style={{ opacity: .68, marginTop: 2 }}>{formatNumber(data[hover.index].conversations)} hội thoại · {formatNumber(data[hover.index].messages)} tin nhắn</div>
        </div>
      )}
    </div>
  );
}

export function MetricBars({ items }: { items: { label: string; value: number }[] }) {
  if (!items.length) return null;
  const max = Math.max(1, ...items.map(item => item.value));
  return (
    <div className="stack sm">
      {items.map(item => (
        <div key={item.label}>
          <div className="row between small" style={{ marginBottom: 4 }}><span>{item.label}</span><span className="muted">{formatNumber(item.value)}</span></div>
          <div style={{ height: 5, borderRadius: 3, background: '#eef0f2', overflow: 'hidden' }}><div style={{ height: '100%', width: `${item.value / max * 100}%`, background: '#1f4ed8', borderRadius: 3 }} /></div>
        </div>
      ))}
    </div>
  );
}

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBlocker } from 'react-router-dom';
import { AlertCircle, Check, CheckCircle2, ChevronDown, Copy, Info, MoreHorizontal, RefreshCw, X, type LucideIcon } from 'lucide-react';
import { cx, statusLabel, statusTone } from './utils';

type Variant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'danger-solid';
export function Button({ variant = 'secondary', size, loading = false, icon: Icon, children, className, disabled, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'xs'; loading?: boolean; icon?: LucideIcon }) {
  return (
    <button type={type} className={cx('btn', `btn-${variant}`, size && `btn-${size}`, className)} disabled={disabled || loading} {...rest}>
      {loading ? <span className="spinner light" aria-hidden /> : Icon ? <Icon size={size === 'xs' ? 13 : 15} strokeWidth={1.8} aria-hidden /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, size = 'md', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; size?: 'sm' | 'md' }) {
  return <button type="button" className={cx('icon-btn', size === 'sm' && 'sm', className)} aria-label={label} title={label} {...rest}><Icon size={size === 'sm' ? 14 : 16} strokeWidth={1.8} aria-hidden /></button>;
}

export function Spinner({ light = false }: { light?: boolean }) { return <span className={cx('spinner', light && 'light')} aria-hidden />; }

export function Badge({ tone = 'neutral', dot = false, children, className, style }: { tone?: 'success' | 'warning' | 'danger' | 'neutral' | 'info'; dot?: boolean; children: ReactNode; className?: string; style?: CSSProperties }) {
  return <span className={cx('badge', tone, className)} style={style}>{dot && <span className="dot" aria-hidden />}{children}</span>;
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone(status)} dot>{statusLabel(status)}</Badge>;
}

export function Switch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (value: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="switch" onClick={() => onChange(!checked)}>
      <span className="switch-track" aria-hidden />
      {label && <span>{label}</span>}
    </button>
  );
}

export function Field({ label, hint, error, children, className, htmlFor }: { label?: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={cx('field', className)}>
      {label && <label className="label" htmlFor={htmlFor}>{label}</label>}
      {children}
      {error ? <div className="hint danger-text">{error}</div> : hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

export function PageHeader({ title, description, actions, breadcrumbs }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; breadcrumbs?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="page-head-text">
        {breadcrumbs && <div className="breadcrumbs">{breadcrumbs}</div>}
        <h1 className="page-title">{title}</h1>
        {description && <p className="page-desc">{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }: { icon: LucideIcon; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon size={18} strokeWidth={1.7} aria-hidden /></div>
      <div className="empty-title">{title}</div>
      {description && <p className="empty-desc">{description}</p>}
      {action}
    </div>
  );
}

export function LoadingBlock({ label = 'Đang tải dữ liệu…' }: { label?: string }) {
  return <div className="page-loading"><Spinner />{label}</div>;
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-box row between wrap" role="alert">
      <span className="row"><AlertCircle size={15} aria-hidden />{message}</span>
      {onRetry && <Button variant="secondary" size="sm" icon={RefreshCw} onClick={onRetry}>Thử lại</Button>}
    </div>
  );
}

export function SkeletonRows({ rows = 4, height = 34 }: { rows?: number; height?: number }) {
  return <div className="stack sm" aria-label="Đang tải" aria-busy="true">{[...Array(rows)].map((_, i) => <div key={i} className="skeleton" style={{ height, width: i % 2 ? '88%' : '100%' }} />)}</div>;
}

function useOverlay(open: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const visibleDialog = () => [...document.querySelectorAll('.modal-backdrop, .drawer-backdrop')].at(-1) as HTMLElement | null;
    const focusables = () => {
      const root = visibleDialog();
      if (!root) return [];
      return [...root.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
        .filter(element => element.getClientRects().length > 0);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); return; }
      if (event.key !== 'Tab') return;
      const root = visibleDialog(); const items = focusables();
      if (!root || !items.length) return;
      const first = items[0], last = items[items.length - 1];
      const activeInside = root.contains(document.activeElement);
      if (event.shiftKey && (!activeInside || document.activeElement === first)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (!activeInside || document.activeElement === last)) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => {
      const root = visibleDialog();
      if (!root) return;
      const preferred = root.querySelector<HTMLElement>('[autofocus]') || focusables()[0];
      preferred?.focus();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus?.();
    };
  }, [open]);
}

export function Modal({ open, onClose, title, description, children, footer, size = 'md', hideClose = false }: { open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'md' | 'wide' | 'xl'; hideClose?: boolean }) {
  useOverlay(open, onClose);
  if (!open) return null;
  const titleId = `modal-${Math.random().toString(36).slice(2)}`;
  return createPortal(
    <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={cx('modal', size !== 'md' && size)} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <div><h2 className="modal-title" id={titleId}>{title}</h2>{description && <p className="modal-desc">{description}</p>}</div>
          {!hideClose && <IconButton icon={X} label="Đóng" onClick={onClose} />}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>, document.body
  );
}

export function Drawer({ open, onClose, title, description, children, footer, wide = false }: { open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useOverlay(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="drawer-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <aside className={cx('drawer', wide && 'wide')} role="dialog" aria-modal="true">
        <div className="drawer-head">
          <div><h2 className="modal-title">{title}</h2>{description && <p className="modal-desc">{description}</p>}</div>
          <IconButton icon={X} label="Đóng" onClick={onClose} />
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </aside>
    </div>, document.body
  );
}

export function ConfirmDialog({ open, title, description, confirmLabel = 'Xác nhận', danger = false, loading = false, onConfirm, onClose, children }: { open: boolean; title: string; description?: ReactNode; confirmLabel?: string; danger?: boolean; loading?: boolean; onConfirm: () => void; onClose: () => void; children?: ReactNode }) {
  return (
    <Modal open={open} onClose={onClose} title={title} description={description} footer={<><Button variant="secondary" onClick={onClose} disabled={loading}>Hủy</Button><Button variant={danger ? 'danger-solid' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button></>}>
      {children}
    </Modal>
  );
}

export type ToastType = 'success' | 'error' | 'info';
interface ToastApi { success: (message: string) => void; error: (message: string) => void; info: (message: string) => void; }
const ToastContext = createContext<ToastApi | null>(null);
export function useToast() {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast phải nằm trong ToastProvider');
  return value;
}
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; type: ToastType; message: string }[]>([]);
  const idRef = useRef(1);
  const remove = useCallback((id: number) => setItems(prev => prev.filter(item => item.id !== id)), []);
  const add = useCallback((type: ToastType, message: string) => {
    const id = idRef.current++;
    setItems(prev => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => remove(id), type === 'error' ? 6500 : 3800);
  }, [remove]);
  const apiRef = useRef<ToastApi | null>(null);
  if (!apiRef.current) apiRef.current = { success: message => add('success', message), error: message => add('error', message), info: message => add('info', message) };
  return (
    <ToastContext.Provider value={apiRef.current}>
      {children}
      <div className="toast-region" aria-live="polite" aria-atomic="false">
        {items.map(item => (
          <div key={item.id} className={cx('toast', item.type)} role={item.type === 'error' ? 'alert' : 'status'}>
            {item.type === 'success' ? <CheckCircle2 size={16} aria-hidden /> : item.type === 'error' ? <AlertCircle size={16} aria-hidden /> : <Info size={16} aria-hidden />}
            <span>{item.message}</span>
            <IconButton icon={X} label="Đóng thông báo" onClick={() => remove(item.id)} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export type MenuItemDef = { label: string; icon?: LucideIcon; onClick?: () => void; danger?: boolean; disabled?: boolean } | { divider: true };
export function ActionMenu({ items, label = 'Thao tác', align = 'right' }: { items: MenuItemDef[]; label?: string; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!wrapRef.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="menu-wrap" ref={wrapRef}>
      <IconButton icon={MoreHorizontal} label={label} aria-haspopup="menu" aria-expanded={open} onClick={event => { event.stopPropagation(); setOpen(value => !value); }} />
      {open && (
        <div className={cx('menu', align === 'left' && 'left')} role="menu">
          {items.map((item, index) => 'divider' in item ? <div key={`div-${index}`} className="menu-sep" /> : (
            <button key={item.label} type="button" role="menuitem" className={cx('menu-item', item.danger && 'danger')} disabled={item.disabled} onClick={event => { event.stopPropagation(); setOpen(false); item.onClick?.(); }}>
              {item.icon && <item.icon size={14} strokeWidth={1.8} aria-hidden />}{item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, className }: { value: T; options: { value: T; label: ReactNode; icon?: LucideIcon }[]; onChange: (value: T) => void; className?: string }) {
  return (
    <div className={cx('segmented', className)} role="group">
      {options.map(option => (
        <button key={option.value} type="button" className={cx(value === option.value && 'active')} aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
          {option.icon && <option.icon size={13} strokeWidth={1.8} aria-hidden />}{option.label}
        </button>
      ))}
    </div>
  );
}

export function CopyButton({ text, label = 'Sao chép', size = 'sm', variant = 'secondary' }: { text: string; label?: string; size?: 'sm' | 'xs'; variant?: Variant }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        const area = document.createElement('textarea'); area.value = text; area.style.position = 'fixed'; area.style.opacity = '0'; document.body.append(area); area.select(); document.execCommand('copy'); area.remove();
      }
      setCopied(true); toast.success('Đã sao chép vào bộ nhớ tạm.');
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch { toast.error('Không thể sao chép. Hãy chọn nội dung và sao chép thủ công.'); }
  };
  return <Button variant={variant} size={size} icon={copied ? Check : Copy} onClick={copy}>{copied ? 'Đã sao chép' : label}</Button>;
}

export function useUnsavedChanges(dirty: boolean) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
  return blocker;
}

export function UnsavedDialog({ blocker }: { blocker: ReturnType<typeof useBlocker> }) {
  if (blocker.state !== 'blocked') return null;
  return (
    <Modal open onClose={() => blocker.reset?.()} title="Rời trang khi chưa lưu?" description="Những thay đổi chưa lưu sẽ bị mất." footer={<><Button variant="secondary" onClick={() => blocker.reset?.()}>Ở lại chỉnh sửa</Button><Button variant="danger-solid" onClick={() => blocker.proceed?.()}>Rời trang</Button></>}>
      <div className="notice warning"><AlertCircle size={15} aria-hidden />Bạn có thay đổi chưa được lưu trong biểu mẫu này. Hãy lưu nháp hoặc publish trước khi rời trang nếu muốn giữ thay đổi.</div>
    </Modal>
  );
}

export function Collapsible({ title, description, defaultOpen = false, children, right }: { title: string; description?: string; defaultOpen?: boolean; children: ReactNode; right?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="panel">
      <div className="row between" style={{ padding: '12px 16px' }}>
        <button type="button" className="row" style={{ border: 0, background: 'transparent', padding: 0, textAlign: 'left' }} aria-expanded={open} aria-controls={id} onClick={() => setOpen(v => !v)}>
          <ChevronDown size={15} style={{ transform: open ? 'rotate(0)' : 'rotate(-90deg)', transition: 'transform .14s' }} aria-hidden />
          <span><span className="strong" style={{ fontSize: 13 }}>{title}</span>{description && <span className="hint" style={{ display: 'block', margin: 0 }}>{description}</span>}</span>
        </button>
        {right}
      </div>
      {open && <div id={id} className="panel-pad" style={{ borderTop: '1px solid var(--border)' }}>{children}</div>}
    </div>
  );
}

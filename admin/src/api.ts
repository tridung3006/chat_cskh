export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message); this.status = status; this.code = code; this.details = details;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { credentials: 'same-origin', ...init, headers });
  const type = response.headers.get('content-type') || '';
  let data: any = null;
  if (type.includes('application/json')) data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/api/auth/login')) window.dispatchEvent(new Event('cs:unauthorized'));
    throw new ApiError(response.status, data?.code || `HTTP_${response.status}`, data?.error || 'Yêu cầu không thành công.', data?.details);
  }
  return data as T;
}

export async function apiUpload<T>(path: string, body: BodyInit, headers: Record<string, string> = {}): Promise<T> {
  const response = await fetch(path, { method: 'POST', credentials: 'same-origin', headers, body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 413) throw new ApiError(413, 'FILE_TOO_LARGE', data.error || 'Tệp vượt quá dung lượng cho phép.');
    throw new ApiError(response.status, data.code || `HTTP_${response.status}`, data.error || 'Tải lên không thành công.');
  }
  return data as T;
}

export async function downloadCsv(path: string, fallbackName: string) {
  const response = await fetch(path, { credentials: 'same-origin' });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(response.status, data.code || 'CSV_ERROR', data.error || 'Không thể xuất CSV.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fallbackName;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

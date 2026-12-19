import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';

export function useAsyncData<T>(loader: () => Promise<T>, deps: DependencyList = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const loaderRef = useRef(loader); loaderRef.current = loader;
  const sequence = useRef(0);
  const reload = useCallback(async (quiet = false) => {
    const id = ++sequence.current;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const result = await loaderRef.current();
      if (id === sequence.current) setData(result);
    } catch (caught) {
      if (id === sequence.current) setError(caught instanceof Error ? caught : new Error('Đã xảy ra lỗi.'));
    } finally {
      if (id === sequence.current) setLoading(false);
    }
  }, []);
  useEffect(() => { reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, deps);
  return { data, setData, loading, error, reload };
}

export function useDocumentTitle(title: string) {
  useEffect(() => { document.title = `${title} · Chat Studio`; }, [title]);
}

export function useInterval(callback: () => void, ms: number | null) {
  const saved = useRef(callback); saved.current = callback;
  useEffect(() => {
    if (!ms) return;
    const id = window.setInterval(() => saved.current(), ms);
    return () => window.clearInterval(id);
  }, [ms]);
}

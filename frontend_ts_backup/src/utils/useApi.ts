import { useCallback, useEffect, useRef, useState } from 'react';
import { get, type Query } from '../api/client';

/** GET a resource and reload it when the path or query changes. */
export function useApi<T>(path: string | null, query?: Query) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(!!path);
  const key = path ? path + JSON.stringify(query ?? {}) : null;
  const seq = useRef(0);

  const load = useCallback(() => {
    if (!path) return Promise.resolve();
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    return get<T>(path, query)
      .then((d) => id === seq.current && setData(d))
      .catch((e) => id === seq.current && setError(e))
      .finally(() => id === seq.current && setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, loading, reload: load, setData };
}

/** Query-string state helper: read and patch URL search params. */
export function paramsToObject(params: URLSearchParams): Record<string, string> {
  const o: Record<string, string> = {};
  params.forEach((v, k) => (o[k] = v));
  return o;
}

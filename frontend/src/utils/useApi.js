import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from '../api/client';
/** GET a resource and reload it when the path or query changes. */
export function useApi(path, query) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(!!path);
  const key = path ? path + JSON.stringify(query ?? {}) : null;
  const seq = useRef(0);
  const load = useCallback(() => {
    if (!path) return Promise.resolve();
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    return get(path, query)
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
export function paramsToObject(params) {
  const o = {};
  params.forEach((v, k) => (o[k] = v));
  return o;
}

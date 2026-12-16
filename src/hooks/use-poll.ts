import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Lightweight polling hook — fetch immediately, then refresh on an interval.
 * Keeps last known data between refreshes (no layout flash), exposes errors
 * and a manual refresh for optimistic-update rollbacks.
 */

export function usePoll<T>(
  fetcher: () => Promise<T>,
  intervalMs: number | null,
): {
  data: T | null;
  error: string | null;
  loading: boolean;
  refresh: () => Promise<void>;
} {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fetcherRef = useRef(fetcher);

  // Keep the ref current outside of render (React compiler lint).
  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  const refresh = useCallback(async () => {
    try {
      const result = await fetcherRef.current();
      setData(result);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // External-system sync: initial fetch + interval subscription. State
    // updates happen asynchronously after fetches resolve.
    void refresh();
    if (intervalMs === null) return;

    const timer = setInterval(() => void refresh(), intervalMs);
    return () => clearInterval(timer);
  }, [refresh, intervalMs]);

  return { data, error, loading, refresh };
}

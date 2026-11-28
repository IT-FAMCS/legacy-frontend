import { useEffect, useState } from 'react';

/** Keep the initial loading screen visible for one second while requests run normally. */
export function useMinimumLoading(loading: boolean) {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setElapsed(true), 1000);
    return () => window.clearTimeout(timer);
  }, []);
  return loading || !elapsed;
}

import { useEffect, useState } from 'react';

/** A missing/never-resolving feed must not leave an endless analysis spinner. */
export default function useSignalLoading(identity, pending, timeoutMs = 8000) {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    setExpired(false);
    if (!pending) return undefined;
    const timer = setTimeout(() => setExpired(true), timeoutMs);
    return () => clearTimeout(timer);
  }, [identity, pending, timeoutMs]);
  return pending && !expired;
}

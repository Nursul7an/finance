import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

const AUTO_HIDE_MS = 5 * 60 * 1000;

interface Privacy { shown: boolean; toggle: () => void }
const Ctx = createContext<Privacy>({ shown: false, toggle: () => {} });

/** Суммы скрыты при каждом запуске; через 5 минут в фоне снова скрываются */
export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  const hiddenAt = useRef<number | null>(null);
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt.current = Date.now();
      else if (hiddenAt.current && Date.now() - hiddenAt.current >= AUTO_HIDE_MS) setShown(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  const toggle = useCallback(() => setShown((s) => !s), []);
  return <Ctx.Provider value={{ shown, toggle }}>{children}</Ctx.Provider>;
}

export const usePrivacy = () => useContext(Ctx);

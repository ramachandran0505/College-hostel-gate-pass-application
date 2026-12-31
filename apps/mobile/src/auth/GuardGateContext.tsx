import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from './AuthContext';
import { getGuardPreferredGate, saveGuardPreferredGate } from './qrCache';
import { sanitizeGateIdInput } from '../utils/istForm';

export const STANDARD_GATE_IDS = ['MAIN_GATE', 'NORTH_GATE', 'HOSTEL_GATE'] as const;

interface GuardGateContextValue {
  gateId: string;
  setGateId: (nextRaw: string) => void;
}

const GuardGateContext = createContext<GuardGateContextValue | null>(null);

export function GuardGateProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [gateId, setGateIdState] = useState<string>('MAIN_GATE');

  useEffect(() => {
    if (!userId) return;
    void getGuardPreferredGate(userId).then((saved) => setGateIdState(saved));
  }, [userId]);

  const setGateId = useCallback(
    (nextRaw: string) => {
      const cleaned = sanitizeGateIdInput(nextRaw);
      const valid = cleaned.length >= 2 ? cleaned : 'MAIN_GATE';
      setGateIdState(valid);
      if (userId) {
        void saveGuardPreferredGate(userId, valid);
      }
    },
    [userId],
  );

  const value = useMemo(() => ({ gateId, setGateId }), [gateId, setGateId]);
  return <GuardGateContext.Provider value={value}>{children}</GuardGateContext.Provider>;
}

export function useGuardGate(): GuardGateContextValue {
  const ctx = useContext(GuardGateContext);
  if (!ctx) {
    throw new Error('useGuardGate must be used inside GuardGateProvider');
  }
  return ctx;
}

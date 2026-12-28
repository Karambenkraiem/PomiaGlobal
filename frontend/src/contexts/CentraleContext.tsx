import { createContext, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { centralesApi } from '../lib/api';
import { setScope } from '../lib/scope';
import { useAuth } from './AuthContext';
import type { Centrale, Turbine } from '../types';

/**
 * Centrale / turbine consultées.
 * - Tout le monde peut consulter toutes les centrales et leurs turbines.
 * - `canEdit` : saisie et modification autorisées seulement dans sa propre
 *   centrale (l'administrateur, lui, peut tout modifier).
 */
interface CentraleContextType {
  centrales: Centrale[];
  centrale: Centrale | null;
  turbines: Turbine[];
  turbine: Turbine | null;
  setCentraleId: (id: string) => void;
  setTurbineId: (id: string) => void;
  /** La centrale consultée est celle de l'utilisateur (ou il est administrateur). */
  canEdit: boolean;
  isLoading: boolean;
}

const CentraleContext = createContext<CentraleContextType | null>(null);

const CENTRALE_KEY = 'pomia_centrale';
const TURBINES_KEY = 'pomia_turbines'; // { [centraleId]: turbineId }

function readTurbineMap(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(TURBINES_KEY) || '{}');
  } catch {
    return {};
  }
}

export function CentraleProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: centrales = [], isLoading } = useQuery<Centrale[]>({
    queryKey: ['centrales'],
    queryFn: () => centralesApi.list(),
    enabled: !!user,
    staleTime: 5 * 60_000,
    refetchInterval: false,
  });

  const [centraleId, setCentraleIdState] = useState<string | null>(
    () => localStorage.getItem(CENTRALE_KEY) || user?.centrale_id || null,
  );
  const [turbineMap, setTurbineMap] = useState<Record<string, string>>(readTurbineMap);

  // À la connexion d'un autre utilisateur : repartir de sa propre centrale.
  const lastUser = useRef(user?.id);
  useEffect(() => {
    if (user?.id && user.id !== lastUser.current) {
      lastUser.current = user.id;
      setCentraleIdState(user.centrale_id ?? null);
    }
  }, [user?.id, user?.centrale_id]);

  const centrale = useMemo(() => {
    if (!centrales.length) return null;
    return (
      centrales.find((c) => c.id === centraleId) ??
      centrales.find((c) => c.id === user?.centrale_id) ??
      centrales[0]
    );
  }, [centrales, centraleId, user?.centrale_id]);

  const turbines = centrale?.turbines ?? [];
  const turbine = turbines.find((t) => t.id === turbineMap[centrale?.id ?? '']) ?? turbines[0] ?? null;

  const scopeKey = `${centrale?.id ?? ''}|${turbine?.id ?? ''}`;
  const appliedKey = useRef<string | null>(null);

  // Le scope est posé de manière synchrone (avant le rendu des enfants) pour que
  // les requêtes lancées par la page partent avec la bonne centrale / turbine.
  setScope({ centraleId: centrale?.id ?? centraleId, turbineId: turbine?.id ?? null });

  useEffect(() => {
    if (appliedKey.current === null) {
      appliedKey.current = scopeKey;
      return;
    }
    if (appliedKey.current !== scopeKey) {
      appliedKey.current = scopeKey;
      // Toutes les données affichées dépendent de la centrale / turbine : on recharge.
      queryClient.resetQueries({ predicate: (q) => q.queryKey[0] !== 'centrales' });
    }
  }, [scopeKey, queryClient]);

  const setCentraleId = (id: string) => {
    localStorage.setItem(CENTRALE_KEY, id);
    setCentraleIdState(id);
  };

  const setTurbineId = (id: string) => {
    if (!centrale) return;
    const next = { ...turbineMap, [centrale.id]: id };
    localStorage.setItem(TURBINES_KEY, JSON.stringify(next));
    setTurbineMap(next);
  };

  const canEdit = !!user && !!centrale && (user.role === 'admin' || user.centrale_id === centrale.id);

  return (
    <CentraleContext.Provider
      value={{ centrales, centrale, turbines, turbine, setCentraleId, setTurbineId, canEdit, isLoading }}
    >
      {children}
    </CentraleContext.Provider>
  );
}

export function useCentrale() {
  const ctx = useContext(CentraleContext);
  if (!ctx) throw new Error('useCentrale must be used within CentraleProvider');
  return ctx;
}

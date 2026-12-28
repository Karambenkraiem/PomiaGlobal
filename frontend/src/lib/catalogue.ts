import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { parametresApi } from './api';
import { useCentrale } from '../contexts/CentraleContext';
import type { FormulaireReleve, ParametreReleve } from '../types';

/**
 * Catalogue des relevés de la centrale consultée, restreint aux paramètres actifs
 * applicables à la turbine donnée (par défaut : la turbine consultée).
 */
export function useCatalogue(formulaire: FormulaireReleve, turbineId?: string | null) {
  const { centrale, turbine } = useCentrale();
  const tid = turbineId === undefined ? turbine?.id ?? null : turbineId;
  const { data = [], isLoading } = useQuery<ParametreReleve[]>({
    queryKey: ['parametres', formulaire, centrale?.id],
    queryFn: () => parametresApi.list(formulaire),
    enabled: !!centrale,
    staleTime: 60_000,
    refetchInterval: false,
  });
  const params = useMemo(
    () => data.filter((p) => p.actif && !(tid && p.turbines_exclues.includes(tid))),
    [data, tid],
  );
  return { params, isLoading };
}

/** Paramètres groupés par section, dans l'ordre du catalogue. */
export function groupBySection(params: ParametreReleve[]): { section: string; params: ParametreReleve[] }[] {
  const out: { section: string; params: ParametreReleve[] }[] = [];
  const index = new Map<string, number>();
  for (const p of params) {
    if (!index.has(p.section)) {
      index.set(p.section, out.length);
      out.push({ section: p.section, params: [] });
    }
    out[index.get(p.section)!].params.push(p);
  }
  return out;
}

/** Valeur d'un paramètre dans un relevé (colonne standard ou clé de `valeurs`). */
export function getParamValue(releve: any, p: Pick<ParametreReleve, 'code' | 'standard'>): any {
  if (!releve) return undefined;
  if (!p.standard) return releve.valeurs?.[p.code];
  const [a, b] = p.code.split('.');
  return b === undefined ? releve[a] : releve[a]?.[b];
}

/** Copie du relevé avec la valeur du paramètre modifiée. */
export function setParamValue(releve: any, p: Pick<ParametreReleve, 'code' | 'standard'>, value: any): any {
  if (!p.standard) return { ...releve, valeurs: { ...(releve.valeurs || {}), [p.code]: value } };
  const [a, b] = p.code.split('.');
  if (b === undefined) return { ...releve, [a]: value };
  return { ...releve, [a]: { ...(releve[a] || {}), [b]: value } };
}

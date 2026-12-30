import { useQuery } from '@tanstack/react-query';
import { reglagesApi } from './api';

export type Reglages = { nom_societe: string };

/** Nom de la société exploitante (vide si l'administrateur ne l'a pas saisi). */
export function useNomSociete(): string {
  const { data } = useQuery<Reglages>({
    queryKey: ['reglages'],
    queryFn: reglagesApi.get,
    staleTime: 10 * 60 * 1000,
  });
  return data?.nom_societe ?? '';
}

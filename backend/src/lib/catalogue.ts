import prisma from './prisma';
import { CATALOGUE_DEFAUT, Formulaire, TypeParametre } from './catalogue-defaut';

export const FORMULAIRES: Formulaire[] = ['bloc', 'operateur'];
export const TYPES: TypeParametre[] = ['nombre', 'entier', 'choix', 'niveau', 'texte'];

/** Codes des paramètres standards (colonnes historiques), par formulaire. */
export const CODES_STANDARDS: Record<Formulaire, Set<string>> = {
  bloc: new Set(CATALOGUE_DEFAUT.filter((p) => p.formulaire === 'bloc').map((p) => p.code)),
  operateur: new Set(CATALOGUE_DEFAUT.filter((p) => p.formulaire === 'operateur').map((p) => p.code)),
};

/**
 * Installe le catalogue par défaut dans une centrale (ou dans toutes) : ajoute les
 * paramètres standards manquants, sans jamais modifier ceux qui existent déjà
 * (libellés, ordre, activation et exclusions choisis par l'administrateur sont
 * conservés). Idempotent : appelé à chaque démarrage et à la création d'une centrale.
 */
export async function ensureCatalogue(centraleId?: string): Promise<number> {
  const centrales = await prisma.centrale.findMany({
    where: centraleId ? { id: centraleId } : {},
    select: { id: true },
  });
  let ajoutes = 0;
  for (const c of centrales) {
    const res = await prisma.parametreReleve.createMany({
      data: CATALOGUE_DEFAUT.map((p, i) => ({
        centrale_id: c.id,
        formulaire: p.formulaire,
        section: p.section,
        code: p.code,
        libelle: p.libelle,
        unite: p.unite,
        type: p.type,
        options: p.options ?? [],
        ordre: (i + 1) * 10,
        standard: true,
      })),
      skipDuplicates: true,
    });
    ajoutes += res.count;
  }
  return ajoutes;
}

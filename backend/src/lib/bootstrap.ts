import prisma from './prisma';
import { ensureCatalogue } from './catalogue';

/**
 * Passage au multi-centrales, idempotent (appelé à chaque démarrage).
 *
 * Avant le multi-centrales, l'application était mono-site : La Goulette, une
 * turbine. Toute donnée encore sans centrale (journées, défauts, essais,
 * consignes) ou relevé sans turbine date forcément de cette époque : on la
 * rattache à La Goulette / sa première turbine. Le code actuel renseigne
 * toujours ces champs, donc ce rattrapage ne touche jamais une donnée récente.
 *
 * Les utilisateurs et les manœuvres ne sont rattachés que lors de la toute
 * première migration : ensuite, « sans centrale » (utilisateur) ou « toute la
 * centrale » (manœuvre) sont des choix légitimes de l'administrateur / de l'agent.
 */
export async function bootstrapCentrales(): Promise<void> {
  const premiereMigration = (await prisma.centrale.count()) === 0;

  const centrale =
    (await prisma.centrale.findUnique({ where: { code: 'GOU' } })) ??
    (await prisma.centrale.findFirst({ orderBy: { cree_le: 'asc' } })) ??
    (await prisma.centrale.create({ data: { nom: 'La Goulette', code: 'GOU' } }));

  const turbine =
    (await prisma.turbine.findFirst({ where: { centrale_id: centrale.id }, orderBy: [{ ordre: 'asc' }, { cree_le: 'asc' }] })) ??
    (await prisma.turbine.create({ data: { centrale_id: centrale.id, nom: 'TG1', code: 'TG1', ordre: 0 } }));

  const c = { centrale_id: centrale.id };
  const t = { turbine_id: turbine.id };

  const results = await prisma.$transaction([
    prisma.journee.updateMany({ where: { centrale_id: null }, data: c }),
    prisma.materielDefectueux.updateMany({ where: { centrale_id: null }, data: c }),
    prisma.essaiConfig.updateMany({ where: { centrale_id: null }, data: c }),
    prisma.consigne.updateMany({ where: { centrale_id: null }, data: c }),
    prisma.relevesChefBloc.updateMany({ where: { turbine_id: null }, data: t }),
    prisma.relevesOperateur.updateMany({ where: { turbine_id: null }, data: t }),
    prisma.compteursJournaliers.updateMany({ where: { turbine_id: null }, data: t }),
    prisma.reclamation.updateMany({ where: { centrale_id: null }, data: { ...c, ...t } }),
    // Le MD Center couvre tout le parc : jamais rattaché à une centrale.
    prisma.utilisateur.updateMany({ where: { role: 'md_center_assistant', centrale_id: { not: null } }, data: { centrale_id: null } }),
    ...(premiereMigration
      ? [
          prisma.utilisateur.updateMany({ where: { centrale_id: null, role: { notIn: ['admin', 'guest', 'md_center_assistant'] } }, data: c }),
          prisma.manouvre.updateMany({ where: { turbine_id: null }, data: t }),
        ]
      : []),
  ]);

  const total = results.reduce((n, r) => n + r.count, 0);
  if (total > 0) {
    console.log(`✓ Multi-centrales : ${total} enregistrement(s) existant(s) rattaché(s) à ${centrale.nom} / ${turbine.nom}`);
  }

  const ajoutes = await ensureCatalogue();
  if (ajoutes > 0) console.log(`✓ Catalogue des relevés : ${ajoutes} paramètre(s) standard(s) installé(s)`);
}

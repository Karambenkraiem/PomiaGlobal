/**
 * Crée les agents de démonstration de chaque centrale active :
 *   - 1 chef de centrale, 1 chef d'exploitation, 1 chef d'entretien (chef_maintenance)
 *   - 4 chefs de quart
 *   - par turbine active : 1 chef de bloc et 1 opérateur
 *
 * Matricules : <CODE>-CC, <CODE>-CE, <CODE>-CM, <CODE>-CQ1…4,
 *              <CODE>-CB-<TURBINE>, <CODE>-OP-<TURBINE>   (ex. BMC-CB-TG2)
 *
 * Idempotent : relancer le script après l'ajout d'une centrale ou d'une turbine crée
 * seulement les agents manquants. Un agent existant garde son mot de passe (sauf
 * RESET_PASSWORDS=true) ; son rôle et sa centrale sont remis en cohérence.
 *
 * Mot de passe : AGENTS_PASSWORD, sinon SEED_DEFAULT_PASSWORD, sinon 123456
 * (123456 est aussi celui de la connexion rapide en mode démo).
 *
 * En production :  docker compose -f docker-compose.prod.yml exec backend node dist/prisma/agents.js
 * En local :       npx ts-node prisma/agents.ts
 */
import { PrismaClient, RoleUtilisateur } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();
const PASSWORD = process.env.AGENTS_PASSWORD || process.env.SEED_DEFAULT_PASSWORD || '123456';
const RESET = process.env.RESET_PASSWORDS === 'true';

const PRENOMS = ['Mohamed', 'Ahmed', 'Sami', 'Nizar', 'Hela', 'Amira', 'Karim', 'Walid', 'Sonia', 'Mehdi', 'Rania',
  'Hichem', 'Imen', 'Bilel', 'Nadia', 'Omar', 'Yassine', 'Leila', 'Fares', 'Salma', 'Anis', 'Mariem', 'Riadh', 'Ines'];
const NOMS = ['BEN SALAH', 'TRABELSI', 'GHARBI', 'JEBALI', 'MEJRI', 'HAMMAMI', 'BOUAZIZI', 'CHAABANE', 'SAIDI',
  'DRIDI', 'MANSOURI', 'KHALFALLAH', 'BEN AMOR', 'ZOUARI', 'FERCHICHI', 'BACCOUCHE', 'RIAHI', 'KSOURI', 'AYARI', 'NASRI'];

/** Nom fictif stable, dérivé du matricule (le même à chaque exécution). */
function hash(s: string, mult: number) {
  let h = 2166136261;
  for (const ch of s) h = (Math.imul(h ^ ch.charCodeAt(0), mult) >>> 0);
  return h;
}
function identite(matricule: string) {
  return {
    prenom: PRENOMS[hash(matricule, 16777619) % PRENOMS.length],
    nom: NOMS[hash(matricule + '#', 2654435761) % NOMS.length],
  };
}

type Agent = { matricule: string; role: RoleUtilisateur; libelle: string };

async function main() {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const centrales = await prisma.centrale.findMany({
    where: { actif: true },
    orderBy: { nom: 'asc' },
    include: { turbines: { where: { actif: true }, orderBy: [{ ordre: 'asc' }, { nom: 'asc' }] } },
  });
  if (centrales.length === 0) {
    console.log('Aucune centrale active : créez-les d’abord (Administration › Centrales & turbines).');
    return;
  }

  let crees = 0;
  let maj = 0;
  for (const c of centrales) {
    const code = c.code.toUpperCase();
    const agents: Agent[] = [
      { matricule: `${code}-CC`, role: 'chef_centrale', libelle: 'Chef de centrale' },
      { matricule: `${code}-CE`, role: 'chef_exploitation', libelle: "Chef d'exploitation" },
      { matricule: `${code}-CM`, role: 'chef_maintenance', libelle: "Chef d'entretien" },
      ...[1, 2, 3, 4].map((n) => ({ matricule: `${code}-CQ${n}`, role: 'chef_quart' as const, libelle: `Chef de quart ${n}` })),
      ...c.turbines.flatMap((t) => [
        { matricule: `${code}-CB-${t.code.toUpperCase()}`, role: 'chef_bloc' as const, libelle: `Chef de bloc ${t.nom}` },
        { matricule: `${code}-OP-${t.code.toUpperCase()}`, role: 'operateur' as const, libelle: `Opérateur ${t.nom}` },
      ]),
    ];

    console.log(`\n${c.nom} (${code}) — ${c.turbines.length} turbine(s)`);
    for (const a of agents) {
      if (a.matricule.length > 20) {
        console.log(`  ⚠ ${a.matricule} : matricule trop long (20 caractères max.), ignoré — raccourcissez le code de la centrale ou de la turbine.`);
        continue;
      }
      const existant = await prisma.utilisateur.findUnique({ where: { matricule: a.matricule } });
      if (existant) {
        await prisma.utilisateur.update({
          where: { id: existant.id },
          data: { role: a.role, centrale_id: c.id, actif: true, modifie_le: new Date(), ...(RESET && { mot_de_passe_hash: hash }) },
        });
        maj++;
        console.log(`  = ${a.matricule.padEnd(16)} ${a.libelle.padEnd(22)} ${existant.prenom} ${existant.nom} (existant)`);
      } else {
        const { prenom, nom } = identite(a.matricule);
        await prisma.utilisateur.create({
          data: { matricule: a.matricule, prenom, nom, role: a.role, centrale_id: c.id, mot_de_passe_hash: hash },
        });
        crees++;
        console.log(`  + ${a.matricule.padEnd(16)} ${a.libelle.padEnd(22)} ${prenom} ${nom}`);
      }
    }
  }

  console.log(`\n${crees} agent(s) créé(s), ${maj} déjà présent(s).`);
  console.log(`Mot de passe des nouveaux agents : ${PASSWORD}${RESET ? ' (réinitialisé aussi pour les existants)' : ''}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

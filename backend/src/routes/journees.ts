import { Router, Request } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { triggerDueEssais } from './essais';
import {
  guardWrites, centraleOfJournee, viewCentraleId, viewTurbineId, assertWrite, sendError, HttpError, isUuid,
  todayUtcMidnight,
} from '../lib/scope';

const router = Router();
router.use(authenticate);

// Une journée d'exploitation par centrale et par date : toute écriture sur une
// journée existante n'est permise que dans sa propre centrale.
router.use(guardWrites(async (req, [first]) => {
  if (req.method === 'POST' && !first) return undefined; // création : contrôlée dans la route
  return centraleOfJournee(first);
}));

const CARRY_MAP: [string, string][] = [
  ['energie_active_24h',  'energie_active_00h'],
  ['reactif_fourni_24h',  'reactif_fourni_00h'],
  ['reactif_absorbe_24h', 'reactif_absorbe_00h'],
  ['auxiliaires_24h',     'auxiliaires_00h'],
  ['gaz_24h_nm3',         'gaz_00h_nm3'],
  ['gasoil_24h_l',        'gasoil_00h_l'],
  ['h_flamme_24h',        'h_flamme_00h'],
  ['h_pms_24h',           'h_pms_00h'],
  ['h_gaz_24h',           'h_gaz_00h'],
  ['h_gasoil_24h',        'h_gasoil_00h'],
  ['dem_manuel_24h',      'dem_manuel_00h'],
  ['dem_total_24h',       'dem_total_00h'],
  ['dem_rapide_24h',      'dem_rapide_00h'],
  ['allumage_24h',        'allumage_00h'],
  ['declenchement_24h',   'declenchement_00h'],
];

function previousDay(jourDate: Date) {
  const prevDay = new Date(jourDate);
  prevDay.setUTCDate(prevDay.getUTCDate() - 1);
  return prevDay;
}

/** Report des compteurs 24h de la veille vers le 00h du jour, turbine par turbine. */
async function carryPreviousCompteurs(journeeId: string, centraleId: string, jourDate: Date) {
  const prevJournee = await prisma.journee.findUnique({
    where: { centrale_id_jour: { centrale_id: centraleId, jour: previousDay(jourDate) } },
    include: { compteurs: true },
  });
  for (const prev of (prevJournee?.compteurs ?? []) as any[]) {
    const carry: Record<string, any> = {};
    for (const [from, to] of CARRY_MAP) {
      if (prev[from] != null) carry[to] = prev[from];
    }
    if (Object.keys(carry).length > 0) {
      await prisma.compteursJournaliers.create({
        data: { journee_id: journeeId, turbine_id: prev.turbine_id, ...carry },
      }).catch(() => {});
    }
  }
}

async function carryPreviousAlarmes(journeeId: string, centraleId: string, jourDate: Date) {
  const prevJournee = await prisma.journee.findUnique({
    where: { centrale_id_jour: { centrale_id: centraleId, jour: previousDay(jourDate) } },
    include: { alarmes: { where: { repetitive: true } } },
  });
  if (!prevJournee?.alarmes?.length) return;
  await prisma.alarme.createMany({
    data: prevJournee.alarmes.map(a => ({
      journee_id: journeeId,
      tag: a.tag,
      designation: a.designation,
      equipement: a.equipement,
      heure: a.heure,
      origine: a.origine,
      repetitive: true,
      premiere_apparition: a.premiere_apparition,
    })),
  });
}

async function initJournee(journeeId: string, centraleId: string, jourDate: Date) {
  await carryPreviousCompteurs(journeeId, centraleId, jourDate).catch(() => {});
  await carryPreviousAlarmes(journeeId, centraleId, jourDate).catch(() => {});
  await triggerDueEssais(journeeId, jourDate, centraleId).catch(() => {});
}

const personne = { select: { id: true, nom: true, prenom: true } };
const journeeInclude = {
  centrale: { select: { id: true, nom: true, code: true } },
  postes: { include: { chefQuart: personne, chefBloc: personne, operateur1: personne, operateur2: personne } },
  compteurs: true,
  _count: { select: { releves_bloc: true, manouvres: true, alarmes: true, ordres_travaux: true } },
};

/**
 * Les compteurs sont tenus par turbine : l'API garde la forme historique
 * `journee.compteurs` (un objet) en ne renvoyant que ceux de la turbine consultée,
 * et expose la liste complète dans `compteurs_turbines`.
 */
function withTurbineCompteurs<T extends { compteurs?: any[] }>(req: Request, journee: T | null) {
  if (!journee) return journee;
  const list = journee.compteurs ?? [];
  const turbineId = viewTurbineId(req);
  const compteurs = (turbineId ? list.find((c: any) => c.turbine_id === turbineId) : list[0]) ?? null;
  return { ...journee, compteurs, compteurs_turbines: list };
}

router.get('/', async (req, res) => {
  try {
    const centraleId = await viewCentraleId(req);
    if (!centraleId) return res.json([]);
    const { from, to } = req.query;
    const where: any = { centrale_id: centraleId };
    if (from || to) {
      where.jour = {};
      if (from) where.jour.gte = new Date(from as string);
      if (to) where.jour.lte = new Date(to as string);
    }
    const journees = await prisma.journee.findMany({
      where,
      orderBy: { jour: 'desc' },
      include: {
        postes: { include: { chefQuart: { select: { nom: true, prenom: true } } } },
        _count: { select: { releves_bloc: true, manouvres: true, alarmes: true, ordres_travaux: true } },
      },
    });

    const incidentCounts = await prisma.manouvre.groupBy({
      by: ['journee_id'],
      where: { type_manouvre: 'incident', journee_id: { in: journees.map((j) => j.id) } },
      _count: { _all: true },
    });
    const incidentsByJournee = new Map(incidentCounts.map((c) => [c.journee_id, c._count._all]));

    res.json(journees.map((j) => ({ ...j, incidents_count: incidentsByJournee.get(j.id) ?? 0 })));
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/today', async (req, res) => {
  try {
    const centraleId = await viewCentraleId(req);
    if (!centraleId) return res.status(404).json({ error: 'Aucune centrale configurée' });
    const today = todayUtcMidnight();
    let journee = await prisma.journee.findUnique({
      where: { centrale_id_jour: { centrale_id: centraleId, jour: today } },
      include: journeeInclude,
    });
    if (!journee) {
      // Création automatique de la journée du jour de la centrale consultée.
      journee = await prisma.journee.upsert({
        where: { centrale_id_jour: { centrale_id: centraleId, jour: today } },
        create: { centrale_id: centraleId, jour: today },
        update: {},
        include: journeeInclude,
      });
      await initJournee(journee.id, centraleId, today);
    }
    res.json(withTurbineCompteurs(req, journee));
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/:id', async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Journée non trouvée' });
    const journee = await prisma.journee.findUnique({ where: { id: req.params.id }, include: journeeInclude });
    if (!journee) return res.status(404).json({ error: 'Journée non trouvée' });
    res.json(withTurbineCompteurs(req, journee));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/', async (req, res) => {
  try {
    const { jour, consignes_permanentes } = req.body;
    const centraleId = isUuid(req.body.centrale_id) ? req.body.centrale_id : await viewCentraleId(req);
    if (!centraleId) throw new HttpError(400, 'Centrale requise');
    assertWrite(req, centraleId);
    const jourDate = new Date(jour);
    const journee = await prisma.journee.create({
      data: { centrale_id: centraleId, jour: jourDate, consignes_permanentes },
    });
    await initJournee(journee.id, centraleId, jourDate);
    res.status(201).json(journee);
  } catch (err: any) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'Journée déjà existante pour cette date' });
    sendError(res, err);
  }
});

router.put('/:id', async (req, res) => {
  try {
    const { consignes_permanentes } = req.body;
    const journee = await prisma.journee.update({
      where: { id: req.params.id },
      data: { consignes_permanentes },
    });
    res.json(journee);
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/:id/valider-bloc', requireRole('chef_bloc', 'admin'), async (req, res) => {
  try {
    const journee = await prisma.journee.update({
      where: { id: req.params.id },
      data: { statut: 'valide_bloc', valide_bloc_par: req.user!.userId, valide_bloc_le: new Date() },
    });
    res.json(journee);
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/:id/valider-quart', requireRole('chef_quart', 'chef_exploitation', 'admin'), async (req, res) => {
  try {
    const journee = await prisma.journee.update({
      where: { id: req.params.id },
      data: { statut: 'valide_quart', valide_quart_par: req.user!.userId, valide_quart_le: new Date() },
    });
    res.json(journee);
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/:id/transmettre', requireRole('chef_exploitation', 'admin'), async (req, res) => {
  try {
    const journee = await prisma.journee.update({
      where: { id: req.params.id },
      data: { statut: 'transmis', transmis_le: new Date() },
    });
    res.json(journee);
  } catch (err) {
    sendError(res, err);
  }
});

export default router;

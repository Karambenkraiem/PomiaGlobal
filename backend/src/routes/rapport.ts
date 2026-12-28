import { Router } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { viewCentraleId, viewTurbineId } from '../lib/scope';

const router = Router();
router.use(authenticate);

router.get('/', async (req, res) => {
  try {
    const { date } = req.query;
    if (!date || typeof date !== 'string') {
      return res.status(400).json({ error: 'Paramètre date requis (YYYY-MM-DD)' });
    }

    const jour = new Date(date + 'T00:00:00.000Z');
    const centraleId = (await viewCentraleId(req)) ?? '00000000-0000-0000-0000-000000000000';
    const turbineId = viewTurbineId(req);
    const parTurbine = turbineId ? { turbine_id: turbineId } : {};

    const journeeBrute = await prisma.journee.findUnique({
      where: { centrale_id_jour: { centrale_id: centraleId, jour } },
      include: {
        centrale: { select: { id: true, nom: true, code: true } },
        postes: {
          include: {
            chefQuart:  { select: { nom: true, prenom: true, matricule: true } },
            chefBloc:   { select: { nom: true, prenom: true, matricule: true } },
            operateur1: { select: { nom: true, prenom: true, matricule: true } },
            operateur2: { select: { nom: true, prenom: true, matricule: true } },
          },
          orderBy: { tranche: 'asc' },
        },
        compteurs: { where: parTurbine },
        releves_bloc: {
          where: parTurbine,
          include: {
            generateur:  true,
            vibrations:  true,
            echappement: true,
            saiseur: { select: { nom: true, prenom: true, matricule: true } },
          },
          orderBy: { heure_releve: 'asc' },
        },
        manouvres: {
          where: turbineId ? { OR: [{ turbine_id: turbineId }, { turbine_id: null }] } : {},
          include: {
            saiseur: { select: { nom: true, prenom: true, matricule: true } },
            turbine: { select: { id: true, nom: true } },
          },
          orderBy: { heure_manouvre: 'asc' },
        },
        alarmes: {
          orderBy: { heure: 'asc' },
        },
        ordres_travaux: {
          orderBy: { date_debut: 'asc' },
        },
        demandes_service: {
          orderBy: { cree_le: 'asc' },
        },
      },
    });

    const journee = journeeBrute ? { ...journeeBrute, compteurs: journeeBrute.compteurs[0] ?? null } : null;

    const defauts = await prisma.materielDefectueux.findMany({
      where: {
        centrale_id: centraleId,
        date_declaration: { lte: new Date(date) },
        OR: [
          { date_cloture: null },
          { date_cloture: { gte: new Date(date) } },
        ],
      },
      orderBy: { date_declaration: 'asc' },
      include: {
        commentaireAuteur: { select: { nom: true, prenom: true } },
      },
    });

    res.json({ journee, defauts });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

export default router;

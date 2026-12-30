import { Router } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { sendError, HttpError } from '../lib/scope';

/**
 * Réglages généraux de l'instance. Pour l'instant : le nom de la société
 * exploitante, affiché dans le menu et en en-tête du rapport imprimé.
 * Vide par défaut, pour que l'application reste neutre (aucune société en dur).
 */
const router = Router();

const NOM_SOCIETE = 'nom_societe';
const MAX = 80;

async function lireReglages() {
  const ligne = await prisma.reglage.findUnique({ where: { cle: NOM_SOCIETE } });
  return { nom_societe: ligne?.valeur ?? process.env.NOM_SOCIETE ?? '' };
}

// Lecture publique : le nom de la société n'est pas une donnée sensible
// et la page de connexion peut l'afficher.
router.get('/', async (_req, res) => {
  try {
    res.json(await lireReglages());
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/', authenticate, requireRole('admin'), async (req, res) => {
  try {
    const brut = req.body?.nom_societe;
    if (typeof brut !== 'string') throw new HttpError(400, 'Nom de la société invalide');
    const valeur = brut.trim().replace(/\s+/g, ' ');
    if (valeur.length > MAX) throw new HttpError(400, `Nom de la société : ${MAX} caractères maximum`);
    await prisma.reglage.upsert({
      where: { cle: NOM_SOCIETE },
      create: { cle: NOM_SOCIETE, valeur },
      update: { valeur },
    });
    res.json(await lireReglages());
  } catch (err) {
    sendError(res, err);
  }
});

export default router;

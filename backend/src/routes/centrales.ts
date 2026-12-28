import { Router } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { sendError, HttpError } from '../lib/scope';
import { ensureCatalogue } from '../lib/catalogue';

const router = Router();
router.use(authenticate);

const turbineSelect = { id: true, centrale_id: true, nom: true, code: true, ordre: true, actif: true };

// Tout utilisateur connecté voit le parc entier (lecture seule hors de sa centrale).
router.get('/', async (req, res) => {
  try {
    const all = req.query.tous === 'true' && req.user!.role === 'admin';
    const centrales = await prisma.centrale.findMany({
      where: all ? {} : { actif: true },
      orderBy: { nom: 'asc' },
      include: {
        turbines: { where: all ? {} : { actif: true }, select: turbineSelect, orderBy: [{ ordre: 'asc' }, { nom: 'asc' }] },
        _count: { select: { utilisateurs: true } },
      },
    });
    res.json(centrales);
  } catch (err) {
    sendError(res, err);
  }
});

function cleanText(v: unknown, field: string, max: number): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) throw new HttpError(400, `${field} requis`);
  if (s.length > max) throw new HttpError(400, `${field} trop long (${max} caractères max.)`);
  return s;
}

function conflict(err: any, msg: string) {
  if (err?.code === 'P2002') return new HttpError(409, msg);
  return err;
}

// ── Centrales (administrateur) ──

router.post('/', requireRole('admin'), async (req, res) => {
  try {
    const nom = cleanText(req.body.nom, 'Nom', 100);
    const code = cleanText(req.body.code, 'Code', 20).toUpperCase();
    const centrale = await prisma.centrale
      .create({ data: { nom, code }, include: { turbines: { select: turbineSelect } } })
      .catch((e) => { throw conflict(e, 'Une centrale porte déjà ce nom ou ce code'); });
    await ensureCatalogue(centrale.id);
    res.status(201).json(centrale);
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/:id', requireRole('admin'), async (req, res) => {
  try {
    const data: any = { modifie_le: new Date() };
    if (req.body.nom !== undefined) data.nom = cleanText(req.body.nom, 'Nom', 100);
    if (req.body.code !== undefined) data.code = cleanText(req.body.code, 'Code', 20).toUpperCase();
    if (req.body.actif !== undefined) data.actif = !!req.body.actif;
    const centrale = await prisma.centrale
      .update({ where: { id: req.params.id }, data })
      .catch((e) => { throw conflict(e, 'Une centrale porte déjà ce nom ou ce code'); });
    res.json(centrale);
  } catch (err) {
    sendError(res, err);
  }
});

// ── Turbines d'une centrale (administrateur) ──

router.post('/:id/turbines', requireRole('admin'), async (req, res) => {
  try {
    const centrale = await prisma.centrale.findUnique({ where: { id: req.params.id } });
    if (!centrale) throw new HttpError(404, 'Centrale introuvable');
    const nom = cleanText(req.body.nom, 'Nom', 100);
    const code = cleanText(req.body.code, 'Code', 20).toUpperCase();
    const max = await prisma.turbine.aggregate({ where: { centrale_id: centrale.id }, _max: { ordre: true } });
    const turbine = await prisma.turbine
      .create({
        data: { centrale_id: centrale.id, nom, code, ordre: (max._max.ordre ?? -1) + 1 },
        select: turbineSelect,
      })
      .catch((e) => { throw conflict(e, 'Une turbine de cette centrale porte déjà ce nom ou ce code'); });
    res.status(201).json(turbine);
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/turbines/:turbineId', requireRole('admin'), async (req, res) => {
  try {
    const data: any = { modifie_le: new Date() };
    if (req.body.nom !== undefined) data.nom = cleanText(req.body.nom, 'Nom', 100);
    if (req.body.code !== undefined) data.code = cleanText(req.body.code, 'Code', 20).toUpperCase();
    if (req.body.actif !== undefined) data.actif = !!req.body.actif;
    if (req.body.ordre !== undefined) data.ordre = Number(req.body.ordre) || 0;
    const turbine = await prisma.turbine
      .update({ where: { id: req.params.turbineId }, data, select: turbineSelect })
      .catch((e) => { throw conflict(e, 'Une turbine de cette centrale porte déjà ce nom ou ce code'); });
    res.json(turbine);
  } catch (err) {
    sendError(res, err);
  }
});

export default router;

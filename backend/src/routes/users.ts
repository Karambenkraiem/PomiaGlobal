import { Router } from 'express';
import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';

const userSelect = {
  id: true, nom: true, prenom: true, matricule: true, role: true, actif: true, cree_le: true,
  centrale_id: true, centrale: { select: { id: true, nom: true, code: true } },
};

/** null = aucune centrale (tout le parc en lecture). Seul l'administrateur peut en être dépourvu pour écrire partout. */
/** Rôles sans centrale : ils couvrent tout le parc. */
const ROLES_PARC = ['admin', 'md_center_assistant'];

async function parseCentrale(v: unknown): Promise<string | null | undefined> {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const c = await prisma.centrale.findUnique({ where: { id: String(v) } });
  if (!c) throw Object.assign(new Error('Centrale inconnue'), { status: 400 });
  return c.id;
}

const router = Router();

router.use(authenticate);

router.get('/', async (req, res) => {
  try {
    const users = await prisma.utilisateur.findMany({
      select: userSelect,
      orderBy: { nom: 'asc' },
    });
    res.json(users);
  } catch {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

router.post('/', requireRole('admin'), async (req, res) => {
  try {
    const { nom, prenom, matricule, role, password } = req.body;
    if (!nom || !prenom || !matricule || !role || !password) {
      return res.status(400).json({ error: 'Tous les champs sont requis' });
    }
    const centrale_id = await parseCentrale(req.body.centrale_id);
    const hash = await bcrypt.hash(password, 10);
    const user = await prisma.utilisateur.create({
      data: { nom, prenom, matricule, role, mot_de_passe_hash: hash, centrale_id: ROLES_PARC.includes(role) ? null : centrale_id ?? null },
      select: userSelect,
    });
    res.status(201).json(user);
  } catch (err: any) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    if (err.code === 'P2002') return res.status(409).json({ error: 'Matricule déjà utilisé' });
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

router.put('/:id', requireRole('admin'), async (req, res) => {
  try {
    const { nom, prenom, role, actif, password } = req.body;
    const data: any = { nom, prenom, role, actif, modifie_le: new Date() };
    const centrale_id = await parseCentrale(req.body.centrale_id);
    if (centrale_id !== undefined) data.centrale_id = centrale_id;
    if (ROLES_PARC.includes(role)) data.centrale_id = null;
    if (password) data.mot_de_passe_hash = await bcrypt.hash(password, 10);
    const user = await prisma.utilisateur.update({
      where: { id: req.params.id },
      data,
      select: userSelect,
    });
    res.json(user);
  } catch (err: any) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  try {
    if (req.params.id === req.user!.userId) {
      return res.status(400).json({ error: 'Impossible de supprimer son propre compte' });
    }
    await prisma.utilisateur.update({
      where: { id: req.params.id },
      data: { actif: false },
    });
    res.json({ message: 'Utilisateur désactivé' });
  } catch {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

export default router;

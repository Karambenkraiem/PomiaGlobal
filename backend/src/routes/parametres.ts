import { Router } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { sendError, HttpError, viewCentraleId, isUuid } from '../lib/scope';
import { FORMULAIRES, TYPES, CODES_STANDARDS } from '../lib/catalogue';
import type { Formulaire, TypeParametre } from '../lib/catalogue-defaut';

/**
 * Catalogue des paramètres de relevé.
 * Lecture : tout utilisateur connecté (les formulaires et la visualisation en dépendent).
 * Écriture : administrateur uniquement.
 */
const router = Router();
router.use(authenticate);

const include = { exclusions: { select: { turbine_id: true } } };

function serialize(p: any) {
  const { exclusions, ...rest } = p;
  return { ...rest, turbines_exclues: (exclusions ?? []).map((e: any) => e.turbine_id) };
}

function parseFormulaire(v: unknown): Formulaire {
  if (typeof v === 'string' && (FORMULAIRES as string[]).includes(v)) return v as Formulaire;
  throw new HttpError(400, 'Formulaire invalide (bloc | operateur)');
}

function text(v: unknown, field: string, max: number, required = true): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) {
    if (required) throw new HttpError(400, `${field} requis`);
    return null;
  }
  if (s.length > max) throw new HttpError(400, `${field} trop long (${max} caractères max.)`);
  return s;
}

function parseType(v: unknown): TypeParametre {
  if (typeof v === 'string' && (TYPES as string[]).includes(v)) return v as TypeParametre;
  throw new HttpError(400, 'Type invalide');
}

function parseOptions(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const opts = [...new Set(v.map((o) => (typeof o === 'string' ? o.trim() : '')).filter(Boolean))];
  if (opts.some((o) => o.length > 30)) throw new HttpError(400, 'Option trop longue (30 caractères max.)');
  return opts.slice(0, 12);
}

/** Code technique d'un paramètre ajouté, dérivé du libellé (minuscules, sans accent). */
function slug(s: string) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50) || 'parametre';
}

// GET /api/parametres?formulaire=bloc[&centrale_id=…][&tous=true]
// Sans `tous`, seuls les paramètres actifs sont renvoyés (usage des formulaires).
router.get('/', async (req, res) => {
  try {
    const formulaire = req.query.formulaire ? parseFormulaire(req.query.formulaire) : undefined;
    const centraleId = await viewCentraleId(req);
    if (!centraleId) return res.json([]);
    const tous = req.query.tous === 'true';
    const rows = await prisma.parametreReleve.findMany({
      where: { centrale_id: centraleId, ...(formulaire && { formulaire }), ...(!tous && { actif: true }) },
      include,
      orderBy: [{ formulaire: 'asc' }, { ordre: 'asc' }],
    });
    res.json(rows.map(serialize));
  } catch (err) {
    sendError(res, err);
  }
});

router.use(requireRole('admin'));

// Ajout d'un paramètre (stocké dans `valeurs` du relevé).
router.post('/', async (req, res) => {
  try {
    const centraleId = isUuid(req.body.centrale_id) ? req.body.centrale_id : await viewCentraleId(req);
    if (!centraleId || !(await prisma.centrale.findUnique({ where: { id: centraleId } }))) {
      throw new HttpError(404, 'Centrale introuvable');
    }
    const formulaire = parseFormulaire(req.body.formulaire);
    const libelle = text(req.body.libelle, 'Libellé', 150)!;
    const section = text(req.body.section, 'Section', 100)!;
    const type = parseType(req.body.type ?? 'nombre');
    const options = parseOptions(req.body.options);
    if (type === 'choix' && options.length < 2) throw new HttpError(400, 'Un choix demande au moins deux options');

    // Code unique dans la centrale, jamais celui d'une colonne standard.
    const base = slug(req.body.code || libelle);
    const existants = new Set(
      (await prisma.parametreReleve.findMany({ where: { centrale_id: centraleId, formulaire }, select: { code: true } }))
        .map((p) => p.code),
    );
    let code = base;
    for (let n = 2; existants.has(code) || CODES_STANDARDS[formulaire].has(code); n++) code = `${base}_${n}`;

    // Placé à la fin de sa section (ou à la fin du formulaire pour une nouvelle section).
    const dernier = await prisma.parametreReleve.findFirst({
      where: { centrale_id: centraleId, formulaire, section },
      orderBy: { ordre: 'desc' },
    });
    let ordre: number;
    if (dernier) {
      ordre = dernier.ordre + 1;
      await prisma.parametreReleve.updateMany({
        where: { centrale_id: centraleId, formulaire, ordre: { gte: ordre } },
        data: { ordre: { increment: 1 } },
      });
    } else {
      const max = await prisma.parametreReleve.aggregate({ where: { centrale_id: centraleId, formulaire }, _max: { ordre: true } });
      ordre = (max._max.ordre ?? 0) + 10;
    }

    const created = await prisma.parametreReleve.create({
      data: {
        centrale_id: centraleId, formulaire, section, code, libelle, type, options, ordre,
        unite: text(req.body.unite, 'Unité', 20, false),
        standard: false,
      },
      include,
    });
    res.status(201).json(serialize(created));
  } catch (err) {
    sendError(res, err);
  }
});

// Réordonnancement : liste complète des ids d'un formulaire, dans le nouvel ordre.
router.post('/reordonner', async (req, res) => {
  try {
    const ids: unknown = req.body.ids;
    if (!Array.isArray(ids) || !ids.every(isUuid)) throw new HttpError(400, 'Liste ids invalide');
    await prisma.$transaction(
      ids.map((id, i) => prisma.parametreReleve.update({ where: { id }, data: { ordre: (i + 1) * 10 } })),
    );
    res.json({ ok: true });
  } catch (err: any) {
    if (err?.code === 'P2025') return res.status(404).json({ error: 'Paramètre introuvable' });
    sendError(res, err);
  }
});

router.put('/:id', async (req, res) => {
  try {
    const p = await prisma.parametreReleve.findUnique({ where: { id: req.params.id } });
    if (!p) throw new HttpError(404, 'Paramètre introuvable');
    const data: any = { modifie_le: new Date() };
    if (req.body.libelle !== undefined) data.libelle = text(req.body.libelle, 'Libellé', 150);
    if (req.body.section !== undefined) data.section = text(req.body.section, 'Section', 100);
    if (req.body.unite !== undefined) data.unite = text(req.body.unite, 'Unité', 20, false);
    if (req.body.actif !== undefined) data.actif = !!req.body.actif;
    // Le type d'un paramètre standard suit sa colonne en base : seules ses options
    // (choix) restent modifiables.
    const type = req.body.type !== undefined && !p.standard ? parseType(req.body.type) : (p.type as TypeParametre);
    if (!p.standard) data.type = type;
    if (req.body.options !== undefined) data.options = parseOptions(req.body.options);
    if (type === 'choix' && (data.options ?? (p.options as string[])).length < 2) {
      throw new HttpError(400, 'Un choix demande au moins deux options');
    }
    const updated = await prisma.parametreReleve.update({ where: { id: p.id }, data, include });
    res.json(serialize(updated));
  } catch (err) {
    sendError(res, err);
  }
});

// Applicabilité par turbine : liste des turbines (de la même centrale) où le
// paramètre n'est pas saisi.
router.put('/:id/turbines', async (req, res) => {
  try {
    const p = await prisma.parametreReleve.findUnique({ where: { id: req.params.id } });
    if (!p) throw new HttpError(404, 'Paramètre introuvable');
    const exclues: unknown = req.body.turbines_exclues;
    if (!Array.isArray(exclues) || !exclues.every(isUuid)) throw new HttpError(400, 'Liste de turbines invalide');
    const valides = await prisma.turbine.count({ where: { id: { in: exclues }, centrale_id: p.centrale_id } });
    if (valides !== new Set(exclues).size) throw new HttpError(400, "Turbine d'une autre centrale");
    await prisma.$transaction([
      prisma.parametreTurbineExclusion.deleteMany({ where: { parametre_id: p.id } }),
      prisma.parametreTurbineExclusion.createMany({
        data: [...new Set(exclues)].map((turbine_id) => ({ parametre_id: p.id, turbine_id })),
      }),
    ]);
    const updated = await prisma.parametreReleve.findUnique({ where: { id: p.id }, include });
    res.json(serialize(updated));
  } catch (err) {
    sendError(res, err);
  }
});

// Suppression : paramètre ajouté uniquement. Un paramètre standard correspond à une
// colonne historique utilisée par le tableau de bord et le rapport : il se désactive.
// Les valeurs déjà saisies restent dans les relevés (non affichées).
router.delete('/:id', async (req, res) => {
  try {
    const p = await prisma.parametreReleve.findUnique({ where: { id: req.params.id } });
    if (!p) throw new HttpError(404, 'Paramètre introuvable');
    if (p.standard) throw new HttpError(400, 'Paramètre standard : désactivez-le au lieu de le supprimer.');
    await prisma.parametreReleve.delete({ where: { id: p.id } });
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err);
  }
});

// Copie du catalogue d'une autre centrale (libellés, sections, ordre, activation,
// paramètres ajoutés). Les exclusions par turbine ne sont pas copiées : elles
// dépendent des turbines de chaque centrale.
router.post('/copier', async (req, res) => {
  try {
    const { source_centrale_id, centrale_id } = req.body;
    const formulaire = parseFormulaire(req.body.formulaire);
    if (!isUuid(source_centrale_id) || !isUuid(centrale_id) || source_centrale_id === centrale_id) {
      throw new HttpError(400, 'Centrales source et cible requises (différentes)');
    }
    const source = await prisma.parametreReleve.findMany({ where: { centrale_id: source_centrale_id, formulaire } });
    if (source.length === 0) throw new HttpError(404, 'La centrale source n’a aucun paramètre pour ce formulaire');
    await prisma.$transaction(
      source.map((s) => {
        const fields = {
          section: s.section, libelle: s.libelle, unite: s.unite, type: s.type,
          options: s.options as any, ordre: s.ordre, actif: s.actif, modifie_le: new Date(),
        };
        return prisma.parametreReleve.upsert({
          where: { centrale_id_formulaire_code: { centrale_id, formulaire, code: s.code } },
          create: { ...fields, centrale_id, formulaire, code: s.code, standard: s.standard },
          update: fields,
        });
      }),
    );
    res.json({ copies: source.length });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;

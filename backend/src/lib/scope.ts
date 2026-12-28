import { Request, Response, NextFunction } from 'express';
import prisma from './prisma';

/**
 * Cloisonnement par centrale.
 *
 * - Lecture : tout utilisateur connecté peut consulter n'importe quelle centrale.
 *   La centrale consultée est donnée par l'en-tête `X-Centrale-Id` (sélecteur de
 *   l'interface) ; à défaut, la centrale de l'utilisateur, puis la première du parc.
 * - Écriture (saisie, modification, suppression, validation) : uniquement dans la
 *   centrale de l'utilisateur. L'administrateur écrit partout.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MSG_LECTURE_SEULE =
  'Lecture seule : vous ne pouvez saisir ou modifier que les données de votre centrale.';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function isAdmin(req: Request) {
  return req.user?.role === 'admin';
}

function uuidOrNull(v: unknown): string | null {
  return typeof v === 'string' && UUID_RE.test(v) ? v : null;
}

/** Centrale consultée par la requête (lecture). */
export async function viewCentraleId(req: Request): Promise<string | null> {
  const fromHeader = uuidOrNull(req.header('x-centrale-id')) ?? uuidOrNull(req.query.centrale_id);
  if (fromHeader) return fromHeader;
  if (req.user?.centraleId) return req.user.centraleId;
  const first = await prisma.centrale.findFirst({ where: { actif: true }, orderBy: { nom: 'asc' } });
  return first?.id ?? null;
}

/** Turbine consultée (facultative) : en-tête `X-Turbine-Id` ou `?turbine_id=`. */
export function viewTurbineId(req: Request): string | null {
  return uuidOrNull(req.query.turbine_id) ?? uuidOrNull(req.header('x-turbine-id'));
}

export function canWriteCentrale(req: Request, centraleId: string | null | undefined) {
  if (isAdmin(req)) return true;
  return !!centraleId && !!req.user?.centraleId && req.user.centraleId === centraleId;
}

export function assertWrite(req: Request, centraleId: string | null | undefined) {
  if (!canWriteCentrale(req, centraleId)) throw new HttpError(403, MSG_LECTURE_SEULE);
}

export async function centraleOfJournee(journeeId: string | null | undefined): Promise<string | null> {
  if (!uuidOrNull(journeeId)) return null;
  const j = await prisma.journee.findUnique({ where: { id: journeeId! }, select: { centrale_id: true } });
  return j?.centrale_id ?? null;
}

/**
 * Turbine d'une saisie : celle fournie (corps ou en-tête), qui doit appartenir à la
 * centrale ; sans précision, la seule turbine de la centrale si elle n'en a qu'une.
 */
export async function resolveTurbine(req: Request, centraleId: string, explicit?: unknown): Promise<string> {
  const wanted = uuidOrNull(explicit) ?? viewTurbineId(req);
  if (wanted) {
    const t = await prisma.turbine.findUnique({ where: { id: wanted }, select: { centrale_id: true } });
    if (!t || t.centrale_id !== centraleId) {
      throw new HttpError(400, "Cette turbine n'appartient pas à la centrale de la journée.");
    }
    return wanted;
  }
  const turbines = await prisma.turbine.findMany({ where: { centrale_id: centraleId, actif: true }, select: { id: true } });
  if (turbines.length === 1) return turbines[0].id;
  throw new HttpError(400, 'Choisissez la turbine concernée.');
}

type Resolver = (req: Request, segments: string[]) => Promise<string | null | undefined>;

/**
 * Middleware de routeur : pour toute requête d'écriture, `resolve` renvoie la
 * centrale concernée (undefined = route non concernée, null = ressource introuvable).
 */
export function guardWrites(resolve: Resolver) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    try {
      const segments = req.path.split('/').filter(Boolean);
      const centraleId = await resolve(req, segments);
      if (centraleId === undefined) return next();
      if (centraleId === null) return res.status(404).json({ error: 'Ressource introuvable' });
      assertWrite(req, centraleId);
      next();
    } catch (err) {
      sendError(res, err);
    }
  };
}

export function sendError(res: Response, err: unknown, fallback = 'Erreur serveur') {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  return res.status(500).json({ error: fallback });
}

/** Centrale d'une ressource rattachée à une journée, par son id. */
export async function centraleViaJournee(
  lookup: (id: string) => Promise<{ journee_id: string } | null>,
  id: string | undefined,
): Promise<string | null> {
  if (!uuidOrNull(id)) return null;
  const row = await lookup(id!);
  return row ? centraleOfJournee(row.journee_id) : null;
}

export function isUuid(v: unknown): v is string {
  return uuidOrNull(v) !== null;
}

/** Date du jour (minuit UTC) au fuseau du serveur. */
export function todayUtcMidnight(): Date {
  const now = new Date();
  const s = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return new Date(s + 'T00:00:00.000Z');
}

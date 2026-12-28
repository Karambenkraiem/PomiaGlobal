import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';

export interface JWTPayload {
  userId: string;
  role: string;
  matricule: string;
  nom: string;
  prenom: string;
  /** Centrale de rattachement, relue en base à chaque requête (null : tout le parc / aucune). */
  centraleId?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: JWTPayload;
    }
  }
}

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Non authentifié' });
  }
  const token = auth.slice(7);
  let payload: JWTPayload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET!) as JWTPayload;
  } catch {
    return res.status(401).json({ error: 'Token invalide ou expiré' });
  }
  try {
    // Rôle et centrale relus en base : un changement fait par l'administrateur
    // s'applique immédiatement, sans attendre l'expiration du jeton.
    const u = await prisma.utilisateur.findUnique({
      where: { id: payload.userId },
      select: { role: true, actif: true, centrale_id: true },
    });
    if (!u || !u.actif) return res.status(401).json({ error: 'Compte désactivé' });
    req.user = { ...payload, role: u.role, centraleId: u.centrale_id };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    next();
  };
}

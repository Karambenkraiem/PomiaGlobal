-- Exécuté au démarrage du backend, AVANT `prisma db push` (voir Dockerfile).
--
-- Passage au multi-centrales : `db push` refuse (sans --accept-data-loss) d'ajouter
-- de nouvelles contraintes d'unicité sur des tables déjà remplies. On crée donc
-- ici, sans rien supprimer, les colonnes et index uniques attendus par le schéma ;
-- `db push` les trouve déjà en place et applique le reste sans avertissement.
-- Idempotent : sans effet sur une base neuve (tables absentes) ou déjà migrée.

DO $$
BEGIN
  IF to_regclass('public.journees') IS NOT NULL THEN
    ALTER TABLE journees ADD COLUMN IF NOT EXISTS centrale_id uuid;
    CREATE UNIQUE INDEX IF NOT EXISTS journees_centrale_id_jour_key ON journees (centrale_id, jour);
  END IF;

  IF to_regclass('public.releves_chef_bloc') IS NOT NULL THEN
    ALTER TABLE releves_chef_bloc ADD COLUMN IF NOT EXISTS turbine_id uuid;
    CREATE UNIQUE INDEX IF NOT EXISTS releves_chef_bloc_journee_id_turbine_id_heure_releve_key
      ON releves_chef_bloc (journee_id, turbine_id, heure_releve);
  END IF;

  IF to_regclass('public.releves_operateur') IS NOT NULL THEN
    ALTER TABLE releves_operateur ADD COLUMN IF NOT EXISTS turbine_id uuid;
    CREATE UNIQUE INDEX IF NOT EXISTS releves_operateur_journee_id_turbine_id_heure_releve_key
      ON releves_operateur (journee_id, turbine_id, heure_releve);
  END IF;

  IF to_regclass('public.compteurs_journaliers') IS NOT NULL THEN
    ALTER TABLE compteurs_journaliers ADD COLUMN IF NOT EXISTS turbine_id uuid;
    CREATE UNIQUE INDEX IF NOT EXISTS compteurs_journaliers_journee_id_turbine_id_key
      ON compteurs_journaliers (journee_id, turbine_id);
  END IF;
END $$;

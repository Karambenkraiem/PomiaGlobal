import { Building2, Cog, Eye, PencilLine } from 'lucide-react';
import { useCentrale } from '../contexts/CentraleContext';
import { useAuth } from '../contexts/AuthContext';

/**
 * Choix de la centrale et de la turbine consultées. Hors de sa propre centrale,
 * l'utilisateur est en lecture seule (badge « Lecture seule »).
 */
export default function CentraleSelector() {
  const { user } = useAuth();
  const { centrales, centrale, turbines, turbine, setCentraleId, setTurbineId, canEdit } = useCentrale();

  if (!centrale) return null;

  const selectCls =
    'bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-blue-500 max-w-[11rem]';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1.5 text-xs text-slate-400">
        <Building2 size={14} className="text-slate-500" />
        <span className="hidden sm:inline">Centrale</span>
        <select
          value={centrale.id}
          onChange={(e) => setCentraleId(e.target.value)}
          className={selectCls}
          aria-label="Centrale consultée"
        >
          {centrales.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nom}
              {c.id === user?.centrale_id ? ' (ma centrale)' : ''}
            </option>
          ))}
        </select>
      </label>

      {turbines.length > 0 && (
        <label className="flex items-center gap-1.5 text-xs text-slate-400">
          <Cog size={14} className="text-slate-500" />
          <span className="hidden sm:inline">Turbine</span>
          {turbines.length === 1 ? (
            <span className="px-2 py-1 rounded bg-slate-800 border border-slate-700 text-slate-100">{turbines[0].nom}</span>
          ) : (
            <select
              value={turbine?.id ?? ''}
              onChange={(e) => setTurbineId(e.target.value)}
              className={selectCls}
              aria-label="Turbine consultée"
            >
              {turbines.map((t) => (
                <option key={t.id} value={t.id}>{t.nom}</option>
              ))}
            </select>
          )}
        </label>
      )}

      {canEdit ? (
        <span className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400">
          <PencilLine size={11} /> Saisie autorisée
        </span>
      ) : (
        <span
          className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-amber-500/10 text-amber-400"
          title="Vous pouvez consulter cette centrale, mais la saisie et la modification sont réservées à ses agents."
        >
          <Eye size={11} /> Lecture seule
        </span>
      )}
    </div>
  );
}

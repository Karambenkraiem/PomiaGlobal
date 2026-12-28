import type { ParametreReleve } from '../types';
import { getParamValue, groupBySection, setParamValue } from '../lib/catalogue';

/**
 * Champs de saisie d'un relevé, générés à partir du catalogue de la centrale
 * (sections, libellés, unités, types définis par l'administrateur).
 */

const INPUT = 'w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-white text-sm focus:outline-none focus:border-amber-500';

/** Entrée : passe au champ suivant du formulaire (saisie rapide au clavier). */
export function onEnterNext(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const box = (e.currentTarget as HTMLElement).closest('[data-form]') as HTMLElement | null;
  if (!box) return;
  const all = Array.from(
    box.querySelectorAll('input:not([disabled]):not([type=range]),select:not([disabled]),textarea:not([disabled])'),
  ) as HTMLElement[];
  const i = all.indexOf(e.currentTarget as HTMLElement);
  if (i >= 0 && i < all.length - 1) all[i + 1].focus();
}

export function SectHead({ t }: { t: string }) {
  return (
    <div className="flex items-center gap-1.5 pt-2 first:pt-0">
      <span className="text-[10px] font-bold text-amber-400 uppercase tracking-widest whitespace-nowrap">{t}</span>
      <div className="flex-1 h-px bg-slate-700" />
    </div>
  );
}

function Label({ p }: { p: ParametreReleve }) {
  return (
    <label className="block text-xs text-slate-400 mb-0.5">
      {p.libelle}
      {p.unite && p.type !== 'niveau' && <span className="ml-1 text-slate-500">({p.unite})</span>}
    </label>
  );
}

function NumberField({ p, value, set }: { p: ParametreReleve; value: any; set: (v: any) => void }) {
  return (
    <div>
      <Label p={p} />
      <input type="number" step={p.type === 'entier' ? 1 : 'any'} value={value ?? ''} onKeyDown={onEnterNext}
        onChange={(e) => {
          if (e.target.value === '') return set(null);
          const n = p.type === 'entier' ? parseInt(e.target.value, 10) : parseFloat(e.target.value);
          set(Number.isNaN(n) ? null : n);
        }}
        className={INPUT} />
    </div>
  );
}

function TextField({ p, value, set }: { p: ParametreReleve; value: any; set: (v: any) => void }) {
  return (
    <div>
      <Label p={p} />
      <input type="text" maxLength={500} value={value ?? ''} onKeyDown={onEnterNext}
        onChange={(e) => set(e.target.value === '' ? null : e.target.value)}
        className={INPUT} />
    </div>
  );
}

function ChoiceField({ p, value, set }: { p: ParametreReleve; value: any; set: (v: any) => void }) {
  return (
    <div>
      <label className="block text-xs text-slate-400 mb-1">{p.libelle}</label>
      <div className="flex gap-2">
        {p.options.map((o) => (
          <button key={o} type="button" onClick={() => set(value === o ? '' : o)}
            className={`flex-1 py-2 rounded text-sm font-medium border transition-colors text-center ${
              value === o
                ? 'bg-amber-500 border-amber-500 text-slate-900'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-amber-500/50 hover:text-white'
            }`}>
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

function LevelField({ p, value, set }: { p: ParametreReleve; value: any; set: (v: any) => void }) {
  const pct = value != null && value !== '' ? Math.min(100, Math.max(0, Number(value))) : null;
  const fillColor = pct == null ? 'bg-slate-700' : pct <= 20 ? 'bg-red-500' : pct <= 50 ? 'bg-amber-500' : 'bg-green-500';
  const textColor = pct == null ? 'text-slate-600' : pct <= 20 ? 'text-red-400' : pct <= 50 ? 'text-amber-400' : 'text-green-400';
  const displayLabel = pct == null ? '—' : pct === 0 ? 'Vide' : pct === 100 ? 'Full' : `${pct}%`;
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs text-slate-400">{p.libelle}</label>
        <span className={`text-xs font-bold tabular-nums ${textColor}`}>{displayLabel}</span>
      </div>
      <div className="relative h-7">
        <div className="absolute inset-0 bg-slate-800 border border-slate-700 rounded-full overflow-hidden">
          <div className={`h-full rounded-full transition-all duration-150 ${fillColor}`} style={{ width: `${pct ?? 0}%` }} />
        </div>
        {[25, 50, 75].map((t) => (
          <div key={t} className="absolute top-0 bottom-0 w-px bg-slate-600/60 pointer-events-none" style={{ left: `${t}%` }} />
        ))}
        <input type="range" min={0} max={100} step={1} value={pct ?? 0}
          onChange={(e) => set(parseInt(e.target.value, 10))}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
      </div>
      <div className="flex justify-between text-[9px] text-slate-600 mt-0.5 select-none">
        <span>0</span><span>25%</span><span>50%</span><span>75%</span><span>Full</span>
      </div>
    </div>
  );
}

export function ParamField({ p, value, set }: { p: ParametreReleve; value: any; set: (v: any) => void }) {
  switch (p.type) {
    case 'choix': return <ChoiceField p={p} value={value} set={set} />;
    case 'niveau': return <LevelField p={p} value={value} set={set} />;
    case 'texte': return <TextField p={p} value={value} set={set} />;
    default: return <NumberField p={p} value={value} set={set} />;
  }
}

/**
 * Formulaire complet : sections du catalogue réparties en colonnes.
 * `setForm` reçoit une fonction de mise à jour (comme un setState React).
 */
export default function ReleveFields({ params, form, setForm, columns = 4, isLoading }: {
  params: ParametreReleve[];
  form: any;
  setForm: (updater: (s: any) => any) => void;
  columns?: 2 | 4;
  isLoading?: boolean;
}) {
  if (isLoading) return <p className="text-sm text-slate-500">Chargement du catalogue…</p>;
  if (params.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        Aucun paramètre à saisir pour cette turbine. L'administrateur peut les définir dans « Catalogue des relevés ».
      </p>
    );
  }
  const cols = columns === 4 ? 'columns-1 sm:columns-2 lg:columns-4' : 'columns-1 lg:columns-2';
  return (
    <div className={`${cols} gap-6`}>
      {groupBySection(params).map(({ section, params: ps }) => (
        <div key={section} className="break-inside-avoid space-y-2 mb-4">
          <SectHead t={section} />
          {ps.map((p) => (
            <ParamField key={p.id} p={p} value={getParamValue(form, p)}
              set={(v) => setForm((s) => setParamValue(s, p, v))} />
          ))}
        </div>
      ))}
    </div>
  );
}

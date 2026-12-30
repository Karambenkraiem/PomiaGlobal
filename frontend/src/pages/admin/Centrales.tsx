import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Check, X, Building2, Cog, Power, ArrowUp, ArrowDown, Briefcase } from 'lucide-react';
import PageHeader from '../../components/PageHeader';
import Modal from '../../components/Modal';
import { centralesApi, reglagesApi } from '../../lib/api';
import type { Reglages } from '../../lib/societe';
import type { Centrale, Turbine } from '../../types';

const inputCls =
  'w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-amber-500';

type Edition =
  | { kind: 'centrale'; centrale?: Centrale }
  | { kind: 'turbine'; centraleId: string; turbine?: Turbine };

/**
 * Nom de la société exploitante : affiché dans le menu latéral et en en-tête
 * du rapport imprimé. Vide = libellés neutres (« Parc de production »).
 */
function CarteSociete() {
  const qc = useQueryClient();
  const { data } = useQuery<Reglages>({ queryKey: ['reglages'], queryFn: reglagesApi.get });
  const [nom, setNom] = useState<string | null>(null);
  const valeur = nom ?? data?.nom_societe ?? '';
  const modifie = nom !== null && nom.trim() !== (data?.nom_societe ?? '');

  const saveMut = useMutation({
    mutationFn: () => reglagesApi.update({ nom_societe: valeur }),
    onSuccess: (r: Reglages) => { qc.setQueryData(['reglages'], r); setNom(null); },
  });

  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg px-4 py-3">
      <div className="flex items-center gap-2 mb-2">
        <Briefcase size={16} className="text-amber-400" />
        <span className="text-white font-medium">Société exploitante</span>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          className={inputCls}
          value={valeur}
          maxLength={80}
          placeholder="Ex. : Société Nationale d’Électricité"
          onChange={(e) => setNom(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && modifie) saveMut.mutate(); }}
        />
        <button
          onClick={() => saveMut.mutate()}
          disabled={!modifie || saveMut.isPending}
          className="flex items-center justify-center gap-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-slate-900 font-medium px-3 py-2 rounded-lg text-sm whitespace-nowrap"
        >
          <Check size={14} /> Enregistrer
        </button>
      </div>
      <p className="text-xs text-slate-500 mt-2">
        Affiché dans le menu (« Parc de production … ») et en en-tête du rapport imprimé. Laissez vide pour des libellés neutres.
      </p>
      {saveMut.isError && (
        <p className="text-xs text-red-400 mt-1">
          {(saveMut.error as any)?.response?.data?.error ?? 'Enregistrement impossible'}
        </p>
      )}
    </div>
  );
}

/**
 * Parc de production : centrales et turbines. Aucune suppression — une centrale ou une
 * turbine désactivée disparaît des listes de saisie mais garde son historique.
 */
export default function Centrales() {
  const qc = useQueryClient();
  const [edition, setEdition] = useState<Edition | null>(null);
  const [form, setForm] = useState({ nom: '', code: '' });

  const { data: centrales = [], isLoading } = useQuery<Centrale[]>({
    queryKey: ['centrales', 'tous'],
    queryFn: () => centralesApi.list(true),
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ['centrales'] });

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!edition) return;
      if (edition.kind === 'centrale') {
        return edition.centrale
          ? centralesApi.update(edition.centrale.id, form)
          : centralesApi.create(form);
      }
      return edition.turbine
        ? centralesApi.updateTurbine(edition.turbine.id, form)
        : centralesApi.createTurbine(edition.centraleId, form);
    },
    onSuccess: () => { refresh(); setEdition(null); },
  });

  const toggleCentrale = useMutation({
    mutationFn: (c: Centrale) => centralesApi.update(c.id, { actif: !c.actif }),
    onSuccess: refresh,
  });
  const updateTurbine = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => centralesApi.updateTurbine(id, data),
    onSuccess: refresh,
  });

  function open(e: Edition) {
    saveMut.reset();
    setEdition(e);
    if (e.kind === 'centrale') setForm({ nom: e.centrale?.nom ?? '', code: e.centrale?.code ?? '' });
    else setForm({ nom: e.turbine?.nom ?? '', code: e.turbine?.code ?? '' });
  }

  /** Échange l'ordre d'affichage de deux turbines voisines. */
  function move(turbines: Turbine[], index: number, delta: -1 | 1) {
    const a = turbines[index];
    const b = turbines[index + delta];
    if (!a || !b) return;
    updateTurbine.mutate({ id: a.id, data: { ordre: b.ordre === a.ordre ? b.ordre + delta : b.ordre } });
    updateTurbine.mutate({ id: b.id, data: { ordre: a.ordre } });
  }

  const titre = !edition
    ? ''
    : edition.kind === 'centrale'
      ? edition.centrale ? 'Modifier la centrale' : 'Nouvelle centrale'
      : edition.turbine ? 'Modifier la turbine' : 'Nouvelle turbine';

  return (
    <div>
      <PageHeader
        title="Centrales & turbines"
        subtitle="Parc de production : chaque agent est rattaché à une centrale (Administration › Utilisateurs)"
        actions={
          <button
            onClick={() => open({ kind: 'centrale' })}
            className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-slate-900 font-medium px-3 py-1.5 rounded-lg text-sm"
          >
            <Plus size={14} /> Nouvelle centrale
          </button>
        }
      />

      <div className="p-3 sm:p-6 space-y-4">
        <CarteSociete />
        {isLoading && <p className="text-slate-500 text-sm">Chargement…</p>}
        {!isLoading && centrales.length === 0 && (
          <p className="text-slate-500 text-sm">Aucune centrale. Commencez par en créer une.</p>
        )}

        {centrales.map((c) => {
          const turbines = [...c.turbines].sort((x, y) => x.ordre - y.ordre || x.nom.localeCompare(y.nom, 'fr'));
          return (
            <div key={c.id} className={`bg-slate-900 border border-slate-700 rounded-lg ${c.actif === false ? 'opacity-60' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  <Building2 size={16} className="text-amber-400 flex-shrink-0" />
                  <span className="text-white font-medium truncate">{c.nom}</span>
                  <span className="font-mono text-xs text-slate-500">{c.code}</span>
                  {c.actif === false && <span className="text-xs px-2 py-0.5 rounded-full bg-red-400/10 text-red-400">Inactive</span>}
                  <span className="text-xs text-slate-500">· {c._count?.utilisateurs ?? 0} agent(s)</span>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => open({ kind: 'turbine', centraleId: c.id })}
                    className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200">
                    <Plus size={12} /> Turbine
                  </button>
                  <button onClick={() => open({ kind: 'centrale', centrale: c })} title="Renommer"
                    className="p-1.5 text-slate-500 hover:text-amber-400"><Pencil size={13} /></button>
                  <button onClick={() => toggleCentrale.mutate(c)} title={c.actif === false ? 'Réactiver' : 'Désactiver'}
                    className={`p-1.5 ${c.actif === false ? 'text-slate-500 hover:text-green-400' : 'text-slate-500 hover:text-red-400'}`}>
                    <Power size={13} />
                  </button>
                </div>
              </div>

              {turbines.length === 0 ? (
                <p className="px-4 py-3 text-xs text-slate-500">
                  Aucune turbine : ajoutez-en au moins une pour permettre la saisie des relevés.
                </p>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {turbines.map((t, i) => (
                    <li key={t.id} className={`flex items-center justify-between px-4 py-2 ${t.actif ? '' : 'opacity-60'}`}>
                      <div className="flex items-center gap-2 min-w-0">
                        <Cog size={13} className="text-slate-500 flex-shrink-0" />
                        <span className="text-slate-200 text-sm truncate">{t.nom}</span>
                        <span className="font-mono text-xs text-slate-500">{t.code}</span>
                        {!t.actif && <span className="text-xs px-2 py-0.5 rounded-full bg-red-400/10 text-red-400">Inactive</span>}
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button onClick={() => move(turbines, i, -1)} disabled={i === 0} title="Monter"
                          className="p-1 text-slate-500 hover:text-white disabled:opacity-30"><ArrowUp size={13} /></button>
                        <button onClick={() => move(turbines, i, 1)} disabled={i === turbines.length - 1} title="Descendre"
                          className="p-1 text-slate-500 hover:text-white disabled:opacity-30"><ArrowDown size={13} /></button>
                        <button onClick={() => open({ kind: 'turbine', centraleId: c.id, turbine: t })} title="Renommer"
                          className="p-1 text-slate-500 hover:text-amber-400"><Pencil size={13} /></button>
                        <button onClick={() => updateTurbine.mutate({ id: t.id, data: { actif: !t.actif } })}
                          title={t.actif ? 'Désactiver' : 'Réactiver'}
                          className={`p-1 ${t.actif ? 'text-slate-500 hover:text-red-400' : 'text-slate-500 hover:text-green-400'}`}>
                          <Power size={13} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <Modal open={!!edition} onClose={() => setEdition(null)} title={titre} size="sm">
        <div className="space-y-4">
          <div>
            <label className="block text-sm text-slate-400 mb-1">Nom *</label>
            <input value={form.nom} onChange={(e) => setForm({ ...form, nom: e.target.value })}
              placeholder={edition?.kind === 'turbine' ? 'ex. TG2' : "ex. Bir M'cherga"} className={inputCls} />
          </div>
          <div>
            <label className="block text-sm text-slate-400 mb-1">Code court *</label>
            <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              placeholder={edition?.kind === 'turbine' ? 'ex. TG2' : 'ex. BMC'} maxLength={20} className={`${inputCls} font-mono`} />
          </div>
          {saveMut.error && (
            <p className="text-red-400 text-sm">{(saveMut.error as any)?.response?.data?.error || 'Erreur'}</p>
          )}
          <div className="flex gap-3 pt-2">
            <button onClick={() => setEdition(null)}
              className="flex-1 flex items-center justify-center gap-1 bg-slate-800 hover:bg-slate-700 text-slate-300 py-2 rounded-lg text-sm">
              <X size={14} /> Annuler
            </button>
            <button onClick={() => saveMut.mutate()} disabled={saveMut.isPending || !form.nom.trim() || !form.code.trim()}
              className="flex-1 flex items-center justify-center gap-1 bg-amber-500 hover:bg-amber-600 text-slate-900 font-medium py-2 rounded-lg text-sm disabled:opacity-50">
              <Check size={14} /> {saveMut.isPending ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

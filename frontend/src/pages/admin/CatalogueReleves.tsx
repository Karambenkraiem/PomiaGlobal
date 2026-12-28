import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Trash2, Power, ArrowUp, ArrowDown, Copy, Search, ListChecks } from 'lucide-react';
import PageHeader from '../../components/PageHeader';
import Modal from '../../components/Modal';
import { parametresApi } from '../../lib/api';
import { groupBySection } from '../../lib/catalogue';
import { useCentrale } from '../../contexts/CentraleContext';
import type { FormulaireReleve, ParametreReleve, TypeParametre } from '../../types';

const inputCls =
  'w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-amber-500';

const TYPE_LABELS: Record<TypeParametre, string> = {
  nombre: 'Nombre',
  entier: 'Entier',
  choix: 'Choix (boutons)',
  niveau: 'Niveau (jauge %)',
  texte: 'Texte',
};

const FORMULAIRES: [FormulaireReleve, string][] = [
  ['bloc', 'Relevés chef de bloc'],
  ['operateur', 'Feuille opérateur'],
];

type Edition = { param?: ParametreReleve; section?: string };
type FormState = { section: string; libelle: string; unite: string; type: TypeParametre; options: string };

const errMsg = (e: unknown) => (e as any)?.response?.data?.error || 'Erreur';

/**
 * Catalogue des relevés de la centrale sélectionnée dans la barre du haut :
 * paramètres à saisir, libellés, unités, ordre, et applicabilité par turbine.
 */
export default function CatalogueReleves() {
  const qc = useQueryClient();
  const { centrale, centrales, turbines } = useCentrale();
  const [formulaire, setFormulaire] = useState<FormulaireReleve>('bloc');
  const [recherche, setRecherche] = useState('');
  const [edition, setEdition] = useState<Edition | null>(null);
  const [form, setForm] = useState<FormState>({ section: '', libelle: '', unite: '', type: 'nombre', options: '' });
  const [copieOpen, setCopieOpen] = useState(false);
  const [source, setSource] = useState('');
  const [aSupprimer, setASupprimer] = useState<ParametreReleve | null>(null);

  const queryKey = ['parametres', 'admin', formulaire, centrale?.id];
  const { data: params = [], isLoading } = useQuery<ParametreReleve[]>({
    queryKey,
    queryFn: () => parametresApi.list(formulaire, true),
    enabled: !!centrale,
  });

  // Rafraîchit aussi le catalogue utilisé par les formulaires de saisie.
  const refresh = () => qc.invalidateQueries({ queryKey: ['parametres'] });

  const saveMut = useMutation({
    mutationFn: () => {
      const options = form.options.split(',').map((o) => o.trim()).filter(Boolean);
      const data = { section: form.section, libelle: form.libelle, unite: form.unite, type: form.type, options };
      return edition?.param
        ? parametresApi.update(edition.param.id, data)
        : parametresApi.create({ ...data, formulaire, centrale_id: centrale?.id });
    },
    onSuccess: () => { refresh(); setEdition(null); },
  });
  const updateMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => parametresApi.update(id, data),
    onSuccess: refresh,
  });
  const turbinesMut = useMutation({
    mutationFn: ({ id, exclues }: { id: string; exclues: string[] }) => parametresApi.setTurbines(id, exclues),
    onSuccess: refresh,
  });
  const reorderMut = useMutation({
    mutationFn: (ids: string[]) => parametresApi.reorder(ids),
    onSuccess: refresh,
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => parametresApi.remove(id),
    onSuccess: () => { refresh(); setASupprimer(null); },
  });
  const copyMut = useMutation({
    mutationFn: () => parametresApi.copy({ source_centrale_id: source, centrale_id: centrale!.id, formulaire }),
    onSuccess: () => { refresh(); setCopieOpen(false); },
  });

  const sections = useMemo(() => groupBySection(params), [params]);
  const nomsSections = sections.map((s) => s.section);
  const filtre = recherche.trim().toLowerCase();
  const visibles = (ps: ParametreReleve[]) =>
    filtre ? ps.filter((p) => `${p.libelle} ${p.code} ${p.unite ?? ''}`.toLowerCase().includes(filtre)) : ps;

  function ouvrir(e: Edition) {
    saveMut.reset();
    setEdition(e);
    const p = e.param;
    setForm({
      section: p?.section ?? e.section ?? nomsSections[0] ?? '',
      libelle: p?.libelle ?? '',
      unite: p?.unite ?? '',
      type: p?.type ?? 'nombre',
      options: (p?.options ?? []).join(', '),
    });
  }

  /** Nouvel ordre complet après déplacement d'un paramètre dans sa section, ou d'une section entière. */
  function deplacerParam(section: ParametreReleve[], index: number, delta: -1 | 1) {
    const a = section[index];
    const b = section[index + delta];
    if (!a || !b) return;
    const ids = params.map((p) => p.id);
    const ia = ids.indexOf(a.id);
    const ib = ids.indexOf(b.id);
    [ids[ia], ids[ib]] = [ids[ib], ids[ia]];
    reorderMut.mutate(ids);
  }
  function deplacerSection(index: number, delta: -1 | 1) {
    const ordre = [...sections];
    const cible = index + delta;
    if (cible < 0 || cible >= ordre.length) return;
    [ordre[index], ordre[cible]] = [ordre[cible], ordre[index]];
    reorderMut.mutate(ordre.flatMap((s) => s.params.map((p) => p.id)));
  }

  function basculerTurbine(p: ParametreReleve, turbineId: string) {
    const exclues = p.turbines_exclues.includes(turbineId)
      ? p.turbines_exclues.filter((t) => t !== turbineId)
      : [...p.turbines_exclues, turbineId];
    turbinesMut.mutate({ id: p.id, exclues });
  }

  const erreur = [updateMut, turbinesMut, reorderMut].find((m) => m.error)?.error;
  const actifs = params.filter((p) => p.actif).length;

  if (!centrale) return <p className="p-6 text-slate-500 text-sm">Sélectionnez une centrale.</p>;

  return (
    <div>
      <PageHeader
        title="Catalogue des relevés"
        subtitle={`${centrale.nom} — paramètres saisis par les agents. Changez de centrale avec le sélecteur en haut de page.`}
        actions={
          <div className="flex flex-wrap gap-2">
            {centrales.length > 1 && (
              <button onClick={() => { copyMut.reset(); setSource(''); setCopieOpen(true); }}
                className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 rounded-lg text-sm">
                <Copy size={14} /> Copier d'une autre centrale
              </button>
            )}
            <button onClick={() => ouvrir({})}
              className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-slate-900 font-medium px-3 py-1.5 rounded-lg text-sm">
              <Plus size={14} /> Nouveau paramètre
            </button>
          </div>
        }
      />

      <div className="p-3 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg border border-slate-700 overflow-hidden">
            {FORMULAIRES.map(([k, lbl]) => (
              <button key={k} onClick={() => setFormulaire(k)}
                className={`px-3 py-1.5 text-sm ${formulaire === k ? 'bg-amber-500 text-slate-900 font-medium' : 'bg-slate-900 text-slate-300 hover:bg-slate-800'}`}>
                {lbl}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-2.5 text-slate-500" />
            <input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Rechercher…"
              className="bg-slate-800 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-sm text-white focus:outline-none focus:border-amber-500" />
          </div>
          <span className="text-xs text-slate-500">{actifs} actif(s) / {params.length}</span>
        </div>

        <div className="text-xs text-slate-400 bg-slate-900 border border-slate-800 rounded-lg px-4 py-3 space-y-1">
          <p><ListChecks size={12} className="inline mr-1 text-amber-400" />
            Cochez les turbines où chaque paramètre est relevé : décoché, il n'apparaît pas dans la saisie de cette turbine.</p>
          <p>Les paramètres <span className="text-sky-300">standards</span> alimentent le tableau de bord et le rapport : on peut les renommer ou les désactiver, pas les supprimer.
            Les paramètres <span className="text-emerald-300">ajoutés</span> peuvent être supprimés (les valeurs déjà saisies sont conservées mais ne s'affichent plus).</p>
        </div>

        {erreur && <p className="text-red-400 text-sm">{errMsg(erreur)}</p>}
        {isLoading && <p className="text-slate-500 text-sm">Chargement…</p>}

        {sections.map(({ section, params: ps }, si) => {
          const liste = visibles(ps);
          if (filtre && liste.length === 0) return null;
          return (
            <div key={section} className="bg-slate-900 border border-slate-700 rounded-lg overflow-x-auto">
              <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-slate-800">
                <span className="text-[11px] font-bold text-amber-400 uppercase tracking-widest">{section}</span>
                <div className="flex items-center gap-1">
                  <button onClick={() => ouvrir({ section })} title="Ajouter un paramètre dans cette section"
                    className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200">
                    <Plus size={12} /> Paramètre
                  </button>
                  <button disabled={si === 0 || !!filtre} onClick={() => deplacerSection(si, -1)} title="Monter la section"
                    className="p-1 text-slate-500 hover:text-amber-400 disabled:opacity-30"><ArrowUp size={13} /></button>
                  <button disabled={si === sections.length - 1 || !!filtre} onClick={() => deplacerSection(si, 1)} title="Descendre la section"
                    className="p-1 text-slate-500 hover:text-amber-400 disabled:opacity-30"><ArrowDown size={13} /></button>
                </div>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-500 border-b border-slate-800">
                    <th className="text-left font-normal px-4 py-1.5">Libellé</th>
                    <th className="text-left font-normal px-2 py-1.5">Unité</th>
                    <th className="text-left font-normal px-2 py-1.5">Type</th>
                    {turbines.map((t) => <th key={t.id} className="font-normal px-2 py-1.5 text-center whitespace-nowrap">{t.nom}</th>)}
                    <th className="px-2 py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {liste.map((p) => {
                    const i = ps.indexOf(p);
                    return (
                      <tr key={p.id} className={`border-b border-slate-800/60 hover:bg-slate-800/30 ${p.actif ? '' : 'opacity-50'}`}>
                        <td className="px-4 py-1.5">
                          <div className="text-slate-200">{p.libelle}</div>
                          <div className="text-[10px] font-mono text-slate-500">
                            {p.code} · <span className={p.standard ? 'text-sky-300/80' : 'text-emerald-300/80'}>{p.standard ? 'standard' : 'ajouté'}</span>
                            {!p.actif && <span className="text-red-400"> · désactivé</span>}
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-slate-400">{p.unite || '—'}</td>
                        <td className="px-2 py-1.5 text-slate-400 text-xs whitespace-nowrap">
                          {TYPE_LABELS[p.type]}{p.type === 'choix' && p.options.length > 0 && ` : ${p.options.join(' / ')}`}
                        </td>
                        {turbines.map((t) => (
                          <td key={t.id} className="px-2 py-1.5 text-center">
                            <input type="checkbox" checked={!p.turbines_exclues.includes(t.id)} disabled={turbinesMut.isPending}
                              onChange={() => basculerTurbine(p, t.id)}
                              title={`Relevé sur ${t.nom}`} className="accent-amber-500 w-4 h-4 cursor-pointer" />
                          </td>
                        ))}
                        <td className="px-2 py-1.5">
                          <div className="flex items-center justify-end gap-0.5">
                            <button disabled={i === 0 || !!filtre} onClick={() => deplacerParam(ps, i, -1)} title="Monter"
                              className="p-1 text-slate-500 hover:text-amber-400 disabled:opacity-30"><ArrowUp size={13} /></button>
                            <button disabled={i === ps.length - 1 || !!filtre} onClick={() => deplacerParam(ps, i, 1)} title="Descendre"
                              className="p-1 text-slate-500 hover:text-amber-400 disabled:opacity-30"><ArrowDown size={13} /></button>
                            <button onClick={() => ouvrir({ param: p })} title="Modifier"
                              className="p-1 text-slate-500 hover:text-amber-400"><Pencil size={13} /></button>
                            <button onClick={() => updateMut.mutate({ id: p.id, data: { actif: !p.actif } })}
                              title={p.actif ? 'Désactiver (masquer partout)' : 'Réactiver'}
                              className={`p-1 text-slate-500 ${p.actif ? 'hover:text-red-400' : 'hover:text-green-400'}`}><Power size={13} /></button>
                            {!p.standard && (
                              <button onClick={() => { deleteMut.reset(); setASupprimer(p); }} title="Supprimer"
                                className="p-1 text-slate-500 hover:text-red-400"><Trash2 size={13} /></button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>

      {/* ── Ajout / modification ── */}
      <Modal open={!!edition} onClose={() => setEdition(null)} title={edition?.param ? 'Modifier le paramètre' : 'Nouveau paramètre'}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); saveMut.mutate(); }}>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Section</label>
            <input list="sections-catalogue" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })}
              className={inputCls} placeholder="Section existante ou nouvelle" required />
            <datalist id="sections-catalogue">{nomsSections.map((s) => <option key={s} value={s} />)}</datalist>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Libellé</label>
            <input value={form.libelle} onChange={(e) => setForm({ ...form, libelle: e.target.value })} className={inputCls} required maxLength={150} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Unité</label>
              <input value={form.unite} onChange={(e) => setForm({ ...form, unite: e.target.value })} className={inputCls} maxLength={20} placeholder="°C, bar, MW…" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Type</label>
              <select value={form.type} disabled={!!edition?.param?.standard}
                onChange={(e) => setForm({ ...form, type: e.target.value as TypeParametre })} className={inputCls}>
                {(Object.keys(TYPE_LABELS) as TypeParametre[]).map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
              </select>
            </div>
          </div>
          {form.type === 'choix' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Options (séparées par des virgules)</label>
              <input value={form.options} onChange={(e) => setForm({ ...form, options: e.target.value })} className={inputCls} placeholder="P1, P2, P1+P2" />
            </div>
          )}
          {edition?.param?.standard && (
            <p className="text-xs text-slate-500">Paramètre standard : son type suit la colonne existante en base et ne peut pas changer.</p>
          )}
          {saveMut.error && <p className="text-red-400 text-sm">{errMsg(saveMut.error)}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEdition(null)} className="px-4 py-2 rounded-lg text-sm text-slate-400 hover:text-white">Annuler</button>
            <button type="submit" disabled={saveMut.isPending}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-amber-500 hover:bg-amber-600 text-slate-900 disabled:opacity-50">
              Enregistrer
            </button>
          </div>
        </form>
      </Modal>

      {/* ── Suppression ── */}
      <Modal open={!!aSupprimer} onClose={() => setASupprimer(null)} title="Supprimer le paramètre" size="sm">
        <p className="text-sm text-slate-300 mb-2">Supprimer « {aSupprimer?.libelle} » du catalogue de {centrale.nom} ?</p>
        <p className="text-xs text-slate-500 mb-4">Les valeurs déjà saisies restent enregistrées dans les relevés mais ne seront plus affichées.</p>
        {deleteMut.error && <p className="text-red-400 text-sm mb-2">{errMsg(deleteMut.error)}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={() => setASupprimer(null)} className="px-4 py-2 rounded-lg text-sm text-slate-400 hover:text-white">Annuler</button>
          <button onClick={() => aSupprimer && deleteMut.mutate(aSupprimer.id)} disabled={deleteMut.isPending}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-red-500 hover:bg-red-600 text-white disabled:opacity-50">Supprimer</button>
        </div>
      </Modal>

      {/* ── Copie depuis une autre centrale ── */}
      <Modal open={copieOpen} onClose={() => setCopieOpen(false)} title="Copier le catalogue d'une autre centrale" size="sm">
        <div className="space-y-3">
          <p className="text-sm text-slate-300">
            Formulaire : <span className="text-white">{FORMULAIRES.find(([k]) => k === formulaire)?.[1]}</span>.
            Les libellés, unités, sections, l'ordre et l'activation de la centrale source remplacent ceux de {centrale.nom} ;
            ses paramètres ajoutés sont recréés ici. Le choix des turbines n'est pas copié.
          </p>
          <select value={source} onChange={(e) => setSource(e.target.value)} className={inputCls}>
            <option value="">— Centrale source —</option>
            {centrales.filter((c) => c.id !== centrale.id).map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
          </select>
          {copyMut.error && <p className="text-red-400 text-sm">{errMsg(copyMut.error)}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => setCopieOpen(false)} className="px-4 py-2 rounded-lg text-sm text-slate-400 hover:text-white">Annuler</button>
            <button onClick={() => copyMut.mutate()} disabled={!source || copyMut.isPending}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-amber-500 hover:bg-amber-600 text-slate-900 disabled:opacity-50">Copier</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

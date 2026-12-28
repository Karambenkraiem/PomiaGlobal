import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { relevesApi, journeesApi } from '../lib/api';
import { useSelectedDate } from '../contexts/SelectedDateContext';
import PageHeader from '../components/PageHeader';
import Modal from '../components/Modal';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import DateInput from '../components/DateInput';
import TimeInput from '../components/TimeInput';
import { getTunisHour, tunisLocalToISOString } from '../lib/tz';
import { useCatalogue, groupBySection, getParamValue } from '../lib/catalogue';
import type { ParametreReleve } from '../types';

const SLOT_HOURS = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22];

// ─── Structure feuille opérateur ────────────────────────────────────────────
type FRow = { label: string; unit: string; get: (r: any) => any };
type FSection = { title: string; rows: FRow[] };

// ─── Structure feuille Chef de Bloc ─────────────────────────────────────────
type BRow = { label: string; unit: string; get: (r: any) => any };
type BSection = { title: string; rows: BRow[] };

/** Sections d'affichage construites depuis le catalogue de la centrale. */
function toSections(params: ParametreReleve[]): FSection[] {
  return groupBySection(params).map(({ section, params: ps }) => ({
    title: section.toUpperCase(),
    rows: ps.map((p) => ({ label: p.libelle, unit: p.unite || '—', get: (r: any) => getParamValue(r, p) })),
  }));
}

// ─── Page principale ─────────────────────────────────────────────────────────
type ChartTarget = { label: string; unit: string; get: (r: any) => any; source: 'op' | 'bloc' };

export default function RelevesDuJour() {
  const { selectedDate, setSelectedDate } = useSelectedDate();
  const [activeTab, setActiveTab] = useState<'op' | 'bloc'>('op');
  const { params: opParams } = useCatalogue('operateur');
  const { params: blocParams } = useCatalogue('bloc');
  const opSections = useMemo(() => toSections(opParams), [opParams]);
  const blocSections = useMemo(() => toSections(blocParams), [blocParams]);
  const [chartTarget, setChartTarget] = useState<ChartTarget | null>(null);
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');

  function openChart(row: FRow | BRow, source: 'op' | 'bloc') {
    setChartTarget({ ...row, source });
    setRangeFrom(`${selectedDate}T00:00`);
    setRangeTo(`${selectedDate}T23:59`);
  }

  const apiSource = chartTarget?.source === 'bloc' ? 'bloc' : 'operateur';
  const fromISO = rangeFrom ? tunisLocalToISOString(rangeFrom) : '';
  const toISO = rangeTo ? tunisLocalToISOString(rangeTo) : '';
  const { data: chartRows, isLoading: chartLoading } = useQuery({
    queryKey: ['releves-plage', apiSource, fromISO, toISO],
    queryFn: () => relevesApi.range(apiSource, fromISO, toISO),
    enabled: !!chartTarget && !!fromISO && !!toISO,
  });
  const chartData = chartTarget
    ? (chartRows || [])
        .map((r: any) => ({
          date: format(new Date(r.heure_releve), 'dd/MM HH:mm', { locale: fr }),
          value: Number(chartTarget.get(r)),
        }))
        .filter((p: any) => p.value != null && !Number.isNaN(p.value))
    : [];

  const { data: journees } = useQuery({
    queryKey: ['journees'],
    queryFn: () => journeesApi.list(),
  });
  const journee = journees?.find((j: any) => (j.jour as string).slice(0, 10) === selectedDate);

  const { data: jourData, isLoading } = useQuery({
    queryKey: ['releves-jour', selectedDate],
    queryFn: () => relevesApi.listJour(selectedDate),
    enabled: !!journee,
  });

  const opByHour: Record<number, any> = {};
  jourData?.operateur?.forEach((r: any) => {
    opByHour[getTunisHour(r.heure_releve)] = r;
  });

  const bloc: any[] = jourData?.bloc || [];
  const blocByHour: Record<number, any> = {};
  bloc.forEach((r: any) => { blocByHour[getTunisHour(r.heure_releve)] = r; });

  return (
    <div>
      <PageHeader
        title="Visualisation des Relevés"
        subtitle="Consultation détaillée — accessible à tous les profils"
        actions={
          <DateInput value={selectedDate} onChange={setSelectedDate} />
        }
      />

      {/* Onglets */}
      <div className="flex border-b border-slate-700 px-6">
        {([['op', 'Feuille Opérateur'], ['bloc', 'Relevés Chef de Bloc']] as const).map(([k, lbl]) => (
          <button key={k} onClick={() => setActiveTab(k)}
            className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors ${activeTab === k ? 'border-amber-500 text-amber-400' : 'border-transparent text-slate-400 hover:text-white'}`}>
            {lbl}
          </button>
        ))}
      </div>

      <div className="p-3 sm:p-6 space-y-4">
        {!journee && !isLoading && (
          <div className="bg-slate-900 border border-slate-700 rounded-lg p-8 text-center text-slate-500">
            Aucune journée pour le {format(new Date(selectedDate + 'T12:00:00'), 'd MMMM yyyy', { locale: fr })}
          </div>
        )}
        {isLoading && <div className="text-center text-slate-500 py-8">Chargement...</div>}

        {/* ══ FEUILLE OPÉRATEUR ══ */}
        {journee && !isLoading && activeTab === 'op' && (
          <>
          <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-hidden">
            {/* En-tête */}
            <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider font-medium">POMIA — Site industriel</p>
                <p className="text-base font-bold text-white mt-0.5">FEUILLE OPÉRATEUR</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Journée du</p>
                <p className="text-sm font-medium text-amber-400">
                  {format(new Date(selectedDate + 'T12:00:00'), 'dd MMMM yyyy', { locale: fr })}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {jourData?.operateur?.filter((r: any) => r.saisi_par).length ?? 0} / {SLOT_HOURS.length} relevés saisis
                </p>
              </div>
            </div>

            {/* Tableau transposé */}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs" style={{ minWidth: '900px' }}>
                <thead>
                  <tr className="bg-slate-800 border-b border-slate-600">
                    <th className="sticky left-0 bg-slate-800 z-10 text-left px-3 py-2 text-slate-300 font-semibold border-r border-slate-600 w-52">
                      Désignation
                    </th>
                    <th className="text-center px-2 py-2 text-slate-400 font-medium border-r border-slate-700 w-12">
                      Unité
                    </th>
                    {SLOT_HOURS.map(h => (
                      <th key={h} className="text-center px-1 py-2 font-semibold border-r border-slate-700 w-14 whitespace-nowrap">
                        <span className={opByHour[h]?.saisi_par ? 'text-green-400' : opByHour[h] ? 'text-amber-400/60' : 'text-slate-600'}>
                          {h.toString().padStart(2, '0')}h00
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {opSections.map(section => (
                    <>
                      {/* Ligne de titre de section */}
                      <tr key={section.title} className="bg-slate-700/40">
                        <td colSpan={2 + SLOT_HOURS.length}
                          className="sticky left-0 px-3 py-1.5 text-center font-bold text-amber-300 text-[11px] uppercase tracking-widest border-y border-slate-600">
                          {section.title}
                        </td>
                      </tr>
                      {/* Lignes de données */}
                      {section.rows.map((row, i) => (
                        <tr key={row.label + i}
                          className="border-b border-slate-800 hover:bg-slate-800/30 transition-colors">
                          <td className="sticky left-0 bg-slate-900 z-10 px-3 py-1.5 text-slate-300 border-r border-slate-700 whitespace-nowrap">
                            {row.label}
                          </td>
                          <td className="text-center px-2 py-1.5 text-slate-500 border-r border-slate-700">
                            {row.unit}
                          </td>
                          {SLOT_HOURS.map(h => {
                            const r = opByHour[h];
                            const val = row.get(r);
                            const filled = r?.saisi_par;
                            const hasVal = val != null && val !== '';
                            return (
                              <td key={h} className={`text-center px-1 py-1.5 border-r border-slate-800 ${
                                filled ? 'text-white' : 'text-slate-600'
                              }`}>
                                {hasVal ? (
                                  <button type="button" onClick={() => openChart(row, 'op')}
                                    className="hover:text-amber-400 hover:underline underline-offset-2 transition-colors">
                                    {String(val)}
                                  </button>
                                ) : '—'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </>
                  ))}
                  {/* Ligne saiseur par créneau */}
                  <tr className="bg-slate-800/50 border-t border-slate-600">
                    <td className="sticky left-0 bg-slate-800 z-10 px-3 py-2 text-slate-400 font-medium border-r border-slate-600 text-xs italic">
                      Saisi par
                    </td>
                    <td className="border-r border-slate-700" />
                    {SLOT_HOURS.map(h => {
                      const r = opByHour[h];
                      return (
                        <td key={h} className="text-center px-1 py-2 text-[10px] text-slate-400 border-r border-slate-700">
                          {r?.saiseur?.matricule ?? ''}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* ── Consignes Particulières ── */}
          {SLOT_HOURS.some(h => opByHour[h]?.consignes_particulieres) && (
            <div className="mt-4 border border-slate-700 rounded-lg overflow-hidden">
              <div className="bg-slate-700/40 px-3 py-1.5 border-b border-slate-600">
                <span className="text-[11px] font-bold text-amber-300 uppercase tracking-widest">Consignes Particulières</span>
              </div>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-800 border-b border-slate-600">
                    <th className="text-center px-3 py-2 text-slate-400 font-medium border-r border-slate-700 w-16">Heure</th>
                    <th className="text-left px-3 py-2 text-slate-400 font-medium">Consigne</th>
                    <th className="text-center px-3 py-2 text-slate-400 font-medium border-l border-slate-700 w-28">Saisi par</th>
                  </tr>
                </thead>
                <tbody>
                  {SLOT_HOURS.filter(h => opByHour[h]?.consignes_particulieres).map(h => {
                    const r = opByHour[h];
                    return (
                      <tr key={h} className="border-b border-slate-800 hover:bg-slate-800/30">
                        <td className="text-center px-3 py-2 font-mono text-amber-400 font-bold border-r border-slate-700">
                          {h.toString().padStart(2, '0')}h00
                        </td>
                        <td className="px-3 py-2 text-slate-200 whitespace-pre-wrap leading-relaxed">
                          {r.consignes_particulieres}
                        </td>
                        <td className="text-center px-3 py-2 text-slate-400 border-l border-slate-700">
                          {r.saiseur ? `${r.saiseur.prenom} ${r.saiseur.nom}` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          </>
        )}

        {/* ══ FEUILLE CHEF DE BLOC ══ */}
        {journee && !isLoading && activeTab === 'bloc' && (
          <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider font-medium">POMIA — Site industriel</p>
                <p className="text-base font-bold text-white mt-0.5">FEUILLE CHEF DE BLOC</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Journée du</p>
                <p className="text-sm font-medium text-amber-400">
                  {format(new Date(selectedDate + 'T12:00:00'), 'dd MMMM yyyy', { locale: fr })}
                </p>
                <p className="text-xs text-slate-500 mt-1">{bloc.length} / {SLOT_HOURS.length} créneaux saisis</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs" style={{ minWidth: '900px' }}>
                <thead>
                  <tr className="bg-slate-800 border-b border-slate-600">
                    <th className="sticky left-0 bg-slate-800 z-10 text-left px-3 py-2 text-slate-300 font-semibold border-r border-slate-600 w-52">
                      Désignation du paramètre
                    </th>
                    <th className="text-center px-2 py-2 text-slate-400 font-medium border-r border-slate-700 w-12">
                      Unité
                    </th>
                    {SLOT_HOURS.map(h => (
                      <th key={h} className="text-center px-1 py-2 font-semibold border-r border-slate-700 w-14 whitespace-nowrap">
                        <span className={blocByHour[h] ? 'text-green-400' : 'text-slate-600'}>
                          {h.toString().padStart(2, '0')}h00
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {blocSections.map(section => (
                    <>
                      <tr key={section.title} className="bg-slate-700/40">
                        <td colSpan={2 + SLOT_HOURS.length}
                          className="sticky left-0 px-3 py-1.5 text-center font-bold text-amber-300 text-[11px] uppercase tracking-widest border-y border-slate-600">
                          {section.title}
                        </td>
                      </tr>
                      {section.rows.map((row, i) => (
                        <tr key={row.label + i} className="border-b border-slate-800 hover:bg-slate-800/30 transition-colors">
                          <td className="sticky left-0 bg-slate-900 z-10 px-3 py-1.5 text-slate-300 border-r border-slate-700 whitespace-nowrap">
                            {row.label}
                          </td>
                          <td className="text-center px-2 py-1.5 text-slate-500 border-r border-slate-700">
                            {row.unit}
                          </td>
                          {SLOT_HOURS.map(h => {
                            const r = blocByHour[h];
                            const val = row.get(r);
                            const hasVal = val != null && val !== '';
                            return (
                              <td key={h} className={`text-center px-1 py-1.5 border-r border-slate-800 ${r ? 'text-white' : 'text-slate-600'}`}>
                                {hasVal ? (
                                  <button type="button" onClick={() => openChart(row, 'bloc')}
                                    className="hover:text-amber-400 hover:underline underline-offset-2 transition-colors">
                                    {String(val)}
                                  </button>
                                ) : '—'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </>
                  ))}
                  <tr className="bg-slate-800/50 border-t border-slate-600">
                    <td className="sticky left-0 bg-slate-800 z-10 px-3 py-2 text-slate-400 font-medium border-r border-slate-600 text-xs italic">
                      Saisi par
                    </td>
                    <td className="border-r border-slate-700" />
                    {SLOT_HOURS.map(h => {
                      const r = blocByHour[h];
                      return (
                        <td key={h} className="text-center px-1 py-2 text-[10px] text-slate-400 border-r border-slate-700">
                          {r?.saiseur?.matricule ?? ''}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <Modal open={!!chartTarget} onClose={() => setChartTarget(null)} title={chartTarget?.label ?? ''} size="xl">
        {chartTarget && (
          <>
            <div className="flex flex-wrap items-end gap-4 mb-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Début</label>
                <div className="flex gap-2">
                  <DateInput value={rangeFrom.slice(0, 10)} onChange={(d) => setRangeFrom(`${d}T${rangeFrom.slice(11) || '00:00'}`)} />
                  <TimeInput value={rangeFrom.slice(11)} onChange={(t) => setRangeFrom(`${rangeFrom.slice(0, 10)}T${t}`)} />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Fin</label>
                <div className="flex gap-2">
                  <DateInput value={rangeTo.slice(0, 10)} onChange={(d) => setRangeTo(`${d}T${rangeTo.slice(11) || '23:59'}`)} />
                  <TimeInput value={rangeTo.slice(11)} onChange={(t) => setRangeTo(`${rangeTo.slice(0, 10)}T${t}`)} />
                </div>
              </div>
            </div>

            {chartLoading ? (
              <div className="h-72 flex items-center justify-center text-slate-500 text-sm">Chargement...</div>
            ) : chartData.length === 0 ? (
              <div className="h-72 flex items-center justify-center text-slate-500 text-sm">Aucune donnée sur cette période</div>
            ) : (
              <ResponsiveContainer width="100%" height={360}>
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <YAxis domain={['dataMin', 'dataMax']} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}
                    labelStyle={{ color: '#f1f5f9' }}
                    itemStyle={{ color: '#f59e0b' }}
                    formatter={(v: number) => [`${v}${chartTarget.unit && chartTarget.unit !== '—' ? ' ' + chartTarget.unit : ''}`, chartTarget.label]}
                  />
                  <Line type="monotone" dataKey="value" stroke="#f59e0b" strokeWidth={2} dot={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}

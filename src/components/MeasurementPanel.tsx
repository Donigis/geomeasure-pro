import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FileImage,
  FileText,
  Loader2,
  MapPin,
  Mountain,
  Pencil,
  Plus,
  Share2,
  Target,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppMode, FeatureAnalytics, GeoProject, GeometryFeature, Vertex } from '../types/gis';
import {
  analyzeFeature,
  computeProjectNetArea,
  decimalToDms,
  formatArea,
  formatDistance,
  formatNumber,
  isValidLatLng,
  latLngToUtm,
  parseMeasure,
  parseNumber,
  utmToLatLng,
  utmZoneOf,
} from '../utils/geodesy';
import { TECHNICAL_DISCLAIMER } from '../utils/fileFormats';
import { googleMapsLink } from '../services/search';

export type ExportKind = 'pdf' | 'png' | 'share' | 'kml' | 'kmz' | 'geojson' | 'csv' | 'dxf' | 'memorial';

interface MeasurementPanelProps {
  project: GeoProject;
  mode: AppMode;
  activeFeatureId: string;
  drawing: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSelectFeature: (id: string) => void;
  onAddFeature: (kind: 'polygon' | 'polyline', operation: 'add' | 'subtract') => void;
  onUpdateFeature: (id: string, changes: Partial<GeometryFeature>) => void;
  onDeleteFeature: (id: string) => void;
  onContinueDrawing: () => void;
  onClearVertices: () => void;
  onImportFile: (file: File) => void;
  onAddManualVertex: (lat: number, lng: number) => void;
  onAddByAzimuth: (azimuthDeg: number, distanceM: number) => void;
  onDeleteVertex: (featureId: string, vertexId: string) => void;
  onUpdateVertex: (vertexId: string, changes: Partial<Vertex>) => void;
  onFetchElevations: () => void;
  isLoadingElevation: boolean;
  onUpdateProject: (changes: Partial<GeoProject>) => void;
  onStakeoutVertex: (label: string, vertex: Vertex) => void;
  onExport: (kind: ExportKind) => void;
  exporting: ExportKind | null;
  onError: (message: string) => void;
}

const card = 'rounded-xl bg-white/5 border border-white/10 p-3';
const input =
  'min-w-0 w-full rounded-lg bg-slate-900 border border-white/20 px-2.5 py-2 text-base md:text-sm placeholder-slate-500';
const button =
  'flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-sm font-medium hover:bg-white/20 disabled:opacity-40';

/** Comparação com algo do dia a dia, para dar noção do tamanho */
function everydayComparison(m2: number): string {
  if (m2 < 2000) {
    const n = Math.max(1, Math.round(m2 / 12.5));
    return `Cabem cerca de ${n} ${n === 1 ? 'vaga' : 'vagas'} de carro`;
  }
  return `Cerca de ${formatNumber(m2 / 7140, 1)} campos de futebol`;
}

export const MeasurementPanel: React.FC<MeasurementPanelProps> = (props) => {
  const { project, mode, activeFeatureId, drawing, expanded, onExport, exporting } = props;
  const active = project.features.find((f) => f.id === activeFeatureId);
  const stats = active ? analyzeFeature(active) : null;
  const net = computeProjectNetArea(project.features);
  const hasMeasure = project.features.some((f) => f.vertices.length >= 2);
  const onlyLines = net.grossAreaM2 === 0 && net.totalLinearM > 0;

  const exportButton = (kind: ExportKind, label: string, Icon: typeof FileText, main = false) => (
    <button
      onClick={() => onExport(kind)}
      disabled={!hasMeasure || exporting !== null}
      className={
        main
          ? 'w-full flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold py-2.5 text-sm hover:bg-emerald-400 disabled:opacity-40'
          : button
      }
    >
      {exporting === kind ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4" />}
      {label}
    </button>
  );

  return (
    <aside
      aria-label="Resultado da medição"
      className={`fixed bottom-0 inset-x-0 md:inset-x-auto md:right-3 md:top-20 z-30 md:w-[400px] flex flex-col rounded-t-2xl md:rounded-2xl bg-slate-950/95 border border-white/15 text-white shadow-2xl ${
        expanded ? 'max-h-[58dvh] md:max-h-none md:bottom-3' : 'md:bottom-auto'
      }`}
    >
      <button
        onClick={props.onToggleExpanded}
        aria-expanded={expanded}
        className="flex items-center justify-between px-4 h-[68px] text-left shrink-0"
      >
        <span className="min-w-0">
          <span className="block text-xs text-slate-300 truncate">
            {onlyLines ? 'Distância medida' : net.deductedAreaM2 > 0 ? 'Área líquida' : 'Área total'}
          </span>
          <span className="block text-xl font-bold text-emerald-400">
            {onlyLines ? formatDistance(net.totalLinearM) : formatArea(net.netAreaM2)}
            {!onlyLines && net.netAreaM2 >= 1000 && (
              <span className="text-xs text-slate-300 font-normal">
                {' '}
                {formatNumber(net.netAreaM2 / 10_000, 4)} ha
              </span>
            )}
          </span>
        </span>
        {expanded ? <ChevronDown className="w-5 h-5" /> : <ChevronUp className="w-5 h-5" />}
      </button>

      {expanded && (
        <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-4 text-sm border-t border-white/10 pt-4">
          {stats?.selfIntersecting && (
            <p role="alert" className="flex gap-2 rounded-xl bg-rose-500/15 border border-rose-400/50 p-3 text-rose-100">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              As linhas estão se cruzando, então a área está errada. Marque os cantos na ordem, dando
              a volta no terreno, ou arraste-os para o lugar certo.
            </p>
          )}

          {active && stats && active.vertices.length === 0 && (
            <p className={`${card} text-slate-200`}>
              {drawing
                ? 'Toque nos cantos no mapa. As medidas aparecem aqui.'
                : 'Nada medido ainda. Ache o terreno no mapa e aperte "Começar a medir".'}
            </p>
          )}

          {active && stats && active.vertices.length > 0 && (
            <Results project={project} feature={active} stats={stats} mode={mode} />
          )}

          {active && active.vertices.length > 0 && !drawing && (
            <div className="grid grid-cols-2 gap-2">
              <button onClick={props.onContinueDrawing} className={button}>
                <Pencil className="w-4 h-4" /> Marcar mais
              </button>
              <button onClick={props.onClearVertices} className={button}>
                <Trash2 className="w-4 h-4" /> Refazer medida
              </button>
            </div>
          )}

          {mode === 'simple' && hasMeasure && (
            <>
              <DeedComparison project={project} netArea={net.netAreaM2} onUpdate={props.onUpdateProject} />
              <div className="space-y-2">
                {exportButton('share', 'Compartilhar medida', Share2, true)}
                <div className="grid grid-cols-2 gap-2">
                  {exportButton('pdf', 'Baixar PDF', FileText)}
                  {exportButton('png', 'Baixar imagem', FileImage)}
                </div>
                <MapsLink vertices={active?.vertices ?? []} />
              </div>
            </>
          )}

          {mode === 'surveyor' && active && stats && (
            <SurveyorTools {...props} active={active} stats={stats} />
          )}

          <Layers {...props} />

          <label className="block text-xs text-slate-300">
            Anotações
            <textarea
              value={project.notes}
              onChange={(e) => props.onUpdateProject({ notes: e.target.value })}
              rows={2}
              placeholder="Ex.: cerca nos fundos, número da matrícula"
              className={`${input} mt-1`}
            />
          </label>

          {mode === 'surveyor' && (
            <div className="space-y-2">
              <h3 className="font-semibold">Baixar arquivos</h3>
              <div className="grid grid-cols-2 gap-2">
                {exportButton('pdf', 'Relatório PDF', FileText, true)}
                {exportButton('png', 'Croqui', FileImage)}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {(
                  [
                    ['dxf', 'DXF', 'AutoCAD, Revit, SketchUp'],
                    ['kml', 'KML', 'Google Earth'],
                    ['kmz', 'KMZ', 'Google Earth, compactado'],
                    ['geojson', 'GeoJSON', 'QGIS e sistemas GIS'],
                    ['csv', 'CSV', 'Excel'],
                  ] as const
                ).map(([kind, label, title]) => (
                  <button
                    key={kind}
                    title={title}
                    onClick={() => onExport(kind)}
                    disabled={!hasMeasure || exporting !== null}
                    className="py-2 rounded-lg bg-white/10 text-xs font-semibold hover:bg-white/20 disabled:opacity-40"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {exportButton('share', 'Compartilhar', Share2)}
                <MapsLink vertices={active?.vertices ?? []} />
              </div>
            </div>
          )}

          <label className={`${button} cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-emerald-400`}>
            <Upload className="w-4 h-4" /> Abrir arquivo KML, KMZ, GeoJSON ou CSV
            <input
              type="file"
              accept=".kml,.kmz,.geojson,.json,.csv,.txt"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) props.onImportFile(file);
                e.target.value = '';
              }}
            />
          </label>

          <p className="text-[11px] leading-relaxed text-slate-400">{TECHNICAL_DISCLAIMER}</p>
        </div>
      )}
    </aside>
  );
};

const MapsLink: React.FC<{ vertices: Vertex[] }> = ({ vertices }) =>
  vertices.length > 0 ? (
    <a
      href={googleMapsLink(vertices[0].lat, vertices[0].lng)}
      target="_blank"
      rel="noreferrer"
      className={button}
    >
      <MapPin className="w-4 h-4" /> Ver no Google Maps
    </a>
  ) : null;

const Results: React.FC<{
  project: GeoProject;
  feature: GeometryFeature;
  stats: FeatureAnalytics;
  mode: AppMode;
}> = ({ project, feature, stats, mode }) => {
  const [unit, setUnit] = useState<'Paulista' | 'Mineiro' | 'Baiano' | 'Norte'>('Paulista');
  const [allSides, setAllSides] = useState(false);
  const isArea = feature.kind === 'polygon';
  const sides = allSides ? stats.segments : stats.segments.slice(0, 8);
  const alqueires = {
    Paulista: stats.alqueirePaulista,
    Mineiro: stats.alqueireMineiro,
    Baiano: stats.alqueireBaiano,
    Norte: stats.alqueireNorte,
  }[unit];

  return (
    <div className="space-y-2">
      {project.features.length > 1 && <h3 className="font-semibold">{feature.name}</h3>}
      <div className={`grid gap-2 ${isArea ? 'grid-cols-2' : ''}`}>
        {isArea && (
          <div className={card}>
            <div className="text-xs text-slate-300">Área</div>
            <div className="text-base font-bold">{formatArea(stats.area2DM2)}</div>
            {stats.areaMarginM2 > 0 && (
              <div className="text-xs text-slate-300">
                margem de ± {formatNumber(stats.areaMarginM2, stats.areaMarginM2 < 10 ? 1 : 0)} m²
              </div>
            )}
          </div>
        )}
        <div className={card}>
          <div className="text-xs text-slate-300">{isArea ? 'Perímetro (a volta toda)' : 'Distância'}</div>
          <div className="text-base font-bold">{formatDistance(stats.perimeterM)}</div>
          <div className="text-xs text-slate-300">
            {feature.vertices.length} {isArea ? 'cantos' : 'pontos'}
          </div>
        </div>
      </div>

      {isArea && mode === 'simple' && stats.area2DM2 > 0 && (
        <p className="text-slate-200">{everydayComparison(stats.area2DM2)}.</p>
      )}

      {isArea && (mode === 'surveyor' || stats.area2DM2 >= 5000) && (
        <div className={`${card} flex items-center justify-between gap-2`}>
          <div>
            <div className="text-base font-bold">{formatNumber(alqueires, 4)} alq.</div>
            <div className="text-xs text-slate-300">{formatNumber(stats.hectares, 4)} hectares</div>
          </div>
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value as typeof unit)}
            aria-label="Tipo de alqueire"
            className="bg-slate-900 border border-white/20 rounded-lg px-2 py-1.5 text-xs"
          >
            <option value="Paulista">Paulista (2,42 ha)</option>
            <option value="Mineiro">Mineiro/Goiano (4,84 ha)</option>
            <option value="Baiano">Baiano (9,68 ha)</option>
            <option value="Norte">Do Norte (2,72 ha)</option>
          </select>
        </div>
      )}

      {mode === 'simple' && stats.segments.length > 0 && (
        <div className={card}>
          <div className="text-xs text-slate-300 mb-1">Tamanho de cada lado</div>
          <ul>
            {sides.map((s, i) => (
              <li key={i} className="flex justify-between py-1 border-t border-white/10 first:border-0">
                <span className="text-slate-200">
                  Do {isArea ? 'canto' : 'ponto'} {s.fromLabel.slice(1)} ao {s.toLabel.slice(1)}
                </span>
                <span className="font-semibold">{formatDistance(s.horizontalDistanceM)}</span>
              </li>
            ))}
          </ul>
          {stats.segments.length > 8 && (
            <button onClick={() => setAllSides((v) => !v)} className="text-sky-300 text-xs pt-1 hover:underline">
              {allSides ? 'Mostrar menos' : `Mostrar todos os ${stats.segments.length} lados`}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const DeedComparison: React.FC<{
  project: GeoProject;
  netArea: number;
  onUpdate: (changes: Partial<GeoProject>) => void;
}> = ({ project, netArea, onUpdate }) => {
  if (netArea <= 0) return null;
  const ref = project.referenceAreaM2;
  const pct = ref ? ((netArea - ref) / ref) * 100 : 0;
  return (
    <div className={card}>
      <label className="block text-xs text-slate-300">
        Quanto diz a escritura ou o IPTU? (m²)
        <input
          key={project.id}
          defaultValue={ref ? formatNumber(ref, ref % 1 ? 2 : 0) : ''}
          inputMode="decimal"
          placeholder="Ex.: 250"
          onChange={(e) => {
            const v = parseMeasure(e.target.value);
            onUpdate({ referenceAreaM2: v > 0 ? v : undefined });
          }}
          className={`${input} mt-1`}
        />
      </label>
      {ref && (
        <p className={`mt-2 ${Math.abs(pct) <= 5 ? 'text-emerald-300' : 'text-amber-200'}`}>
          {Math.abs(pct) < 0.05
            ? 'Sua medida bate com o documento.'
            : `Sua medida deu ${formatArea(Math.abs(netArea - ref))} a ${pct > 0 ? 'mais' : 'menos'} (${formatNumber(Math.abs(pct), 1)}%). ${
                Math.abs(pct) <= 5
                  ? 'É uma diferença normal para medida por satélite.'
                  : 'Confira se os cantos estão no lugar certo. Se estiverem, vale chamar um topógrafo.'
              }`}
        </p>
      )}
    </div>
  );
};

const Layers: React.FC<MeasurementPanelProps> = ({
  project,
  mode,
  activeFeatureId,
  onSelectFeature,
  onAddFeature,
  onUpdateFeature,
  onDeleteFeature,
}) => (
  <div className="space-y-2">
    <h3 className="font-semibold">{mode === 'simple' ? 'Medidas neste terreno' : 'Camadas'}</h3>
    {project.features.map((f) => (
      <div
        key={f.id}
        onClick={() => f.id !== activeFeatureId && onSelectFeature(f.id)}
        className={`flex items-center gap-2 pl-3 pr-1 rounded-lg border ${
          f.id === activeFeatureId
            ? 'bg-white/10 border-emerald-400/60'
            : 'bg-white/5 border-white/10 hover:bg-white/10 cursor-pointer'
        }`}
      >
        <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: f.color }} />
        <input
          key={f.name}
          defaultValue={f.name}
          aria-label="Nome da medida"
          onFocus={() => f.id !== activeFeatureId && onSelectFeature(f.id)}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== f.name) onUpdateFeature(f.id, { name: v });
            else e.target.value = f.name;
          }}
          className="flex-1 min-w-0 bg-transparent py-2.5 text-sm truncate"
        />
        {f.operation === 'subtract' && <span className="text-xs text-rose-300">desconta</span>}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onUpdateFeature(f.id, { visible: !f.visible });
          }}
          aria-label={f.visible ? `Ocultar ${f.name}` : `Mostrar ${f.name}`}
          title={f.visible ? 'Ocultar (sai da soma)' : 'Mostrar'}
          className="p-2 text-slate-300 hover:text-white"
        >
          {f.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
        </button>
        {project.features.length > 1 && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDeleteFeature(f.id);
            }}
            aria-label={`Excluir ${f.name}`}
            className="p-2 text-slate-300 hover:text-rose-400"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    ))}
    <div className="grid grid-cols-3 gap-1.5 text-xs font-medium">
      <button
        onClick={() => onAddFeature('polygon', 'add')}
        className="py-2 rounded-lg bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
      >
        + Outra área
      </button>
      <button
        onClick={() => onAddFeature('polygon', 'subtract')}
        title="Área a descontar, como uma construção ou faixa de preservação"
        className="py-2 rounded-lg bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
      >
        − Descontar
      </button>
      <button
        onClick={() => onAddFeature('polyline', 'add')}
        className="py-2 rounded-lg bg-sky-500/20 text-sky-200 hover:bg-sky-500/30"
      >
        + Distância
      </button>
    </div>
  </div>
);

const SurveyorTools: React.FC<
  MeasurementPanelProps & { active: GeometryFeature; stats: FeatureAnalytics }
> = ({ active, stats, ...props }) => {
  const zone = active.vertices[0] ? utmZoneOf(active.vertices[0].lng) : undefined;
  return (
    <>
      <div className="rounded-xl bg-sky-500/10 border border-sky-400/30 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sky-200 flex items-center gap-1.5">
            <Mountain className="w-4 h-4" /> Relevo
          </h3>
          <button
            onClick={props.onFetchElevations}
            disabled={props.isLoadingElevation || active.vertices.length === 0}
            className="px-3 py-1.5 rounded-lg bg-sky-400 text-slate-950 text-xs font-bold hover:bg-sky-300 disabled:opacity-40"
          >
            {props.isLoadingElevation ? 'Consultando...' : 'Obter altitudes'}
          </button>
        </div>
        {stats.minElevationM !== undefined && (
          <dl className="grid grid-cols-3 gap-2 text-xs">
            <div>
              <dt className="text-slate-300">Cota mín / máx</dt>
              <dd className="font-semibold">
                {formatNumber(stats.minElevationM, 1)} / {formatNumber(stats.maxElevationM!, 1)} m
              </dd>
            </div>
            <div>
              <dt className="text-slate-300">Declividade máx.</dt>
              <dd className="font-semibold">
                {stats.maxSlopePercent !== undefined ? `${formatNumber(stats.maxSlopePercent, 1)}%` : '-'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-300">Área inclinada</dt>
              <dd className="font-semibold">{stats.area3DM2 ? formatArea(stats.area3DM2) : '-'}</dd>
            </div>
          </dl>
        )}
        <p className="text-[11px] text-slate-300">
          Altitudes de modelo global com malha de até 90 m: servem para glebas, não para lotes urbanos.
        </p>
      </div>

      <VertexForm {...props} last={active.vertices[active.vertices.length - 1]} />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Vértices e lados</h3>
          {active.kind === 'polygon' && active.vertices.length >= 3 && (
            <button
              onClick={() => props.onExport('memorial')}
              className="flex items-center gap-1 text-xs text-sky-300 hover:underline"
            >
              <Copy className="w-3.5 h-3.5" /> Copiar memorial
            </button>
          )}
        </div>
        <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
          {active.vertices.map((v, idx) => {
            const utm = latLngToUtm(v.lat, v.lng, zone);
            const seg = stats.segments[idx];
            return (
              <div key={v.id} className="rounded-lg bg-white/5 border border-white/10 p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-400">
                    V{idx + 1}
                    {v.elevation !== undefined && ` · ${formatNumber(v.elevation, 1)} m de altitude`}
                    {v.source === 'gps' && v.accuracy !== undefined && ` · GPS ±${formatNumber(v.accuracy, 1)} m`}
                  </span>
                  <span className="flex items-center">
                    <button
                      onClick={() => props.onStakeoutVertex(`V${idx + 1}`, v)}
                      title="Usar o GPS para chegar a este vértice"
                      className="text-sky-300 hover:text-sky-200 flex items-center gap-1 px-1.5 py-1"
                    >
                      <Target className="w-3.5 h-3.5" /> Ir até
                    </button>
                    <button
                      onClick={() => props.onDeleteVertex(active.id, v.id)}
                      aria-label={`Remover V${idx + 1}`}
                      className="text-slate-300 hover:text-rose-400 px-1.5 py-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </span>
                </div>
                <div className="text-sky-100 tabular-nums">
                  {utm.zone}
                  {utm.hemisphere} · E {formatNumber(utm.easting, 2)} · N {formatNumber(utm.northing, 2)}
                </div>
                <div className="text-slate-300 tabular-nums">
                  {v.lat.toFixed(7)}, {v.lng.toFixed(7)}
                </div>
                <div className="text-slate-300 tabular-nums">
                  {decimalToDms(v.lat, 'lat')} · {decimalToDms(v.lng, 'lng')}
                </div>
                {seg && (
                  <div className="pt-1.5 mt-1 border-t border-white/10 space-y-1.5">
                    <div className="text-amber-200 tabular-nums">
                      Até {seg.toLabel}: {formatDistance(seg.horizontalDistanceM)} · Az {seg.azimuthDms}
                      {seg.slopePercent !== undefined &&
                        ` · Δh ${formatNumber(seg.elevationDiffM!, 1)} m (${formatNumber(seg.slopePercent, 1)}%)`}
                    </div>
                    {active.kind === 'polygon' && (
                      <input
                        defaultValue={v.neighbor ?? ''}
                        onBlur={(e) => {
                          const value = e.target.value.trim() || undefined;
                          if (value !== v.neighbor) props.onUpdateVertex(v.id, { neighbor: value });
                        }}
                        aria-label={`Confrontante do lado ${seg.fromLabel} a ${seg.toLabel}`}
                        placeholder="Confrontante (vizinho deste lado)"
                        className="w-full rounded bg-slate-900 border border-white/15 px-2 py-1 placeholder-slate-500"
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
};

const VertexForm: React.FC<MeasurementPanelProps & { last: Vertex | undefined }> = ({
  last,
  onAddManualVertex,
  onAddByAzimuth,
  onError,
}) => {
  const [type, setType] = useState<'dd' | 'utm' | 'azimuth'>('dd');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [zone, setZone] = useState(() => String(last ? utmZoneOf(last.lng) : 23));
  const [hem, setHem] = useState<'S' | 'N'>(last && last.lat >= 0 ? 'N' : 'S');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (type === 'azimuth') {
      const dms = a.match(/^\s*(\d{1,3})\s*[°ºd\s]\s*(\d{1,2})\s*['’′\s]?\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*["”″]?)?\s*$/);
      const az = dms
        ? Number(dms[1]) + Number(dms[2]) / 60 + (dms[3] ? parseNumber(dms[3]) / 3600 : 0)
        : parseNumber(a.replace(/[°º]/g, ''));
      const dist = parseMeasure(b);
      if (!(az >= 0 && az <= 360) || !(dist > 0 && dist < 100_000)) {
        onError('Confira o azimute (0 a 360) e a distância em metros.');
        return;
      }
      onAddByAzimuth(az, dist);
    } else {
      const read = type === 'utm' ? parseMeasure : parseNumber;
      let lat = read(a);
      let lng = read(b);
      if (type === 'utm') {
        const z = Number(zone);
        const validUtm = z >= 1 && z <= 60 && lat > 100_000 && lat < 900_000 && lng >= 0 && lng <= 10_000_000;
        if (!validUtm) {
          onError('Confira as coordenadas UTM: Este tem 6 dígitos e Norte até 7, em metros.');
          return;
        }
        ({ lat, lng } = utmToLatLng(lat, lng, z, hem));
      }
      if (!isValidLatLng(lat, lng)) {
        onError('Confira a latitude e a longitude.');
        return;
      }
      onAddManualVertex(lat, lng);
    }
    setA('');
    setB('');
  };

  const labels = {
    dd: ['Latitude', 'Longitude', '-23,667210', '-46,461420'],
    utm: ['Este (E)', 'Norte (N)', '351.200,45', '7.381.900,10'],
    azimuth: ['Azimute', 'Distância (m)', `45° 30' 00"`, '25,00'],
  }[type];

  return (
    <form onSubmit={submit} className={`${card} space-y-2`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Digitar vértice</h3>
        <select
          value={type}
          onChange={(e) => {
            setType(e.target.value as typeof type);
            setA('');
            setB('');
          }}
          aria-label="Tipo de coordenada"
          className="bg-slate-900 border border-white/20 rounded-lg px-2 py-1.5 text-xs"
        >
          <option value="dd">Latitude e longitude</option>
          <option value="utm">UTM SIRGAS 2000</option>
          <option value="azimuth">Azimute e distância</option>
        </select>
      </div>
      {type === 'azimuth' && !last ? (
        <p className="text-xs text-slate-300">
          Marque antes o primeiro vértice: o azimute parte do último ponto marcado.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-slate-300">
              {labels[0]}
              <input value={a} onChange={(e) => setA(e.target.value)} placeholder={labels[2]} required className={`${input} mt-1`} />
            </label>
            <label className="text-xs text-slate-300">
              {labels[1]}
              <input value={b} onChange={(e) => setB(e.target.value)} placeholder={labels[3]} required className={`${input} mt-1`} />
            </label>
            {type === 'utm' && (
              <>
                <label className="text-xs text-slate-300">
                  Fuso
                  <input value={zone} onChange={(e) => setZone(e.target.value)} inputMode="numeric" className={`${input} mt-1`} />
                </label>
                <label className="text-xs text-slate-300">
                  Hemisfério
                  <select value={hem} onChange={(e) => setHem(e.target.value as 'S' | 'N')} className={`${input} mt-1`}>
                    <option value="S">Sul</option>
                    <option value="N">Norte</option>
                  </select>
                </label>
              </>
            )}
          </div>
          <button type="submit" className={`${button} w-full`}>
            <Plus className="w-4 h-4" /> Adicionar vértice
          </button>
        </>
      )}
    </form>
  );
};

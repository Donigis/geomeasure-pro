import type {
  AppMode,
  GeometryFeature,
  GpsSample,
  MapLayerType,
  Vertex,
} from '../../types/gis';
import { computeSegment, formatDistance } from '../../utils/geodesy';
import { projectPx } from '../../services/tiles';

export type ViewCommand =
  | { type: 'center'; lat: number; lng: number; zoom?: number }
  | { type: 'fit'; points: { lat: number; lng: number }[] };

export interface MapViewProps {
  features: GeometryFeature[];
  activeFeatureId: string;
  selectedVertexId: string | null;
  mode: AppMode;
  layerType: MapLayerType;
  /** true enquanto o usuário está marcando cantos: toques no mapa criam pontos */
  drawing: boolean;
  crosshairEnabled: boolean;
  showGrid: boolean;
  northLocked: boolean;
  gps: GpsSample | null;
  command: ViewCommand | null;
  onAddVertex: (lat: number, lng: number) => void;
  onMoveVertex: (featureId: string, vertexId: string, lat: number, lng: number) => void;
  onInsertMidpoint: (featureId: string, afterIndex: number, lat: number, lng: number) => void;
  onVertexTap: (featureId: string, vertexId: string, index: number) => void;
  onCenterChange: (lat: number, lng: number, zoom: number, settled: boolean) => void;
}

export interface SegmentLabel {
  index: number;
  lat: number;
  lng: number;
  text: string;
  /** Deslocamento em px para afastar a etiqueta da linha (para fora do polígono) */
  dx: number;
  dy: number;
  /** Comprimento do lado na tela, em px, no zoom 0 */
  px0: number;
}

export function isClosed(f: GeometryFeature): boolean {
  return f.kind === 'polygon' && f.vertices.length >= 3;
}

export function buildSegmentLabels(f: GeometryFeature, offsetPx = 20): SegmentLabel[] {
  const n = f.vertices.length;
  if (n < 2) return [];
  const pts = f.vertices.map((v) => projectPx(v.lat, v.lng, 0));
  let twice = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % n];
    twice += p.x * q.y - q.x * p.y;
  });
  const side = twice >= 0 ? 1 : -1;

  return Array.from({ length: isClosed(f) ? n : n - 1 }, (_, i) => {
    const a = f.vertices[i];
    const b = f.vertices[(i + 1) % n];
    const p = pts[i];
    const q = pts[(i + 1) % n];
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1e-12;
    const nx = ((q.y - p.y) / len) * side;
    const ny = (-(q.x - p.x) / len) * side;
    return {
      index: i,
      lat: (a.lat + b.lat) / 2,
      lng: (a.lng + b.lng) / 2,
      text: formatDistance(computeSegment(a, b, '', '').horizontalDistanceM),
      // Etiquetas são mais largas que altas: afasta mais na horizontal
      dx: nx * (offsetPx + 16),
      dy: ny * offsetPx,
      px0: len,
    };
  });
}

/** Elemento de tamanho zero cujo filho fica centralizado exatamente na coordenada */
function centered(child: HTMLElement, dx = 0, dy = 0): HTMLElement {
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;width:0;height:0';
  child.style.position = 'absolute';
  child.style.left = `${dx}px`;
  child.style.top = `${dy}px`;
  child.style.transform = 'translate(-50%,-50%)';
  root.appendChild(child);
  return root;
}

export function vertexElement(opts: {
  index: number;
  color: string;
  active: boolean;
  selected: boolean;
  mode: AppMode;
  /** Destaca o 1º ponto quando tocar nele fecha a área */
  closes: boolean;
}): HTMLElement {
  const hit = document.createElement('div');
  // Área de toque maior que o desenho, para uso com o dedo
  hit.className = 'gm-hit';
  hit.style.cursor = opts.closes ? 'pointer' : opts.active ? 'grab' : 'default';
  const dot = document.createElement('div');
  dot.className = `gm-vertex${opts.selected ? ' gm-selected' : ''}${opts.closes ? ' gm-closes' : ''}`;
  dot.style.background = opts.active ? opts.color : '#cbd5e1';
  if (!opts.active) dot.classList.add('gm-small');
  else dot.textContent = opts.mode === 'surveyor' ? `V${opts.index + 1}` : `${opts.index + 1}`;
  hit.appendChild(dot);
  hit.title = opts.closes
    ? 'Toque aqui para fechar a área'
    : opts.active
    ? 'Arraste para ajustar. Toque para opções.'
    : '';
  return centered(hit);
}

export function labelElement(label: SegmentLabel, muted: boolean): HTMLElement {
  const el = document.createElement('div');
  el.className = `gm-label${muted ? ' gm-muted' : ''}`;
  el.textContent = label.text;
  return centered(el, label.dx, label.dy);
}

export function midpointElement(): HTMLElement {
  const hit = document.createElement('div');
  hit.className = 'gm-hit';
  hit.style.cursor = 'copy';
  hit.title = 'Arraste ou toque para criar um canto neste lado';
  const dot = document.createElement('div');
  dot.className = 'gm-midpoint';
  dot.textContent = '+';
  hit.appendChild(dot);
  return centered(hit);
}

export function gridLabelElement(text: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'gm-grid-label';
  el.textContent = text;
  return centered(el);
}

export function gpsElement(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'gm-gps';
  return centered(el);
}

/** Espaço ocupado pelos painéis, para enquadrar o terreno na área livre da tela */
export function viewPadding(): { top: number; right: number; bottom: number; left: number } {
  if (window.innerWidth >= 768) return { top: 110, right: 450, bottom: 60, left: 200 };
  const panel = document.querySelector('aside')?.offsetHeight ?? 68;
  const top = 140;
  // Sempre sobra uma faixa útil de mapa, mesmo em telas baixas
  const bottom = Math.min(panel + 40, Math.max(20, window.innerHeight - top - 120));
  return { top, right: 50, bottom, left: 80 };
}

export const LAST_VIEW_KEY = 'geomeasure:last-view';

/** Primeira posição do mapa: terreno aberto, última vista ou o Brasil inteiro */
export function initialView(features: GeometryFeature[]): {
  points: Vertex[];
  center: { lat: number; lng: number };
  zoom: number;
} {
  const points = features.flatMap((f) => f.vertices);
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_VIEW_KEY) || 'null');
    if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lng)) {
      return { points, center: { lat: saved.lat, lng: saved.lng }, zoom: saved.zoom || 15 };
    }
  } catch {
    /* valor salvo inválido: usa o padrão */
  }
  return { points, center: { lat: -14.8, lng: -52 }, zoom: 4 };
}

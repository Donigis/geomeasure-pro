import type { MapLayerType } from '../types/gis';

export interface TileSource {
  url: (z: number, x: number, y: number) => string;
  maxNativeZoom: number;
  attribution: string;
  /** Busca imagens com o dobro da resolução em telas de alta densidade */
  sharp?: boolean;
}

const esri = (service: string, query = '') => (z: number, x: number, y: number) =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/${z}/${y}/${x}${query}`;

const IMAGERY: TileSource = {
  // blankTile=false devolve 404 onde não há foto, permitindo ampliar a imagem do nível anterior
  url: esri('World_Imagery', '?blankTile=false'),
  maxNativeZoom: 19,
  attribution: 'Imagens: Esri, Maxar, Earthstar Geographics',
  sharp: true,
};

const ROADS: TileSource = {
  url: esri('Reference/World_Transportation'),
  maxNativeZoom: 19,
  attribution: '',
};

const PLACES: TileSource = {
  url: esri('Reference/World_Boundaries_and_Places'),
  maxNativeZoom: 19,
  attribution: '',
};

const TOPO: TileSource = {
  url: esri('World_Topo_Map'),
  maxNativeZoom: 19,
  attribution: 'Mapa: Esri, HERE, Garmin, OpenStreetMap',
};

const STREETS: TileSource = {
  url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
  maxNativeZoom: 19,
  attribution: '© colaboradores do OpenStreetMap',
};

export const LAYER_SOURCES: Record<MapLayerType, TileSource[]> = {
  hybrid: [IMAGERY, ROADS, PLACES],
  terrain: [TOPO],
  roadmap: [STREETS],
};

export const REPORT_SOURCE = IMAGERY;

export interface TilePiece {
  img: HTMLImageElement;
  sx: number;
  sy: number;
  size: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('tile'));
    img.src = url;
  });
}

/**
 * Carrega um quadro do mapa. Se não existir naquele zoom (comum em área rural),
 * recorta e amplia o pedaço correspondente do zoom anterior.
 */
export async function loadTile(
  source: TileSource,
  z: number,
  x: number,
  y: number
): Promise<TilePiece | null> {
  const world = 2 ** z;
  if (y < 0 || y >= world) return null;
  const wrappedX = ((x % world) + world) % world;
  const start = Math.max(0, z - source.maxNativeZoom);

  for (let up = start; up <= Math.min(z, start + 6); up++) {
    const f = 2 ** up;
    try {
      const img = await loadImage(
        source.url(z - up, Math.floor(wrappedX / f), Math.floor(y / f))
      );
      const size = img.naturalWidth / f;
      return { img, sx: (wrappedX % f) * size, sy: (y % f) * size, size };
    } catch {
      if (!navigator.onLine) return null;
    }
  }
  return null;
}

/** Pixel global (Web Mercator, quadros de 256 px) no zoom informado */
export function projectPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = 256 * 2 ** zoom;
  const s = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale,
  };
}

export type AppMode = 'simple' | 'surveyor';
export type MapLayerType = 'hybrid' | 'terrain' | 'roadmap';
export type GeometryKind = 'polygon' | 'polyline';
export type AreaOperation = 'add' | 'subtract';

export interface Vertex {
  id: string;
  lat: number;
  lng: number;
  elevation?: number; // metros (Elevation API ou GPS)
  accuracy?: number;  // acurácia GPS em metros (se capturado em campo)
  source?: 'map' | 'gps' | 'manual' | 'import'; // origem da coordenada
  neighbor?: string;  // confrontante do lado que começa neste vértice
}

export interface GeometryFeature {
  id: string;
  name: string;
  kind: GeometryKind;
  operation: AreaOperation; // 'subtract' desconta área construída/APP do total
  color: string;
  vertices: Vertex[];
  visible: boolean;
}

export interface GeoProject {
  id: string;
  name: string;
  folder: string; // Pasta ou nome do cliente
  notes: string;
  referenceAreaM2?: number; // área da escritura/IPTU, para comparação
  features: GeometryFeature[];
  updatedAt: number;
}

export interface UtmCoordinate {
  easting: number;
  northing: number;
  zone: number;
  hemisphere: 'N' | 'S';
  datum: 'SIRGAS 2000 / WGS84';
}

export interface SegmentMetrics {
  fromLabel: string;
  toLabel: string;
  horizontalDistanceM: number;
  slopeDistanceM?: number;
  azimuthDeg: number;
  azimuthDms: string;
  elevationDiffM?: number;
  slopePercent?: number;
}

export interface FeatureAnalytics {
  area2DM2: number;
  area3DM2?: number;
  perimeterM: number;
  hectares: number;
  alqueirePaulista: number;
  alqueireMineiro: number;
  alqueireBaiano: number;
  alqueireNorte: number;
  areaMarginM2: number;
  selfIntersecting: boolean;
  segments: SegmentMetrics[];
  minElevationM?: number;
  maxElevationM?: number;
  maxSlopePercent?: number;
}

export interface GpsSample {
  lat: number;
  lng: number;
  accuracy: number;
  altitude?: number | null;
  timestamp: number;
}

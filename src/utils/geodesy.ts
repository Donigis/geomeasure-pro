import * as turf from '@turf/turf';
import proj4 from 'proj4';
import type {
  FeatureAnalytics,
  GeometryFeature,
  GpsSample,
  SegmentMetrics,
  UtmCoordinate,
  Vertex,
} from '../types/gis';

// Fatores oficiais de conversão regional (m²)
export const UNIT_FACTORS = {
  HECTARE: 10_000,
  ALQUEIRE_PAULISTA: 24_200,
  ALQUEIRE_MINEIRO: 48_400,
  ALQUEIRE_BAIANO: 96_800,
  ALQUEIRE_NORTE: 27_225,
} as const;

// Elipsoide GRS80 (SIRGAS 2000)
const GRS80_A = 6_378_137;
const GRS80_F = 1 / 298.257222101;
const GRS80_B = GRS80_A * (1 - GRS80_F);
const RAD = Math.PI / 180;

/** Problema geodésico inverso (Vincenty): distância em metros e azimute de A para B */
export function geodesicInverse(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): { distanceM: number; azimuthDeg: number } {
  if (a.lat === b.lat && a.lng === b.lng) return { distanceM: 0, azimuthDeg: 0 };
  const L = (b.lng - a.lng) * RAD;
  const U1 = Math.atan((1 - GRS80_F) * Math.tan(a.lat * RAD));
  const U2 = Math.atan((1 - GRS80_F) * Math.tan(b.lat * RAD));
  const [sU1, cU1, sU2, cU2] = [Math.sin(U1), Math.cos(U1), Math.sin(U2), Math.cos(U2)];

  let lambda = L;
  for (let i = 0; i < 200; i++) {
    const sL = Math.sin(lambda);
    const cL = Math.cos(lambda);
    const sinSigma = Math.hypot(cU2 * sL, cU1 * sU2 - sU1 * cU2 * cL);
    if (sinSigma === 0) return { distanceM: 0, azimuthDeg: 0 };
    const cosSigma = sU1 * sU2 + cU1 * cU2 * cL;
    const sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cU1 * cU2 * sL) / sinSigma;
    const cos2Alpha = 1 - sinAlpha * sinAlpha;
    const cos2Sm = cos2Alpha === 0 ? 0 : cosSigma - (2 * sU1 * sU2) / cos2Alpha;
    const C = (GRS80_F / 16) * cos2Alpha * (4 + GRS80_F * (4 - 3 * cos2Alpha));
    const next =
      L +
      (1 - C) *
        GRS80_F *
        sinAlpha *
        (sigma + C * sinSigma * (cos2Sm + C * cosSigma * (-1 + 2 * cos2Sm * cos2Sm)));
    const converged = Math.abs(next - lambda) < 1e-12;
    lambda = next;
    if (converged) {
      const u2 = (cos2Alpha * (GRS80_A ** 2 - GRS80_B ** 2)) / GRS80_B ** 2;
      const { A, dSigma } = vincentyTerms(u2, sinSigma, cosSigma, cos2Sm);
      const az = Math.atan2(
        cU2 * Math.sin(lambda),
        cU1 * sU2 - sU1 * cU2 * Math.cos(lambda)
      );
      return {
        distanceM: GRS80_B * A * (sigma - dSigma),
        azimuthDeg: (az / RAD + 360) % 360,
      };
    }
  }
  // Pontos quase antípodas: não ocorre em terrenos, mas evita NaN
  const p1 = turf.point([a.lng, a.lat]);
  const p2 = turf.point([b.lng, b.lat]);
  return {
    distanceM: turf.distance(p1, p2, { units: 'meters' }),
    azimuthDeg: (turf.bearing(p1, p2) + 360) % 360,
  };
}

/** Problema geodésico direto (Vincenty): ponto a partir de azimute e distância */
export function geodesicDirect(
  from: { lat: number; lng: number },
  azimuthDeg: number,
  distanceM: number
): { lat: number; lng: number } {
  const a1 = azimuthDeg * RAD;
  const tanU1 = (1 - GRS80_F) * Math.tan(from.lat * RAD);
  const cU1 = 1 / Math.sqrt(1 + tanU1 * tanU1);
  const sU1 = tanU1 * cU1;
  const sigma1 = Math.atan2(tanU1, Math.cos(a1));
  const sinAlpha = cU1 * Math.sin(a1);
  const cos2Alpha = 1 - sinAlpha * sinAlpha;
  const u2 = (cos2Alpha * (GRS80_A ** 2 - GRS80_B ** 2)) / GRS80_B ** 2;

  let sigma = distanceM / GRS80_B;
  let cos2Sm = 0;
  for (let i = 0; i < 200; i++) {
    cos2Sm = Math.cos(2 * sigma1 + sigma);
    const { A, dSigma } = vincentyTerms(u2, Math.sin(sigma), Math.cos(sigma), cos2Sm);
    const next = distanceM / (GRS80_B * A) + dSigma;
    const converged = Math.abs(next - sigma) < 1e-13;
    sigma = next;
    if (converged) break;
  }
  const sS = Math.sin(sigma);
  const cS = Math.cos(sigma);
  const tmp = sU1 * sS - cU1 * cS * Math.cos(a1);
  const lat = Math.atan2(
    sU1 * cS + cU1 * sS * Math.cos(a1),
    (1 - GRS80_F) * Math.hypot(sinAlpha, tmp)
  );
  const lambda = Math.atan2(sS * Math.sin(a1), cU1 * cS - sU1 * sS * Math.cos(a1));
  const C = (GRS80_F / 16) * cos2Alpha * (4 + GRS80_F * (4 - 3 * cos2Alpha));
  const L =
    lambda -
    (1 - C) *
      GRS80_F *
      sinAlpha *
      (sigma + C * sS * (cos2Sm + C * cS * (-1 + 2 * cos2Sm * cos2Sm)));
  return { lat: lat / RAD, lng: from.lng + L / RAD };
}

function vincentyTerms(u2: number, sinSigma: number, cosSigma: number, cos2Sm: number) {
  const A = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const B = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const dSigma =
    B *
    sinSigma *
    (cos2Sm +
      (B / 4) *
        (cosSigma * (-1 + 2 * cos2Sm * cos2Sm) -
          (B / 6) * cos2Sm * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2Sm * cos2Sm)));
  return { A, dSigma };
}

/** Projeta os vértices num plano local equivalente (preserva área), centrado no terreno */
function toLocalPlane(vertices: { lat: number; lng: number }[]): { x: number; y: number }[] {
  const lat0 = vertices.reduce((s, v) => s + v.lat, 0) / vertices.length;
  const lng0 = vertices.reduce((s, v) => s + v.lng, 0) / vertices.length;
  const local = `+proj=laea +lat_0=${lat0} +lon_0=${lng0} +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`;
  return vertices.map((v) => {
    const [x, y] = proj4('EPSG:4326', local, [v.lng, v.lat]);
    return { x, y };
  });
}

/** Área horizontal (m²) no elipsoide, via plano local equivalente */
export function computeArea2D(vertices: { lat: number; lng: number }[]): number {
  if (vertices.length < 3) return 0;
  const pts = toLocalPlane(vertices);
  let twice = 0;
  for (let i = 0; i < pts.length; i++) {
    const q = pts[(i + 1) % pts.length];
    twice += pts[i].x * q.y - q.x * pts[i].y;
  }
  return Math.abs(twice) / 2;
}

/** Erro típico (1 sigma, por eixo) ao marcar um canto sobre a imagem de satélite */
export const MAP_CLICK_SIGMA_M = 1;

/**
 * Margem estimada da área (m², 1 sigma) propagando o erro de posição de cada canto.
 * Vértices digitados ou importados não têm erro conhecido e entram como exatos.
 */
export function estimateAreaMargin(vertices: Vertex[]): number {
  if (vertices.length < 3) return 0;
  const pts = toLocalPlane(vertices);
  const n = pts.length;
  let variance = 0;
  vertices.forEach((v, i) => {
    const sigma =
      v.source === 'manual' || v.source === 'import'
        ? 0
        : v.accuracy !== undefined
        ? v.accuracy
        : MAP_CLICK_SIGMA_M;
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    variance += (sigma * sigma * ((next.x - prev.x) ** 2 + (next.y - prev.y) ** 2)) / 4;
  });
  return Math.sqrt(variance);
}

/**
 * Reduz o rastro do GPS aos cantos reais (Douglas-Peucker). Só remove pontos vindos do GPS
 * que ficam a menos de toleranceM da linha; pontos marcados à mão são preservados.
 */
export function simplifyTrack(vertices: Vertex[], closed: boolean, toleranceM = 1): Vertex[] {
  const n = vertices.length;
  if (n < 4) return vertices;
  const pts = toLocalPlane(vertices);
  const keep = new Set<number>(vertices.flatMap((v, i) => (v.source === 'gps' ? [] : [i])));

  const distToLine = (p: number, a: number, b: number) => {
    const [dx, dy] = [pts[b].x - pts[a].x, pts[b].y - pts[a].y];
    const len2 = dx * dx + dy * dy;
    const t = len2
      ? Math.max(0, Math.min(1, ((pts[p].x - pts[a].x) * dx + (pts[p].y - pts[a].y) * dy) / len2))
      : 0;
    return Math.hypot(pts[p].x - pts[a].x - t * dx, pts[p].y - pts[a].y - t * dy);
  };
  // Índices além de n-1 dão a volta no polígono
  const walk = (from: number, to: number) => {
    let worst = -1;
    let max = toleranceM;
    for (let i = from + 1; i < to; i++) {
      const d = distToLine(i % n, from % n, to % n);
      if (d > max) {
        max = d;
        worst = i;
      }
    }
    if (worst < 0) return;
    keep.add(worst % n);
    walk(from, worst);
    walk(worst, to);
  };

  if (!closed) {
    keep.add(0).add(n - 1);
    walk(0, n - 1);
  } else {
    // Começa pelos dois pontos mais distantes entre si a partir do centro, que são cantos
    const far = (from: { x: number; y: number }) =>
      pts.reduce(
        (best, p, i) =>
          Math.hypot(p.x - from.x, p.y - from.y) >
          Math.hypot(pts[best].x - from.x, pts[best].y - from.y)
            ? i
            : best,
        0
      );
    const a = far({ x: 0, y: 0 });
    const b = far(pts[a]);
    const [lo, hi] = a < b ? [a, b] : [b, a];
    keep.add(lo).add(hi);
    walk(lo, hi);
    walk(hi, lo + n);
  }
  const result = vertices.filter((_, i) => keep.has(i));
  return result.length >= (closed ? 3 : 2) ? result : vertices;
}

/** Indica se os lados do polígono se cruzam (área calculada seria inválida) */
export function hasSelfIntersection(vertices: { lat: number; lng: number }[]): boolean {
  if (vertices.length < 4) return false;
  const ring = [...vertices, vertices[0]].map((v) => [v.lng, v.lat]);
  try {
    return turf.kinks(turf.polygon([ring])).features.length > 0;
  } catch {
    return false;
  }
}

export function createId(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

/** Formata Graus Decimais em Graus, Minutos e Segundos (GMS) */
export function decimalToDms(
  value: number,
  axis?: 'lat' | 'lng' | 'azimuth'
): string {
  const abs = Math.abs(value);
  // Arredonda no total para nunca exibir 60" ou 60'
  const totalHundredths = Math.round(abs * 360_000);
  const deg = Math.floor(totalHundredths / 360_000);
  const min = Math.floor((totalHundredths % 360_000) / 6_000);
  const sec = (totalHundredths % 6_000) / 100;

  let suffix = '';
  if (axis === 'lat') suffix = value >= 0 ? ' N' : ' S';
  if (axis === 'lng') suffix = value >= 0 ? ' E' : ' W';

  return `${deg}° ${String(min).padStart(2, '0')}' ${sec.toFixed(2).padStart(5, '0')}"${suffix}`;
}

/** Define projeção UTM SIRGAS 2000 (elipsoide GRS80, compatível com WGS84) */
function getSirgasUtmProj(zone: number, hemisphere: 'N' | 'S'): string {
  const southFlag = hemisphere === 'S' ? '+south ' : '';
  return `+proj=utm +zone=${zone} ${southFlag}+ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`;
}

/** Converte Lat/Lng (DD) -> UTM (SIRGAS 2000 / WGS84) */
export function utmZoneOf(lng: number): number {
  return Math.min(60, Math.max(1, Math.floor((lng + 180) / 6) + 1));
}

/** fixedZone mantém todos os vértices no mesmo fuso quando o terreno cruza a divisa */
export function latLngToUtm(lat: number, lng: number, fixedZone?: number): UtmCoordinate {
  const zone = fixedZone ?? utmZoneOf(lng);
  const hemisphere: 'N' | 'S' = lat >= 0 ? 'N' : 'S';
  const utmProj = getSirgasUtmProj(zone, hemisphere);
  const [easting, northing] = proj4('EPSG:4326', utmProj, [lng, lat]);

  return {
    easting,
    northing,
    zone,
    hemisphere,
    datum: 'SIRGAS 2000 / WGS84',
  };
}

/** Converte UTM (E, N, Zona, Hemisfério) -> Lat/Lng (DD) */
export function utmToLatLng(
  easting: number,
  northing: number,
  zone: number,
  hemisphere: 'N' | 'S'
): { lat: number; lng: number } {
  const utmProj = getSirgasUtmProj(zone, hemisphere);
  const [lng, lat] = proj4(utmProj, 'EPSG:4326', [easting, northing]);
  return { lat, lng };
}

/** Calcula azimute verdadeiro [0°, 360°) e distância geodésica (m) */
export function computeSegment(
  a: Vertex,
  b: Vertex,
  fromLabel: string,
  toLabel: string
): SegmentMetrics {
  const { distanceM: horizontalDistanceM, azimuthDeg } = geodesicInverse(a, b);

  let elevationDiffM: number | undefined;
  let slopePercent: number | undefined;
  let slopeDistanceM: number | undefined;

  if (typeof a.elevation === 'number' && typeof b.elevation === 'number') {
    elevationDiffM = b.elevation - a.elevation;
    slopeDistanceM = Math.hypot(horizontalDistanceM, elevationDiffM);
    slopePercent =
      horizontalDistanceM > 0.01 ? (Math.abs(elevationDiffM) / horizontalDistanceM) * 100 : 0;
  }

  return {
    fromLabel,
    toLabel,
    horizontalDistanceM,
    slopeDistanceM,
    azimuthDeg,
    azimuthDms: decimalToDms(azimuthDeg, 'azimuth'),
    elevationDiffM,
    slopePercent,
  };
}

/**
 * Estima a área aproximada de superfície inclinada (3D) projetando os vértices
 * num plano local e triangulando com sinal a partir do centroide (suporta polígonos côncavos).
 */
export function computeInclinedSurfaceArea3D(vertices: Vertex[]): number | undefined {
  if (vertices.length < 3) return undefined;
  if (vertices.some((v) => typeof v.elevation !== 'number')) return undefined;

  const pts = toLocalPlane(vertices).map((p, i) => ({
    ...p,
    z: vertices[i].elevation as number,
  }));

  const cx = pts.reduce((acc, p) => acc + p.x, 0) / pts.length;
  const cy = pts.reduce((acc, p) => acc + p.y, 0) / pts.length;
  const cz = pts.reduce((acc, p) => acc + p.z, 0) / pts.length;

  let signed3DArea = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];

    const ux = p1.x - cx;
    const uy = p1.y - cy;
    const uz = p1.z - cz;

    const vx = p2.x - cx;
    const vy = p2.y - cy;
    const vz = p2.z - cz;

    const crossZ = ux * vy - uy * vx;
    const sign = crossZ >= 0 ? 1 : -1;

    const cx3 = uy * vz - uz * vy;
    const cy3 = uz * vx - ux * vz;
    const areaTri3D = 0.5 * Math.hypot(cx3, cy3, crossZ);

    signed3DArea += sign * areaTri3D;
  }

  return Math.abs(signed3DArea);
}

/** Calcula todas as métricas técnicas e regionais de uma geometria */
export function analyzeFeature(feature: GeometryFeature): FeatureAnalytics {
  const { vertices, kind } = feature;
  const segments: SegmentMetrics[] = [];

  if (vertices.length >= 2) {
    const count = kind === 'polygon' && vertices.length >= 3 ? vertices.length : vertices.length - 1;
    for (let i = 0; i < count; i++) {
      const nextIdx = (i + 1) % vertices.length;
      segments.push(
        computeSegment(vertices[i], vertices[nextIdx], `V${i + 1}`, `V${nextIdx + 1}`)
      );
    }
  }

  const perimeterM = segments.reduce((sum, s) => sum + s.horizontalDistanceM, 0);

  const area2DM2 = kind === 'polygon' ? computeArea2D(vertices) : 0;

  const area3DM2 = kind === 'polygon' ? computeInclinedSurfaceArea3D(vertices) : undefined;
  const elevations = vertices
    .map((v) => v.elevation)
    .filter((e): e is number => typeof e === 'number');
  const slopes = segments
    .map((s) => s.slopePercent)
    .filter((s): s is number => typeof s === 'number');

  return {
    area2DM2,
    area3DM2,
    perimeterM,
    hectares: area2DM2 / UNIT_FACTORS.HECTARE,
    alqueirePaulista: area2DM2 / UNIT_FACTORS.ALQUEIRE_PAULISTA,
    alqueireMineiro: area2DM2 / UNIT_FACTORS.ALQUEIRE_MINEIRO,
    alqueireBaiano: area2DM2 / UNIT_FACTORS.ALQUEIRE_BAIANO,
    alqueireNorte: area2DM2 / UNIT_FACTORS.ALQUEIRE_NORTE,
    areaMarginM2: kind === 'polygon' ? estimateAreaMargin(vertices) : 0,
    selfIntersecting: kind === 'polygon' && hasSelfIntersection(vertices),
    segments,
    minElevationM: elevations.length ? Math.min(...elevations) : undefined,
    maxElevationM: elevations.length ? Math.max(...elevations) : undefined,
    maxSlopePercent: slopes.length ? Math.max(...slopes) : undefined,
  };
}

/** Calcula área líquida do projeto (soma polígonos 'add' e desconta 'subtract') */
export function computeProjectNetArea(features: GeometryFeature[]): {
  grossAreaM2: number;
  deductedAreaM2: number;
  netAreaM2: number;
  totalLinearM: number;
  perimeterM: number;
  areaMarginM2: number;
} {
  let grossAreaM2 = 0;
  let deductedAreaM2 = 0;
  let totalLinearM = 0;
  let perimeterM = 0;
  let marginVariance = 0;

  for (const f of features) {
    if (!f.visible) continue;
    const stats = analyzeFeature(f);
    if (f.kind === 'polygon') {
      marginVariance += stats.areaMarginM2 ** 2;
      if (f.operation === 'subtract') deductedAreaM2 += stats.area2DM2;
      else {
        grossAreaM2 += stats.area2DM2;
        perimeterM += stats.perimeterM;
      }
    } else {
      totalLinearM += stats.perimeterM;
    }
  }

  return {
    grossAreaM2,
    deductedAreaM2,
    netAreaM2: Math.max(0, grossAreaM2 - deductedAreaM2),
    totalLinearM,
    perimeterM,
    areaMarginM2: Math.sqrt(marginVariance),
  };
}

/**
 * Média Ponderada de Coordenadas GPS (Point Averaging) com descarte de outliers.
 * Ponderação inversa pela variância estimada: w_i = 1 / accuracy_i².
 */
export function averageGpsSamples(samples: GpsSample[]): {
  lat: number;
  lng: number;
  elevation?: number;
  estimatedAccuracy: number;
  usedCount: number;
  discardedCount: number;
} | null {
  if (samples.length === 0) return null;

  const sortedLats = [...samples].map((s) => s.lat).sort((a, b) => a - b);
  const sortedLngs = [...samples].map((s) => s.lng).sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  const medianPt = turf.point([sortedLngs[mid], sortedLats[mid]]);

  const withDist = samples.map((s) => ({
    sample: s,
    distFromMedian: turf.distance(medianPt, turf.point([s.lng, s.lat]), { units: 'meters' }),
  }));

  let filtered = withDist;
  if (samples.length >= 4) {
    const meanDist = withDist.reduce((a, b) => a + b.distFromMedian, 0) / withDist.length;
    const stdDist = Math.sqrt(
      withDist.reduce((a, b) => a + Math.pow(b.distFromMedian - meanDist, 2), 0) / withDist.length
    );
    const limit = meanDist + 1.5 * stdDist;
    const kept = withDist.filter((item) => item.distFromMedian <= Math.max(limit, 1.0));
    if (kept.length >= 2) filtered = kept;
  }

  let weightSum = 0;
  let latSum = 0;
  let lngSum = 0;
  let elevSum = 0;
  let elevWeightSum = 0;

  for (const { sample } of filtered) {
    const sigma = Math.max(sample.accuracy, 0.5);
    const w = 1 / (sigma * sigma);
    weightSum += w;
    latSum += sample.lat * w;
    lngSum += sample.lng * w;

    if (typeof sample.altitude === 'number') {
      elevSum += sample.altitude * w;
      elevWeightSum += w;
    }
  }

  // Leituras seguidas do mesmo aparelho compartilham o mesmo desvio: a média estabiliza o
  // ponto, mas não autoriza dividir o erro por raiz de n como em medições independentes.
  const estimatedAccuracy =
    filtered.reduce((acc, item) => acc + item.sample.accuracy, 0) / filtered.length;

  return {
    lat: latSum / weightSum,
    lng: lngSum / weightSum,
    elevation: elevWeightSum > 0 ? elevSum / elevWeightSum : undefined,
    estimatedAccuracy,
    usedCount: filtered.length,
    discardedCount: samples.length - filtered.length,
  };
}

/** Número no padrão brasileiro: 1.234,56 */
export function formatNumber(value: number, digits = 2): string {
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatDistance(meters: number): string {
  if (meters >= 10_000) return `${formatNumber(meters / 1000)} km`;
  return `${formatNumber(meters)} m`;
}

export function formatArea(m2: number): string {
  return `${formatNumber(m2)} m²`;
}

/** Lê números digitados à brasileira ou não: "7.380.123,45", "-23,66", "-23.66" */
export function parseNumber(text: string): number {
  let t = text.trim().replace(/\s/g, '');
  if (!t) return NaN;
  const comma = t.lastIndexOf(',');
  const dot = t.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    t = comma > dot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (comma >= 0) {
    t = t.split(',').length > 2 ? t.replace(/,/g, '') : t.replace(',', '.');
  } else if (t.split('.').length > 2) {
    t = t.replace(/\./g, '');
  }
  return Number(t);
}

/** Medidas em metros ou m²: aqui "33.000" é trinta e três mil, como se escreve no Brasil */
export function parseMeasure(text: string): number {
  const t = text.trim().replace(/\s/g, '');
  return /^\d{1,3}(\.\d{3})+$/.test(t) ? Number(t.replace(/\./g, '')) : parseNumber(t);
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 84 && Math.abs(lng) <= 180;
}

import JSZip from 'jszip';
import type { GeoProject, GeometryFeature, Vertex } from '../types/gis';
import {
  analyzeFeature,
  createId,
  decimalToDms,
  formatArea,
  formatDistance,
  isValidLatLng,
  latLngToUtm,
  parseMeasure,
  parseNumber,
  utmToLatLng,
  utmZoneOf,
} from './geodesy';
import { buildDxf, toLatin1 } from './dxf';

export const TECHNICAL_DISCLAIMER =
  'Aviso técnico: medições obtidas via imagens de satélite e GPS de smartphone possuem margem de erro intrínseca e destinam-se a estudos preliminares e apoio em campo, não substituindo levantamento topográfico com receptor GNSS RTK ou Estação Total para fins cartoriais ou de georreferenciamento oficial.';

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Alguns navegadores de celular ainda estão lendo o arquivo neste momento
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Exporta projeto inteiro em GeoJSON padrão RFC 7946 (QGIS / AutoCAD / WebGIS) */
export function exportGeoJson(project: GeoProject): void {
  const fc = {
    type: 'FeatureCollection',
    name: project.name,
    metadata: {
      datum: 'SIRGAS 2000 / WGS84 (EPSG:4326)',
      disclaimer: TECHNICAL_DISCLAIMER,
      exportedAt: new Date().toISOString(),
    },
    features: project.features
      .filter((f) => f.vertices.length >= 2)
      .map((f) => {
        const stats = analyzeFeature(f);
        const coords = f.vertices.map((v) =>
          typeof v.elevation === 'number' ? [v.lng, v.lat, v.elevation] : [v.lng, v.lat]
        );
        const geometry =
          f.kind === 'polygon' && f.vertices.length >= 3
            ? { type: 'Polygon', coordinates: [[...coords, coords[0]]] }
            : { type: 'LineString', coordinates: coords };

        return {
          type: 'Feature',
          properties: {
            name: f.name,
            operation: f.operation,
            area_2d_m2: Number(stats.area2DM2.toFixed(2)),
            area_3d_m2: stats.area3DM2 ? Number(stats.area3DM2.toFixed(2)) : null,
            perimeter_m: Number(stats.perimeterM.toFixed(2)),
            color: f.color,
          },
          geometry,
        };
      }),
  };

  const blob = new Blob([JSON.stringify(fc, null, 2)], { type: 'application/geo+json' });
  downloadBlob(blob, `${sanitizeFilename(project.name)}.geojson`);
}

/** Gera string XML KML compatível com Google Earth e AutoCAD Civil 3D */
export function buildKmlString(project: GeoProject): string {
  const placemarks = project.features
    .filter((f) => f.vertices.length >= 2)
    .map((f) => {
      const stats = analyzeFeature(f);
      const coordText = f.vertices
        .map((v) => `${v.lng},${v.lat},${v.elevation ?? 0}`)
        .join(' ');
      const closedCoordText =
        f.kind === 'polygon' && f.vertices.length >= 3
          ? `${coordText} ${f.vertices[0].lng},${f.vertices[0].lat},${f.vertices[0].elevation ?? 0}`
          : coordText;

      const geomXml =
        f.kind === 'polygon' && f.vertices.length >= 3
          ? `<Polygon><outerBoundaryIs><LinearRing><coordinates>${closedCoordText}</coordinates></LinearRing></outerBoundaryIs></Polygon>`
          : `<LineString><coordinates>${coordText}</coordinates></LineString>`;

      const vertexMarks = f.vertices
        .map(
          (v, i) => `
      <Placemark>
        <name>${escapeXml(f.name)} - V${i + 1}</name>
        <Point><coordinates>${v.lng},${v.lat},${v.elevation ?? 0}</coordinates></Point>
      </Placemark>`
        )
        .join('');

      return `
      <Folder>
        <name>${escapeXml(f.name)}</name>
        <Placemark>
          <name>${escapeXml(f.name)}</name>
          <description>${escapeXml(
            `Área 2D: ${formatArea(stats.area2DM2)} | Perímetro: ${formatDistance(stats.perimeterM)}\n${TECHNICAL_DISCLAIMER}`
          )}</description>
          <ExtendedData><Data name="operation"><value>${f.operation}</value></Data></ExtendedData>
          ${geomXml}
        </Placemark>
        ${vertexMarks}
      </Folder>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(project.name)}</name>
    <description>${escapeXml(TECHNICAL_DISCLAIMER)}</description>
    ${placemarks}
  </Document>
</kml>`;
}

export function exportKml(project: GeoProject): void {
  const kml = buildKmlString(project);
  downloadBlob(
    new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' }),
    `${sanitizeFilename(project.name)}.kml`
  );
}

export async function exportKmz(project: GeoProject): Promise<void> {
  const zip = new JSZip();
  zip.file('doc.kml', buildKmlString(project));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  downloadBlob(blob, `${sanitizeFilename(project.name)}.kmz`);
}

/** Texto do CSV (DD, GMS, UTM SIRGAS 2000, Altitude, Distância e Azimute), no padrão do Excel brasileiro */
export function buildCsv(project: GeoProject): string {
  const header = [
    'Camada',
    'Vertice',
    'Latitude_DD',
    'Longitude_DD',
    'Latitude_GMS',
    'Longitude_GMS',
    'UTM_Este_E',
    'UTM_Norte_N',
    'UTM_Zona',
    'Altitude_m',
    'Segmento',
    'Distancia_Horiz_m',
    'Azimute_Graus',
    'Azimute_GMS',
    'Desnivel_m',
    'Declividade_Pct',
    'Confrontante',
  ].join(';');

  const num = (v: number | undefined, digits: number) =>
    v === undefined ? '' : v.toFixed(digits).replace('.', ',');
  const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const rows: string[] = [header];

  for (const feature of project.features) {
    const stats = analyzeFeature(feature);
    const zone = feature.vertices[0] && utmZoneOf(feature.vertices[0].lng);
    feature.vertices.forEach((v, idx) => {
      const utm = latLngToUtm(v.lat, v.lng, zone);
      const seg = stats.segments[idx];
      rows.push(
        [
          quote(feature.name),
          `V${idx + 1}`,
          num(v.lat, 8),
          num(v.lng, 8),
          quote(decimalToDms(v.lat, 'lat')),
          quote(decimalToDms(v.lng, 'lng')),
          num(utm.easting, 3),
          num(utm.northing, 3),
          `${utm.zone}${utm.hemisphere}`,
          num(v.elevation, 2),
          seg ? `${seg.fromLabel}->${seg.toLabel}` : '',
          num(seg?.horizontalDistanceM, 2),
          num(seg?.azimuthDeg, 4),
          seg ? quote(seg.azimuthDms) : '',
          num(seg?.elevationDiffM, 2),
          num(seg?.slopePercent, 2),
          quote(v.neighbor ?? ''),
        ].join(';')
      );
    });
  }

  rows.push('', quote(`# ${TECHNICAL_DISCLAIMER}`));
  return rows.join('\r\n');
}

export function exportCsv(project: GeoProject): void {
  downloadBlob(
    new Blob(['\uFEFF' + buildCsv(project)], { type: 'text/csv;charset=utf-8' }),
    `${sanitizeFilename(project.name)}_memorial.csv`
  );
}

/** Desenho para AutoCAD, Revit, SketchUp etc. em metros (UTM SIRGAS 2000) */
export function exportDxf(project: GeoProject): void {
  downloadBlob(
    new Blob([toLatin1(buildDxf(project))], { type: 'application/dxf' }),
    `${sanitizeFilename(project.name)}.dxf`
  );
}
/** Importa GeoJSON, KML, KMZ ou CSV de coordenadas e converte em GeometryFeature[] */
export async function importGeoFile(file: File): Promise<GeometryFeature[]> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  const baseName = file.name.replace(/\.[^.]+$/, '');
  let features: GeometryFeature[];

  if (ext === 'kmz') {
    const zip = await JSZip.loadAsync(file);
    const kmlFile = Object.values(zip.files).find((f) => f.name.toLowerCase().endsWith('.kml'));
    if (!kmlFile) throw new Error('Arquivo KMZ não contém nenhum arquivo KML interno.');
    features = parseKml(await kmlFile.async('text'), baseName);
  } else {
    const text = await file.text();
    if (ext === 'geojson' || ext === 'json') features = parseGeoJson(text);
    else if (ext === 'kml') features = parseKml(text, baseName);
    else if (ext === 'csv' || ext === 'txt') features = parseCsv(text, baseName);
    else throw new Error('Formato não suportado. Utilize KML, KMZ, GeoJSON ou CSV.');
  }

  if (features.length === 0) {
    throw new Error('Não encontrei nenhuma área ou linha neste arquivo.');
  }
  return features;
}

const PALETTE = ['#00FF88', '#FACC15', '#38BDF8', '#C084FC'];

function makeFeature(
  name: string,
  kind: 'polygon' | 'polyline',
  operation: 'add' | 'subtract',
  coords: number[][],
  color: string
): GeometryFeature | null {
  const points = coords.map(([lng, lat, elev]) => ({ lng: Number(lng), lat: Number(lat), elev }));
  if (points.some((p) => !isValidLatLng(p.lat, p.lng))) {
    throw new Error(
      'O arquivo tem coordenadas fora de latitude/longitude. Exporte novamente em WGS84 ou SIRGAS 2000 (graus).'
    );
  }
  const last = points[points.length - 1];
  // Polígonos repetem o primeiro ponto no final
  if (kind === 'polygon' && points.length > 3 && points[0].lat === last.lat && points[0].lng === last.lng) {
    points.pop();
  }
  if (points.length < (kind === 'polygon' ? 3 : 2)) return null;
  return {
    id: createId('feat'),
    name,
    kind,
    operation,
    color: operation === 'subtract' ? '#FB7185' : color,
    visible: true,
    vertices: points.map((p) => ({
      id: createId('v'),
      lat: p.lat,
      lng: p.lng,
      elevation: typeof p.elev === 'number' && Number.isFinite(p.elev) ? p.elev : undefined,
      source: 'import' as const,
    })),
  };
}

/** Converte contorno + furos: cada furo vira uma camada de desconto */
function polygonWithHoles(
  name: string,
  rings: number[][][],
  operation: 'add' | 'subtract',
  color: string
): GeometryFeature[] {
  return rings
    .map((ring, i) =>
      i === 0
        ? makeFeature(name, 'polygon', operation, ring, color)
        : makeFeature(`${name} (vazio ${i})`, 'polygon', 'subtract', ring, color)
    )
    .filter((f): f is GeometryFeature => f !== null);
}

interface RawGeometry {
  type?: string;
  coordinates?: unknown;
  geometries?: RawGeometry[];
}

interface RawGeoJsonFeature extends RawGeometry {
  properties?: { name?: string; operation?: string; color?: string } | null;
  geometry?: RawGeometry | null;
}

export function parseGeoJson(text: string): GeometryFeature[] {
  let data: { features?: RawGeoJsonFeature[] } & RawGeoJsonFeature;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('O arquivo GeoJSON está danificado ou incompleto.');
  }
  const raw = data.type === 'FeatureCollection' && Array.isArray(data.features) ? data.features : [data];
  const result: GeometryFeature[] = [];

  raw.forEach((feat, index) => {
    const props = feat.properties ?? {};
    const operation = props.operation === 'subtract' ? 'subtract' : 'add';
    const color = /^#[0-9a-f]{6}$/i.test(props.color ?? '') ? props.color! : PALETTE[index % PALETTE.length];

    const visit = (geom: RawGeometry | null | undefined) => {
      if (!geom) return;
      if (geom.type === 'GeometryCollection') geom.geometries?.forEach(visit);
      if (!Array.isArray(geom.coordinates)) return;
      const area = props.name || `Polígono Importado ${index + 1}`;
      const line = props.name || `Linha Importada ${index + 1}`;
      if (geom.type === 'Polygon') {
        result.push(...polygonWithHoles(area, geom.coordinates as number[][][], operation, color));
      } else if (geom.type === 'MultiPolygon') {
        (geom.coordinates as number[][][][]).forEach((rings) =>
          result.push(...polygonWithHoles(area, rings, operation, color))
        );
      } else if (geom.type === 'LineString' || geom.type === 'MultiLineString') {
        const lines =
          geom.type === 'LineString'
            ? [geom.coordinates as number[][]]
            : (geom.coordinates as number[][][]);
        lines.forEach((coords) => {
          const f = makeFeature(line, 'polyline', 'add', coords, color);
          if (f) result.push(f);
        });
      }
    };
    visit(feat.geometry ?? feat);
  });
  return result;
}

export function parseKml(kmlText: string, fallbackName: string): GeometryFeature[] {
  const doc = new DOMParser().parseFromString(kmlText, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new Error('O arquivo KML está danificado ou incompleto.');
  }
  const all = (node: Document | Element, tag: string) =>
    Array.from(node.getElementsByTagNameNS('*', tag));
  const readCoords = (node: Element): number[][] =>
    (all(node, 'coordinates')[0]?.textContent ?? '')
      .trim()
      .split(/\s+/)
      .map((tuple) => tuple.split(',').map(Number))
      .filter((n) => n.length >= 2 && Number.isFinite(n[0]) && Number.isFinite(n[1]));

  const features: GeometryFeature[] = [];
  all(doc, 'Placemark').forEach((pm, idx) => {
    const name = all(pm, 'name')[0]?.textContent?.trim() || `${fallbackName} ${idx + 1}`;
    const opNode = all(pm, 'Data').find((d) => d.getAttribute('name') === 'operation');
    const operation = opNode?.textContent?.trim() === 'subtract' ? 'subtract' : 'add';
    const color = PALETTE[features.length % PALETTE.length];
    // O KML grava altitude 0 quando ela não é conhecida
    const clean = (coords: number[][]) =>
      coords.every((c) => !c[2]) ? coords.map((c) => c.slice(0, 2)) : coords;

    all(pm, 'Polygon').forEach((poly) => {
      const rings = [...all(poly, 'outerBoundaryIs').slice(0, 1), ...all(poly, 'innerBoundaryIs')];
      features.push(
        ...polygonWithHoles(name, rings.map((r) => clean(readCoords(r))), operation, color)
      );
    });
    all(pm, 'LineString').forEach((line) => {
      const f = makeFeature(name, 'polyline', 'add', clean(readCoords(line)), color);
      if (f) features.push(f);
    });
  });
  return features;
}

function splitCsvLine(line: string, sep: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === sep && !quoted) {
      cols.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  cols.push(cur.trim());
  return cols;
}

/** Aceita colunas de latitude/longitude ou de UTM (Este, Norte e Zona/Fuso) */
export function parseCsv(csvText: string, fallbackName: string): GeometryFeature[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^"?#/.test(l));
  if (lines.length < 2) return [];

  const sep = [';', '\t', ','].find((s) => lines[0].includes(s)) ?? ';';
  const headers = splitCsvLine(lines[0].toLowerCase(), sep);
  const find = (...res: RegExp[]) => {
    for (const re of res) {
      const i = headers.findIndex((h) => re.test(h));
      if (i >= 0) return i;
    }
    return -1;
  };
  const latIdx = find(/^lat/, /\blat/);
  const lngIdx = find(/^(lon|lng)/, /\b(lon|lng)/);
  const eIdx = find(/^utm_este/, /^(e|este|easting|x)\b/, /este|east/);
  const nIdx = find(/^utm_norte/, /^(n|norte|northing|y)\b/, /norte|north/);
  const zoneIdx = find(/zona|fuso|zone/);
  const elevIdx = find(/alt|elev|cota/);
  const layerIdx = find(/camada|layer/);
  const neighborIdx = find(/confront/);

  const useUtm = latIdx === -1 || lngIdx === -1;
  if (useUtm && (eIdx === -1 || nIdx === -1 || zoneIdx === -1)) {
    throw new Error('O CSV precisa ter colunas de Latitude e Longitude, ou de Este, Norte e Fuso (ex.: 23S).');
  }

  const groups = new Map<string, { coords: number[][]; neighbors: string[] }>();
  lines.slice(1).forEach((line, i) => {
    const cols = splitCsvLine(line, sep);
    let lat: number;
    let lng: number;
    if (useUtm) {
      const zone = (cols[zoneIdx] ?? '').match(/^(\d{1,2})\s*([a-z])?/i);
      const zoneNumber = Number(zone?.[1]);
      const e = parseMeasure(cols[eIdx] ?? '');
      const n = parseMeasure(cols[nIdx] ?? '');
      if (!(zoneNumber >= 1 && zoneNumber <= 60) || !Number.isFinite(e) || !Number.isFinite(n)) {
        throw new Error(`Linha ${i + 2} do CSV tem coordenada UTM ou fuso inválido.`);
      }
      // Letra N/S indica hemisfério; sem letra, assume Sul (Brasil)
      ({ lat, lng } = utmToLatLng(e, n, zoneNumber, zone?.[2]?.toUpperCase() === 'N' ? 'N' : 'S'));
    } else {
      lat = parseNumber(cols[latIdx] ?? '');
      lng = parseNumber(cols[lngIdx] ?? '');
      if (!isValidLatLng(lat, lng)) {
        throw new Error(`Linha ${i + 2} do CSV tem latitude ou longitude inválida.`);
      }
    }
    const key = (layerIdx >= 0 && cols[layerIdx]) || fallbackName;
    const group = groups.get(key) ?? { coords: [], neighbors: [] };
    group.coords.push([lng, lat, elevIdx >= 0 ? parseNumber(cols[elevIdx] ?? '') : NaN]);
    group.neighbors.push(neighborIdx >= 0 ? cols[neighborIdx] ?? '' : '');
    groups.set(key, group);
  });

  const features: GeometryFeature[] = [];
  groups.forEach(({ coords, neighbors }, name) => {
    const f = makeFeature(
      name,
      coords.length >= 3 ? 'polygon' : 'polyline',
      'add',
      coords,
      PALETTE[features.length % PALETTE.length]
    );
    if (!f) return;
    f.vertices.forEach((v, i) => {
      if (neighbors[i]) v.neighbor = neighbors[i];
    });
    features.push(f);
  });
  return features;
}
export function sanitizeFilename(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9-]+/gi, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase() || 'medicao'
  );
}

function escapeXml(str: string): string {
  return str.replace(/[<>&'"]/g, (c) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c] || c)
  );
}

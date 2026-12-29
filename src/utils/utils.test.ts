import { describe, expect, it } from 'vitest';
import type { GeometryFeature, GeoProject, Vertex } from '../types/gis';
import {
  computeArea2D,
  decimalToDms,
  estimateAreaMargin,
  formatDistance,
  geodesicDirect,
  geodesicInverse,
  hasSelfIntersection,
  simplifyTrack,
  latLngToUtm,
  parseMeasure,
  parseNumber,
  utmToLatLng,
} from './geodesy';
import { buildCsv, parseCsv, parseGeoJson } from './fileFormats';
import { buildDxf } from './dxf';
import { buildMemorial } from './memorial';
import { buildUtmGrid } from './utmGrid';
import { parseQuery } from '../services/search';

const origin = { lat: -23.5505, lng: -46.6333 };

/** Lote de frente x fundos construído com azimutes, como numa escritura */
function lot(front: number, depth: number, az = 30): Vertex[] {
  const a = origin;
  const b = geodesicDirect(a, az, front);
  const c = geodesicDirect(b, az + 90, depth);
  const d = geodesicDirect(a, az + 90, depth);
  return [a, b, c, d].map((p, i) => ({ id: `v${i}`, ...p }));
}

const feature = (vertices: Vertex[], name = 'Terreno'): GeometryFeature => ({
  id: name,
  name,
  kind: 'polygon',
  operation: 'add',
  color: '#00FF88',
  visible: true,
  vertices,
});

const project = (features: GeometryFeature[]): GeoProject => ({
  id: 'p',
  name: 'Sítio São João',
  folder: 'Geral',
  notes: '',
  updatedAt: 0,
  features,
});

describe('geodésia', () => {
  it('confere com a linha de teste publicada (Flinders Peak a Buninyong, GRS80)', () => {
    const { distanceM, azimuthDeg } = geodesicInverse(
      { lat: -(37 + 57 / 60 + 3.7203 / 3600), lng: 144 + 25 / 60 + 29.5244 / 3600 },
      { lat: -(37 + 39 / 60 + 10.1561 / 3600), lng: 143 + 55 / 60 + 35.3839 / 3600 }
    );
    expect(distanceM).toBeCloseTo(54972.271, 2);
    expect(azimuthDeg).toBeCloseTo(306 + 52 / 60 + 5.37 / 3600, 5);
  });

  it('direto e inverso são consistentes', () => {
    for (const az of [0, 45, 133.7, 270, 359]) {
      const r = geodesicInverse(origin, geodesicDirect(origin, az, 250));
      expect(r.distanceM).toBeCloseTo(250, 4);
      expect(Math.abs(((r.azimuthDeg - az + 540) % 360) - 180)).toBeLessThan(1e-4);
    }
  });

  it('lote 10 x 25 mede 250 m²', () => {
    expect(computeArea2D(lot(10, 25))).toBeCloseTo(250, 3);
  });

  it('área confere com a integral no elipsoide', () => {
    const [s, n, w, e] = [-15.01, -15, -47.01, -47];
    const e2 = 2 / 298.257222101 - 1 / 298.257222101 ** 2;
    let sum = 0;
    for (let i = 0; i < 2000; i++) {
      const phi = ((s + ((i + 0.5) * (n - s)) / 2000) * Math.PI) / 180;
      const W = 1 - e2 * Math.sin(phi) ** 2;
      sum += ((6378137 ** 2 * (1 - e2) * Math.cos(phi)) / W ** 2) * (((n - s) / 2000) * Math.PI) / 180;
    }
    const exact = (sum * (e - w) * Math.PI) / 180;
    const area = computeArea2D([
      { lat: s, lng: w },
      { lat: s, lng: e },
      { lat: n, lng: e },
      { lat: n, lng: w },
    ]);
    expect(Math.abs(area / exact - 1)).toBeLessThan(1e-5);
  });

  it('UTM ida e volta, inclusive com fuso fixo', () => {
    const u = latLngToUtm(origin.lat, origin.lng);
    expect(u.zone).toBe(23);
    const back = utmToLatLng(u.easting, u.northing, 23, 'S');
    expect(back.lat).toBeCloseTo(origin.lat, 9);
    expect(back.lng).toBeCloseTo(origin.lng, 9);
    expect(latLngToUtm(-23, -47.99, 22).zone).toBe(22);
  });

  it('margem de erro só considera pontos com erro conhecido', () => {
    const v = lot(10, 25);
    // diagonais d: sigma/2 * raiz(2d² + 2d²) = d
    expect(estimateAreaMargin(v)).toBeCloseTo(Math.hypot(10, 25), 1);
    expect(estimateAreaMargin(v.map((p) => ({ ...p, source: 'manual' })))).toBe(0);
  });

  it('caminhada vira os quatro cantos do lote', () => {
    const corners = lot(20, 30);
    const track = corners.flatMap((c, i) => {
      const next = corners[(i + 1) % 4];
      const { distanceM, azimuthDeg } = geodesicInverse(c, next);
      return Array.from({ length: Math.round(distanceM / 5) }, (_, k) => ({
        id: `${i}-${k}`,
        source: 'gps' as const,
        // Oscilação de 40 cm para os lados, como no GPS real
        ...geodesicDirect(geodesicDirect(c, azimuthDeg, k * 5), azimuthDeg + 90, k && (k % 2 ? 0.4 : -0.4)),
      }));
    });
    const out = simplifyTrack([...track.slice(3), ...track.slice(0, 3)], true);
    expect(track).toHaveLength(20);
    expect(out).toHaveLength(4);
    expect(computeArea2D(out)).toBeCloseTo(600, 2);
    const manual = track.map((v) => ({ ...v, source: 'map' as const }));
    expect(simplifyTrack(manual, true)).toHaveLength(20);
  });

  it('detecta lados cruzados', () => {
    const [a, b, c, d] = lot(10, 25);
    expect(hasSelfIntersection([a, b, c, d])).toBe(false);
    expect(hasSelfIntersection([a, c, b, d])).toBe(true);
  });

  it('formata e lê números brasileiros', () => {
    expect(formatDistance(1234.5)).toBe('1.234,50 m');
    expect(parseNumber('7.380.123,45')).toBe(7380123.45);
    expect(parseNumber('-23,667')).toBe(-23.667);
    expect(parseNumber('-23.667')).toBe(-23.667);
    expect(parseNumber('')).toBeNaN();
    expect(['33.000', '1.250,5', '250', '250.75', '7.380.123'].map(parseMeasure)).toEqual([
      33000, 1250.5, 250, 250.75, 7380123,
    ]);
    expect(decimalToDms(59.99999999, 'azimuth')).toBe(`60° 00' 00.00"`);
  });
});

describe('busca', () => {
  it.each([
    ['-23.5505, -46.6333', -23.5505, -46.6333],
    ['-23,5505 -46,6333', -23.5505, -46.6333],
    ['https://www.google.com/maps/@-23.5505,-46.6333,18z', -23.5505, -46.6333],
    [
      'https://www.google.com/maps/place/X/@-23.1,-46.1,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-23.5505!4d-46.6333',
      -23.5505,
      -46.6333,
    ],
    ['https://maps.google.com/?q=-23.5505,-46.6333', -23.5505, -46.6333],
    ['https://waze.com/ul?ll=-23.5505%2C-46.6333&navigate=yes', -23.5505, -46.6333],
  ])('entende %s', (text, lat, lng) => {
    expect(parseQuery(text)).toEqual({ type: 'coordinates', lat, lng });
  });

  it('entende GMS, CEP, link curto e endereço', () => {
    const dms = parseQuery(`23°33'01.8"S 46°37'59.9"W`);
    expect(dms.type).toBe('coordinates');
    if (dms.type === 'coordinates') {
      expect(dms.lat).toBeCloseTo(-23.5505, 5);
      expect(dms.lng).toBeCloseTo(-46.6333, 4);
    }
    expect(parseQuery('01310-100')).toEqual({ type: 'cep', cep: '01310100' });
    expect(parseQuery('https://maps.app.goo.gl/abc123')).toEqual({ type: 'short-link' });
    expect(parseQuery('Rua das Flores, 10')).toEqual({ type: 'text' });
  });
});

describe('arquivos', () => {
  it('CSV exportado volta com as mesmas camadas e coordenadas', () => {
    const a = lot(10, 25).map((v, i) => ({ ...v, neighbor: i === 0 ? 'Rua "A"; lote 2' : undefined }));
    const back = parseCsv(buildCsv(project([feature(a, 'Lote 1'), feature(lot(5, 5), 'Casa')])), 'x');
    expect(back.map((f) => [f.name, f.vertices.length])).toEqual([
      ['Lote 1', 4],
      ['Casa', 4],
    ]);
    expect(back[0].vertices[0].neighbor).toBe('Rua "A"; lote 2');
    expect(back[0].vertices[0].elevation).toBeUndefined();
    expect(computeArea2D(back[0].vertices)).toBeCloseTo(250, 1);
  });

  it('CSV em UTM', () => {
    const rows = lot(20, 30).map((v) => {
      const u = latLngToUtm(v.lat, v.lng);
      return `${u.easting.toFixed(3)};${u.northing.toFixed(3)};23S`;
    });
    const [f] = parseCsv(['Este;Norte;Fuso', ...rows].join('\n'), 'gleba');
    expect(computeArea2D(f.vertices)).toBeCloseTo(600, 1);
  });

  it('furo de GeoJSON vira desconto', () => {
    const ring = (v: Vertex[]) => [...v, v[0]].map((p) => [p.lng, p.lat]);
    const out = parseGeoJson(
      JSON.stringify({ type: 'Polygon', coordinates: [ring(lot(50, 50)), ring(lot(5, 5))] })
    );
    expect(out.map((f) => [f.operation, f.vertices.length])).toEqual([
      ['add', 4],
      ['subtract', 4],
    ]);
  });

  it('DXF tem pares código/valor válidos e o polígono fechado em metros', () => {
    const lines = buildDxf(project([feature(lot(10, 25))])).trimEnd().split('\r\n');
    expect(lines.length % 2).toBe(0);
    for (let i = 0; i < lines.length; i += 2) expect(lines[i]).toMatch(/^\d+$/);
    expect(lines.slice(-2)).toEqual(['0', 'EOF']);
    expect(lines.filter((l) => l === 'VERTEX')).toHaveLength(4);
    expect(lines).toContain('10,00 m');
    expect(lines).toContain('250,00 m²');
  });

  it('memorial fecha no V1 e cita confrontantes', () => {
    const v = lot(10, 25);
    v[0].neighbor = 'a Rua A';
    const text = buildMemorial(feature(v));
    expect(text).toContain('confrontando com a Rua A');
    expect(text).toContain('até o vértice V1, ponto inicial');
    expect(text).toContain('fuso 23S, Meridiano Central 45° W');
  });
});

it('malha UTM usa espaçamento redondo e poucas linhas', () => {
  const lines = buildUtmGrid({ north: -23.55, south: -23.552, east: -46.632, west: -46.635 });
  expect(lines.length).toBeGreaterThan(4);
  expect(lines.length).toBeLessThan(22);
  expect(lines.every((l) => /^[EN] [\d.]+$/.test(l.label))).toBe(true);
});

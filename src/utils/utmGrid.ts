import { latLngToUtm, utmToLatLng, utmZoneOf } from './geodesy';

export interface GridLine {
  path: { lat: number; lng: number }[];
  label: string;
  labelAt: { lat: number; lng: number };
}

export interface ViewBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

/** Linhas da malha UTM (SIRGAS 2000) visíveis, com espaçamento redondo de no máx. ~8 linhas */
export function buildUtmGrid(b: ViewBounds): GridLine[] {
  // Em vistas muito amplas a malha de um único fuso perde o sentido
  if (b.east - b.west > 1.5 || b.north - b.south > 1.5) return [];

  const zone = utmZoneOf((b.east + b.west) / 2);
  const hem: 'N' | 'S' = (b.north + b.south) / 2 >= 0 ? 'N' : 'S';
  const corners = [
    [b.north, b.west],
    [b.north, b.east],
    [b.south, b.west],
    [b.south, b.east],
  ].map(([lat, lng]) => {
    const u = latLngToUtm(lat, lng, zone);
    // Vista sobre a linha do Equador: iguala o falso norte ao hemisfério do centro
    const shift = u.hemisphere === hem ? 0 : hem === 'S' ? 10_000_000 : -10_000_000;
    return { e: u.easting, n: u.northing + shift };
  });
  const e0 = Math.min(...corners.map((c) => c.e));
  const e1 = Math.max(...corners.map((c) => c.e));
  const n0 = Math.min(...corners.map((c) => c.n));
  const n1 = Math.max(...corners.map((c) => c.n));

  const target = Math.max(e1 - e0, n1 - n0) / 8;
  const pow = 10 ** Math.floor(Math.log10(target));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= target) ?? 10 * pow);

  const fmt = (v: number) => Math.round(v).toLocaleString('pt-BR');
  const at = (e: number, n: number) => utmToLatLng(e, n, zone, hem);
  const lines: GridLine[] = [];
  const labelLat = b.south + (b.north - b.south) * 0.25;
  const labelLng = b.west + (b.east - b.west) * 0.3;

  for (let e = Math.ceil(e0 / step) * step; e <= e1; e += step) {
    const path = [at(e, n0), at(e, (n0 + n1) / 2), at(e, n1)];
    const t = (labelLat - path[0].lat) / (path[2].lat - path[0].lat);
    lines.push({ path, label: `E ${fmt(e)}`, labelAt: at(e, n0 + t * (n1 - n0)) });
  }
  for (let n = Math.ceil(n0 / step) * step; n <= n1; n += step) {
    const path = [at(e0, n), at((e0 + e1) / 2, n), at(e1, n)];
    const t = (labelLng - path[0].lng) / (path[2].lng - path[0].lng);
    lines.push({ path, label: `N ${fmt(n)}`, labelAt: at(e0 + t * (e1 - e0), n) });
  }
  return lines;
}

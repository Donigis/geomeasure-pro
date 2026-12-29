import type { GeoProject } from '../types/gis';
import { analyzeFeature, formatNumber, latLngToUtm, utmZoneOf } from './geodesy';

/** Fuso único do projeto, para que todas as camadas fiquem no mesmo sistema */
export function projectUtmZone(project: GeoProject): number {
  const first = project.features.find((f) => f.vertices.length > 0)?.vertices[0];
  return first ? utmZoneOf(first.lng) : 23;
}

const layerName = (name: string, index: number) =>
  `${index + 1}_${name
    .normalize('NFD')
    .replace(/[^\w]+/g, '_')
    .toUpperCase()
    .slice(0, 24)}`;

/**
 * DXF R12 (abre em AutoCAD, Civil 3D, Revit, SketchUp, QGIS...), em metros,
 * nas coordenadas UTM SIRGAS 2000 do terreno.
 */
export function buildDxf(project: GeoProject): string {
  const zone = projectUtmZone(project);
  const out: string[] = [];
  const g = (code: number, value: string | number) => out.push(String(code), String(value));
  const num = (v: number) => v.toFixed(4);

  const feats = project.features
    .filter((f) => f.vertices.length >= 2)
    .map((f, i) => ({
      f,
      layer: layerName(f.name, i),
      color: f.operation === 'subtract' ? 1 : f.kind === 'polyline' ? 4 : 3,
      stats: analyzeFeature(f),
      pts: f.vertices.map((v) => {
        const u = latLngToUtm(v.lat, v.lng, zone);
        return { x: u.easting, y: u.northing, z: v.elevation ?? 0 };
      }),
    }));

  const all = feats.flatMap((x) => x.pts);
  const minX = Math.min(...all.map((p) => p.x));
  const maxX = Math.max(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  const maxY = Math.max(...all.map((p) => p.y));
  const h = Math.max(0.2, Math.max(maxX - minX, maxY - minY) / 70);

  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$DWGCODEPAGE'); g(3, 'ansi_1252');
  g(9, '$EXTMIN'); g(10, num(minX)); g(20, num(minY)); g(30, '0.0');
  g(9, '$EXTMAX'); g(10, num(maxX)); g(20, num(maxY)); g(30, '0.0');
  g(0, 'ENDSEC');

  const layers = [
    ...feats.map((x) => ({ name: x.layer, color: x.color })),
    { name: 'VERTICES', color: 2 },
    { name: 'MEDIDAS', color: 7 },
  ];
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1);
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, '0.0');
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, layers.length);
  layers.forEach((l) => {
    g(0, 'LAYER'); g(2, l.name); g(70, 0); g(62, l.color); g(6, 'CONTINUOUS');
  });
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'ENTITIES');
  const text = (layer: string, x: number, y: number, value: string, height = h, rotation = 0) => {
    g(0, 'TEXT'); g(8, layer);
    g(10, num(x)); g(20, num(y)); g(30, '0.0');
    g(40, num(height)); g(1, value); g(50, rotation.toFixed(3));
    // Centralizado no ponto informado
    g(72, 1); g(73, 2);
    g(11, num(x)); g(21, num(y)); g(31, '0.0');
  };

  feats.forEach(({ f, layer, stats, pts }) => {
    const closed = f.kind === 'polygon' && pts.length >= 3;
    // Linha 2D (elevação zero) para que HATCH/AREA funcionem direto no CAD
    g(0, 'POLYLINE'); g(8, layer); g(66, 1);
    g(10, '0.0'); g(20, '0.0'); g(30, '0.0'); g(70, closed ? 1 : 0);
    pts.forEach((p) => {
      g(0, 'VERTEX'); g(8, layer); g(10, num(p.x)); g(20, num(p.y)); g(30, '0.0');
    });
    g(0, 'SEQEND'); g(8, layer);

    pts.forEach((p, i) => {
      g(0, 'POINT'); g(8, 'VERTICES'); g(10, num(p.x)); g(20, num(p.y)); g(30, num(p.z));
      text('VERTICES', p.x + h, p.y + h, `V${i + 1}`);
    });

    stats.segments.forEach((s, i) => {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      let ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      if (ang > 90) ang -= 180;
      if (ang <= -90) ang += 180;
      const off = ((ang + 90) * Math.PI) / 180;
      text(
        'MEDIDAS',
        (a.x + b.x) / 2 + Math.cos(off) * h,
        (a.y + b.y) / 2 + Math.sin(off) * h,
        `${formatNumber(s.horizontalDistanceM)} m`,
        h * 0.8,
        ang
      );
    });

    if (closed) {
      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      text(layer, cx, cy + h, f.name, h * 1.2);
      text(layer, cx, cy - h, `${formatNumber(stats.area2DM2)} m²`, h * 1.2);
    }
  });
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

/** O DXF R12 usa Windows-1252; para português os códigos coincidem com Latin-1 */
export function toLatin1(text: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    bytes[i] = c < 256 ? c : 63;
  }
  return bytes;
}

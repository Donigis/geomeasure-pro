import type { GeometryFeature } from '../types/gis';
import { analyzeFeature, formatNumber, latLngToUtm, utmZoneOf } from './geodesy';

/** Minuta de memorial descritivo no formato usual de matrícula */
export function buildMemorial(feature: GeometryFeature): string {
  const { vertices, kind } = feature;
  if (kind !== 'polygon' || vertices.length < 3) return '';
  const stats = analyzeFeature(feature);
  const zone = utmZoneOf(vertices[0].lng);
  const hem = vertices[0].lat >= 0 ? 'N' : 'S';
  const meridian = zone * 6 - 183;

  const coord = (i: number) => {
    const u = latLngToUtm(vertices[i].lat, vertices[i].lng, zone);
    return `N ${formatNumber(u.northing, 2)} m e E ${formatNumber(u.easting, 2)} m`;
  };

  const sides = stats.segments.map((s, i) => {
    const last = i === stats.segments.length - 1;
    const neighbor = vertices[i].neighbor?.trim();
    return (
      `deste, segue${neighbor ? ` confrontando com ${neighbor},` : ''} com azimute de ${s.azimuthDms}` +
      ` e distância de ${formatNumber(s.horizontalDistanceM)} m até o vértice ${s.toLabel}` +
      (last ? ', ponto inicial da descrição deste perímetro' : `, de coordenadas ${coord(i + 1)}`)
    );
  });

  return [
    `Imóvel: ${feature.name}`,
    `Área: ${formatNumber(stats.area2DM2)} m² (${formatNumber(stats.hectares, 4)} ha)`,
    `Perímetro: ${formatNumber(stats.perimeterM)} m`,
    '',
    `Inicia-se a descrição deste perímetro no vértice V1, de coordenadas ${coord(0)}; ${sides.join('; ')}.`,
    '',
    `Coordenadas no Sistema UTM, fuso ${zone}${hem}, Meridiano Central ${Math.abs(meridian)}° ${
      meridian < 0 ? 'W' : 'E'
    }, datum SIRGAS 2000. Azimutes geodésicos (Norte verdadeiro), distâncias e área calculadas sobre o elipsoide GRS80, sem redução ao plano UTM.`,
  ].join('\n');
}

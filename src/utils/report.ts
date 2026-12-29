import type { AppMode, GeoProject } from '../types/gis';
import { REPORT_SOURCE, loadTile, projectPx } from '../services/tiles';
import { googleMapsLink } from '../services/search';
import { buildSegmentLabels, isClosed } from '../components/map/mapShared';
import {
  analyzeFeature,
  computeProjectNetArea,
  formatArea,
  formatDistance,
  formatNumber,
  latLngToUtm,
  utmZoneOf,
} from './geodesy';
import { TECHNICAL_DISCLAIMER, downloadBlob, sanitizeFilename } from './fileFormats';
import { buildMemorial } from './memorial';

const FONT = 'system-ui, "Segoe UI", Arial, sans-serif';

/** Desenha o croqui (satélite + medidas) direto em um canvas, sem depender da tela */
export async function renderSketch(
  project: GeoProject,
  width = 1600,
  height = 1000
): Promise<HTMLCanvasElement> {
  const feats = project.features.filter((f) => f.visible && f.vertices.length > 0);
  const points = feats.flatMap((f) => f.vertices);
  if (points.length < 2) throw new Error('Marque pelo menos dois pontos antes de gerar o arquivo.');

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, width, height);

  // Escala que encaixa o terreno com folga para as etiquetas
  const p0 = points.map((p) => projectPx(p.lat, p.lng, 0));
  const xs = p0.map((p) => p.x);
  const ys = p0.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(
    (width - 420) / Math.max(maxX - minX, 1e-9),
    (height - 260) / Math.max(maxY - minY, 1e-9),
    2 ** 22.5
  );
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const toCanvas = (lat: number, lng: number) => {
    const p = projectPx(lat, lng, 0);
    return { x: (p.x - cx) * scale + width / 2, y: (p.y - cy) * scale + height / 2 };
  };

  // Fundo de satélite
  const z = Math.max(0, Math.min(REPORT_SOURCE.maxNativeZoom, Math.ceil(Math.log2(scale))));
  const tile = (256 * scale) / 2 ** z;
  const world0 = { x: width / 2 - cx * scale, y: height / 2 - cy * scale };
  const jobs: Promise<void>[] = [];
  for (let tx = Math.floor(-world0.x / tile); tx * tile + world0.x < width; tx++) {
    for (let ty = Math.floor(-world0.y / tile); ty * tile + world0.y < height; ty++) {
      jobs.push(
        loadTile(REPORT_SOURCE, z, tx, ty).then((t) => {
          if (!t) return;
          const x = tx * tile + world0.x;
          const y = ty * tile + world0.y;
          ctx.drawImage(t.img, t.sx, t.sy, t.size, t.size, x, y, tile + 0.6, tile + 0.6);
        })
      );
    }
  }
  await Promise.all(jobs);

  for (const f of feats) {
    const pts = f.vertices.map((v) => toCanvas(v.lat, v.lng));
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (isClosed(f)) {
      ctx.closePath();
      ctx.globalAlpha = f.operation === 'subtract' ? 0.35 : 0.2;
      ctx.fillStyle = f.color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.strokeStyle = f.color;
    ctx.lineWidth = 5;
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tag = (x: number, y: number, text: string, size: number) => {
    ctx.font = `600 ${size}px ${FONT}`;
    const w = ctx.measureText(text).width + size * 0.8;
    ctx.fillStyle = 'rgba(2,6,23,0.86)';
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - size * 0.8, w, size * 1.6, 6);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x, y + 1);
  };

  for (const f of feats) {
    buildSegmentLabels(f, 34).forEach((s) => {
      if (s.px0 * scale < 50) return;
      const p = toCanvas(s.lat, s.lng);
      tag(p.x + s.dx * 1.4, p.y + s.dy, s.text, 24);
    });
    f.vertices.forEach((v, i) => {
      const p = toCanvas(v.lat, v.lng);
      const many = f.vertices.length > 40;
      ctx.beginPath();
      ctx.arc(p.x, p.y, many ? 5 : 16, 0, Math.PI * 2);
      ctx.fillStyle = f.color;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#020617';
      ctx.stroke();
      if (many) return;
      ctx.fillStyle = '#020617';
      ctx.font = `700 17px ${FONT}`;
      ctx.fillText(String(i + 1), p.x, p.y + 1);
    });
  }

  // Norte
  ctx.save();
  ctx.translate(width - 60, 70);
  ctx.beginPath();
  ctx.arc(0, 0, 42, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(2,6,23,0.8)';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -30);
  ctx.lineTo(13, 8);
  ctx.lineTo(0, 0);
  ctx.lineTo(-13, 8);
  ctx.closePath();
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.font = `700 20px ${FONT}`;
  ctx.fillText('N', 0, 24);
  ctx.restore();

  // Escala gráfica
  const lat = (Math.max(...points.map((p) => p.lat)) + Math.min(...points.map((p) => p.lat))) / 2;
  const mPerPx = (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / (256 * scale);
  const rough = mPerPx * 260;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const bar = [5, 2, 1].map((m) => m * pow).find((m) => m <= rough) ?? pow;
  const barPx = bar / mPerPx;
  ctx.fillStyle = 'rgba(2,6,23,0.8)';
  ctx.fillRect(24, height - 78, barPx + 32, 54);
  ctx.fillStyle = '#fff';
  ctx.fillRect(40, height - 42, barPx, 6);
  ctx.font = `600 20px ${FONT}`;
  ctx.fillText(bar >= 1000 ? `${bar / 1000} km` : `${bar} m`, 40 + barPx / 2, height - 58);

  ctx.font = `400 15px ${FONT}`;
  ctx.textAlign = 'right';
  const credit = REPORT_SOURCE.attribution;
  const cw = ctx.measureText(credit).width;
  ctx.fillStyle = 'rgba(2,6,23,0.7)';
  ctx.fillRect(width - cw - 20, height - 28, cw + 20, 28);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(credit, width - 10, height - 13);
  return canvas;
}

/** Imagem com o croqui e um rodapé com os números principais (boa para WhatsApp) */
export async function buildSummaryImage(project: GeoProject): Promise<Blob> {
  const sketch = await renderSketch(project);
  const footer = 190;
  const canvas = document.createElement('canvas');
  canvas.width = sketch.width;
  canvas.height = sketch.height + footer;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(sketch, 0, 0);

  const net = computeProjectNetArea(project.features);
  const y = sketch.height;
  ctx.fillStyle = '#fff';
  ctx.font = `600 32px ${FONT}`;
  ctx.fillText(project.name, 40, y + 52, 1500);
  ctx.fillStyle = '#34d399';
  ctx.font = `700 46px ${FONT}`;
  ctx.fillText(
    net.netAreaM2 > 0
      ? `Área: ${formatArea(net.netAreaM2)}   Perímetro: ${formatDistance(net.perimeterM)}`
      : `Distância: ${formatDistance(net.totalLinearM)}`,
    40,
    y + 112,
    1500
  );
  ctx.fillStyle = '#94a3b8';
  ctx.font = `400 22px ${FONT}`;
  ctx.fillText(
    'Medida aproximada feita sobre imagem de satélite. Não substitui levantamento topográfico.',
    40,
    y + 158,
    1500
  );
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao gerar a imagem.'))), 'image/png')
  );
}

export async function exportImage(project: GeoProject): Promise<void> {
  downloadBlob(await buildSummaryImage(project), `${sanitizeFilename(project.name)}.png`);
}

/** Texto curto para enviar por mensagem */
export function buildShareText(project: GeoProject): string {
  const net = computeProjectNetArea(project.features);
  const first = project.features.find((f) => f.vertices.length)?.vertices[0];
  return [
    `*${project.name}*`,
    net.netAreaM2 > 0 ? `Área: ${formatArea(net.netAreaM2)} (${formatNumber(net.netAreaM2 / 10_000, 4)} ha)` : '',
    net.perimeterM > 0 ? `Perímetro: ${formatDistance(net.perimeterM)}` : '',
    net.totalLinearM > 0 ? `Distância medida: ${formatDistance(net.totalLinearM)}` : '',
    first ? `Local: ${googleMapsLink(first.lat, first.lng)}` : '',
    'Medida aproximada por imagem de satélite.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Gera o PDF: resumo de uma página no modo simples; laudo com tabelas no profissional */
export async function buildPdf(project: GeoProject, mode: AppMode) {
  const [{ jsPDF }, sketch] = await Promise.all([import('jspdf'), renderSketch(project)]);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const net = computeProjectNetArea(project.features);
  const [left, right, bottom] = [14, 196, 268];
  let y = 18;

  const space = (needed: number) => {
    if (y + needed <= bottom) return;
    pdf.addPage();
    y = 18;
  };
  const heading = (text: string) => {
    space(16);
    y += 3;
    pdf.setFont('helvetica', 'bold').setFontSize(12).setTextColor(15, 23, 42);
    pdf.text(text, left, y);
    y += 6;
  };
  const paragraph = (text: string, size = 10) => {
    pdf.setFont('helvetica', 'normal').setFontSize(size).setTextColor(40);
    for (const line of pdf.splitTextToSize(text, right - left) as string[]) {
      space(5);
      pdf.text(line, left, y);
      y += size * 0.45;
    }
    y += 1.5;
  };
  const table = (headers: string[], widths: number[], rows: string[][], size = 8) => {
    const drawHeader = () => {
      pdf.setFillColor(226, 232, 240);
      pdf.rect(left, y - 4, right - left, 6, 'F');
      pdf.setFont('helvetica', 'bold').setFontSize(size).setTextColor(15, 23, 42);
      let x = left + 1.5;
      headers.forEach((h, i) => {
        pdf.text(h, x, y);
        x += widths[i];
      });
      y += 6;
      pdf.setFont('helvetica', 'normal');
    };
    space(14);
    drawHeader();
    rows.forEach((row) => {
      if (y + 5 > bottom) {
        pdf.addPage();
        y = 18;
        drawHeader();
      }
      let x = left + 1.5;
      row.forEach((cell, i) => {
        const fitted = (pdf.splitTextToSize(cell, widths[i] - 1.5) as string[])[0] ?? '';
        pdf.text(fitted, x, y);
        x += widths[i];
      });
      pdf.setDrawColor(226, 232, 240);
      pdf.line(left, y + 1.6, right, y + 1.6);
      y += 5.2;
    });
    y += 2;
  };

  pdf.setFont('helvetica', 'bold').setFontSize(17).setTextColor(15, 23, 42);
  for (const line of (pdf.splitTextToSize(project.name, right - left) as string[]).slice(0, 2)) {
    pdf.text(line, left, y);
    y += 7;
  }
  pdf.setFont('helvetica', 'normal').setFontSize(9).setTextColor(100);
  pdf.text(`Pasta/Cliente: ${project.folder}   Data: ${new Date().toLocaleDateString('pt-BR')}`, left, y);
  y += 5;

  const imgH = ((right - left) * sketch.height) / sketch.width;
  pdf.addImage(sketch.toDataURL('image/jpeg', 0.88), 'JPEG', left, y, right - left, imgH);
  y += imgH + 6;

  heading('Resultado');
  if (net.grossAreaM2 > 0) {
    paragraph(
      `Área${net.deductedAreaM2 > 0 ? ' líquida' : ''}: ${formatArea(net.netAreaM2)} (${formatNumber(net.netAreaM2 / 10_000, 4)} ha)`,
      12
    );
    if (net.deductedAreaM2 > 0) {
      paragraph(`Área total ${formatArea(net.grossAreaM2)} menos descontos de ${formatArea(net.deductedAreaM2)}.`);
    }
    if (net.areaMarginM2 > 0) {
      paragraph(
        `Margem estimada: ± ${formatArea(net.areaMarginM2)}, pelo erro típico ao marcar os cantos na imagem ou pelo GPS. Não inclui deslocamento da própria imagem.`
      );
    }
    paragraph(`Perímetro: ${formatDistance(net.perimeterM)}`);
    if (net.netAreaM2 >= 5000) {
      const a = net.netAreaM2;
      paragraph(
        `Alqueires: paulista ${formatNumber(a / 24_200, 4)}; mineiro/goiano ${formatNumber(a / 48_400, 4)}; baiano ${formatNumber(a / 96_800, 4)}; do Norte ${formatNumber(a / 27_225, 4)}.`
      );
    }
    if (project.referenceAreaM2) {
      const diff = net.netAreaM2 - project.referenceAreaM2;
      paragraph(
        `Área informada no documento: ${formatArea(project.referenceAreaM2)}. Diferença: ${diff >= 0 ? '+' : '-'}${formatArea(Math.abs(diff))} (${formatNumber((Math.abs(diff) / project.referenceAreaM2) * 100, 1)}%).`
      );
    }
  }
  if (net.totalLinearM > 0) paragraph(`Distâncias medidas: ${formatDistance(net.totalLinearM)}`);
  if (project.notes.trim()) {
    heading('Anotações');
    paragraph(project.notes.trim());
  }

  for (const f of project.features) {
    if (!f.visible || f.vertices.length < 2) continue;
    const stats = analyzeFeature(f);
    if (mode === 'simple') {
      heading(`Medidas dos lados: ${f.name}`);
      table(
        ['Lado', 'Do canto', 'Ao canto', 'Medida'],
        [30, 40, 40, 72],
        stats.segments.map((s, i) => [
          String(i + 1),
          s.fromLabel.slice(1),
          s.toLabel.slice(1),
          formatDistance(s.horizontalDistanceM),
        ]),
        9
      );
      continue;
    }

    const zone = utmZoneOf(f.vertices[0].lng);
    heading(`Vértices: ${f.name} (SIRGAS 2000 / UTM ${zone}${f.vertices[0].lat >= 0 ? 'N' : 'S'})`);
    table(
      ['Vértice', 'Este (m)', 'Norte (m)', 'Latitude', 'Longitude', 'Altitude (m)'],
      [18, 32, 36, 32, 34, 30],
      f.vertices.map((v, i) => {
        const u = latLngToUtm(v.lat, v.lng, zone);
        return [
          `V${i + 1}`,
          formatNumber(u.easting, 2),
          formatNumber(u.northing, 2),
          v.lat.toFixed(7),
          v.lng.toFixed(7),
          v.elevation !== undefined ? formatNumber(v.elevation, 1) : '-',
        ];
      })
    );
    heading(`Lados: ${f.name}`);
    table(
      ['Lado', 'Distância (m)', 'Azimute', 'Desnível (m)', 'Decliv.', 'Confrontante'],
      [22, 27, 32, 24, 18, 59],
      stats.segments.map((s, i) => [
        `${s.fromLabel} - ${s.toLabel}`,
        formatNumber(s.horizontalDistanceM),
        s.azimuthDms,
        s.elevationDiffM !== undefined ? formatNumber(s.elevationDiffM, 1) : '-',
        s.slopePercent !== undefined ? `${formatNumber(s.slopePercent, 1)}%` : '-',
        f.vertices[i].neighbor || '-',
      ])
    );
    if (stats.area3DM2) {
      paragraph(
        `Área plana: ${formatArea(stats.area2DM2)}. Superfície inclinada aproximada: ${formatArea(stats.area3DM2)}.`
      );
    }
    const memorial = f.operation === 'add' ? buildMemorial(f) : '';
    if (memorial) {
      heading(`Memorial descritivo (minuta): ${f.name}`);
      memorial.split('\n').forEach((line) => (line ? paragraph(line, 9) : (y += 1)));
    }
  }

  if (mode === 'surveyor') {
    space(26);
    y += 18;
    pdf.setDrawColor(100).line(left, y, left + 95, y);
    y += 5;
    paragraph('Responsável técnico (nome, CREA/CAU/CFT e ART/RRT/TRT)', 9);
  }

  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setFont('helvetica', 'normal').setFontSize(7).setTextColor(110);
    pdf.text(TECHNICAL_DISCLAIMER, left, 280, { maxWidth: right - left });
    pdf.text(`${i} / ${pages}`, right, 292, { align: 'right' });
  }
  return pdf;
}

export async function exportPdf(project: GeoProject, mode: AppMode): Promise<void> {
  const pdf = await buildPdf(project, mode);
  downloadBlob(pdf.output('blob'), `${sanitizeFilename(project.name)}.pdf`);
}

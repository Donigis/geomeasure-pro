import { openDB, type DBSchema } from 'idb';
import type { GeoProject } from '../types/gis';
import { createId } from '../utils/geodesy';

interface GeoMeasureDB extends DBSchema {
  projects: {
    key: string;
    value: GeoProject;
    indexes: { 'by-updated': number };
  };
}

const DB_NAME = 'geomeasure-pro-db';
const DB_VERSION = 1;

function getDb() {
  return openDB<GeoMeasureDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('projects')) {
        const store = db.createObjectStore('projects', { keyPath: 'id' });
        store.createIndex('by-updated', 'updatedAt');
      }
    },
  });
}

export function createProject(name = 'Meu terreno', folder = 'Geral'): GeoProject {
  return {
    id: createId('proj'),
    name,
    folder,
    notes: '',
    updatedAt: Date.now(),
    features: [
      {
        id: createId('feat'),
        name: 'Terreno',
        kind: 'polygon',
        operation: 'add',
        color: '#00FF88',
        vertices: [],
        visible: true,
      },
    ],
  };
}

/** Exemplo de demonstração, aberto apenas quando o usuário pede */
export function createSampleProject(): GeoProject {
  const base = createProject('Exemplo: Parque Trianon', 'Exemplos');
  const vertices = (prefix: string, coords: [number, number][]) =>
    coords.map(([lat, lng], i) => ({ id: `${prefix}${i + 1}`, lat, lng, source: 'map' as const }));
  return {
    ...base,
    notes: 'Projeto de exemplo. Arraste os cantos para ver as medidas mudarem.',
    features: [
      {
        ...base.features[0],
        name: 'Quadra do parque',
        vertices: vertices('v', [
          [-23.561175, -46.657251],
          [-23.562256, -46.655964],
          [-23.563407, -46.657144],
          [-23.562325, -46.658614],
        ]),
      },
    ],
  };
}

export async function listProjects(): Promise<GeoProject[]> {
  const db = await getDb();
  return (await db.getAllFromIndex('projects', 'by-updated')).reverse();
}

export async function saveProject(project: GeoProject): Promise<void> {
  const db = await getDb();
  await db.put('projects', project);
}

export async function deleteProject(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('projects', id);
}

/** Cópia de segurança de todos os projetos em um único arquivo */
export function serializeBackup(projects: GeoProject[]): string {
  return JSON.stringify({ app: 'geo-measure-pro', version: 1, projects }, null, 2);
}

export function parseBackup(text: string): GeoProject[] {
  let data: { app?: string; projects?: GeoProject[] };
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Este arquivo não é uma cópia de segurança do GeoMeasure.');
  }
  const valid =
    data?.app === 'geo-measure-pro' &&
    Array.isArray(data.projects) &&
    data.projects.every(
      (p) =>
        typeof p?.id === 'string' &&
        typeof p.name === 'string' &&
        Array.isArray(p.features) &&
        p.features.every(
          (f) =>
            typeof f?.id === 'string' &&
            Array.isArray(f.vertices) &&
            f.vertices.every((v) => Number.isFinite(v?.lat) && Number.isFinite(v?.lng))
        )
    );
  if (!valid) throw new Error('Este arquivo não é uma cópia de segurança do GeoMeasure.');
  return data.projects!.map((p) => ({ ...p, notes: p.notes ?? '', folder: p.folder ?? 'Geral' }));
}

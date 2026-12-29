import React, { useState } from 'react';
import { Folder, Plus, Trash2, X } from 'lucide-react';
import type { GeoProject } from '../types/gis';
import { computeProjectNetArea, formatArea } from '../utils/geodesy';

interface ProjectDrawerProps {
  open: boolean;
  project: GeoProject;
  projects: GeoProject[];
  onClose: () => void;
  onSelect: (project: GeoProject) => void;
  onCreate: (name: string, folder: string) => void;
  onRename: (changes: { name?: string; folder?: string }) => void;
  onDelete: (project: GeoProject) => void;
}

const field = 'w-full rounded-lg bg-slate-900 border border-white/20 px-3 py-2 text-sm';

export const ProjectDrawer: React.FC<ProjectDrawerProps> = ({
  open,
  project,
  projects,
  onClose,
  onSelect,
  onCreate,
  onRename,
  onDelete,
}) => {
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');

  if (!open) return null;

  const grouped = new Map<string, GeoProject[]>();
  projects.forEach((p) => {
    const key = p.folder || 'Geral';
    grouped.set(key, [...(grouped.get(key) ?? []), p]);
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onCreate(name.trim(), folder.trim() || 'Geral');
    setName('');
    setFolder('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Projetos salvos"
        onClick={(e) => e.stopPropagation()}
        className="w-[340px] max-w-[90vw] bg-slate-950 border-r border-white/15 text-white p-4 flex flex-col h-full overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-3">
          <h2 className="font-bold">Meus terrenos</h2>
          <button onClick={onClose} aria-label="Fechar" className="p-1.5 text-slate-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <section key={project.id} className="space-y-2 pb-4 border-b border-white/10">
          <label className="block text-xs text-slate-300">
            Nome do projeto aberto
            <input
              defaultValue={project.name}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v) onRename({ name: v });
                else e.target.value = project.name;
              }}
              className={`${field} mt-1`}
            />
          </label>
          <label className="block text-xs text-slate-300">
            Pasta ou cliente
            <input
              defaultValue={project.folder}
              onBlur={(e) => onRename({ folder: e.target.value.trim() || 'Geral' })}
              className={`${field} mt-1`}
            />
          </label>
        </section>

        <form onSubmit={handleCreate} className="py-4 space-y-2 border-b border-white/10">
          <h3 className="text-sm font-semibold">Novo terreno</h3>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Nome do novo terreno"
            placeholder="Nome do terreno"
            className={field}
          />
          <input
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            aria-label="Pasta ou cliente do novo terreno"
            placeholder="Pasta ou cliente (opcional)"
            className={field}
          />
          <button
            type="submit"
            disabled={!name.trim()}
            className="w-full flex items-center justify-center gap-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold py-2 text-sm hover:bg-emerald-400 disabled:opacity-40"
          >
            <Plus className="w-4 h-4" /> Criar terreno
          </button>
        </form>

        <div className="py-4 space-y-4">
          {[...grouped].map(([folderName, items]) => (
            <div key={folderName} className="space-y-1.5">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <Folder className="w-3.5 h-3.5 text-amber-400" />
                {folderName}
              </h3>
              {items.map((proj) => {
                const net = computeProjectNetArea(proj.features);
                return (
                  <div
                    key={proj.id}
                    className={`flex items-center rounded-lg border ${
                      proj.id === project.id
                        ? 'bg-emerald-500/20 border-emerald-400/50'
                        : 'bg-white/5 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <button
                      onClick={() => {
                        onSelect(proj);
                        onClose();
                      }}
                      className="flex-1 min-w-0 text-left px-3 py-2"
                    >
                      <span className="block text-sm font-medium truncate">{proj.name}</span>
                      <span className="block text-xs text-slate-300">
                        {net.netAreaM2 > 0 ? formatArea(net.netAreaM2) : 'Ainda não medido'}
                      </span>
                    </button>
                    <button
                      onClick={() => onDelete(proj)}
                      aria-label={`Excluir ${proj.name}`}
                      className="p-3 text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

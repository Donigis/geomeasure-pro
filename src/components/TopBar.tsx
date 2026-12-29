import React, { useState } from 'react';
import {
  Compass,
  FolderOpen,
  Grid,
  Layers,
  Loader2,
  LocateFixed,
  Redo2,
  Search,
  Settings,
  Undo2,
  X,
} from 'lucide-react';
import type { AppMode, MapLayerType } from '../types/gis';
import type { PlaceResult } from '../services/search';

interface TopBarProps {
  mode: AppMode;
  onModeChange: (m: AppMode) => void;
  layerType: MapLayerType;
  onLayerChange: (l: MapLayerType) => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  canRotate: boolean;
  northLocked: boolean;
  onToggleNorthLock: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onLocateMe: () => void;
  /** Devolve opções para o usuário escolher; lista vazia quando já foi direto ao local */
  onSearch: (query: string) => Promise<PlaceResult[]>;
  onPickPlace: (place: PlaceResult) => void;
  searchInputRef: React.RefObject<HTMLInputElement>;
  onOpenProjects: () => void;
  onOpenSettings: () => void;
  projectName: string;
}

const LAYERS: { id: MapLayerType; label: string }[] = [
  { id: 'hybrid', label: 'Satélite' },
  { id: 'terrain', label: 'Relevo' },
  { id: 'roadmap', label: 'Ruas' },
];

const box = 'pointer-events-auto rounded-xl bg-slate-950/90 border border-white/15 shadow-lg';

export const TopBar: React.FC<TopBarProps> = ({
  mode,
  onModeChange,
  layerType,
  onLayerChange,
  showGrid,
  onToggleGrid,
  canRotate,
  northLocked,
  onToggleNorthLock,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onLocateMe,
  onSearch,
  onPickPlace,
  searchInputRef,
  onOpenProjects,
  onOpenSettings,
  projectName,
}) => {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [busy, setBusy] = useState(false);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!search.trim() || busy) return;
    setBusy(true);
    setResults([]);
    try {
      setResults(await onSearch(search));
    } finally {
      setBusy(false);
    }
  };

  const layer = LAYERS.findIndex((l) => l.id === layerType);
  const next = LAYERS[(layer + 1) % LAYERS.length];

  return (
    <header className="pointer-events-none fixed top-0 inset-x-0 z-40 p-2 md:p-3 text-white">
      <div className="flex flex-wrap items-start gap-2">
        <button
          onClick={onOpenProjects}
          aria-label={`Projetos salvos. Aberto: ${projectName}`}
          className={`${box} order-1 flex items-center gap-2 px-3 h-11 text-sm font-medium hover:bg-slate-900`}
        >
          <FolderOpen className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="hidden md:inline max-w-[140px] truncate">{projectName}</span>
        </button>

        <div className="pointer-events-auto order-2 md:order-3 relative flex-1 min-w-0 basis-[calc(100%-7.5rem)] md:basis-0 md:max-w-md">
          <form
            onSubmit={handleSearch}
            role="search"
            className={`${box} flex items-center h-11 pl-3 pr-1`}
          >
            <button type="submit" aria-label="Buscar" className="mr-2 shrink-0 text-slate-300">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            </button>
            <input
              ref={searchInputRef}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setResults([]);
              }}
              enterKeyHint="search"
              aria-label="Buscar endereço, CEP, coordenadas ou link do Google Maps"
              placeholder="Endereço, CEP ou link do Google Maps"
              className="w-full min-w-0 h-9 bg-transparent text-base md:text-sm placeholder-slate-400 focus-visible:outline-none"
            />
            {search && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => {
                  setSearch('');
                  setResults([]);
                }}
                className="p-2 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onLocateMe}
              title="Ir para onde estou"
              aria-label="Ir para onde estou"
              className="p-2 rounded-lg text-emerald-400 hover:bg-white/10"
            >
              <LocateFixed className="w-5 h-5" />
            </button>
          </form>
          {results.length > 0 && (
            <ul className="absolute top-12 inset-x-0 rounded-xl bg-slate-950 border border-white/20 shadow-2xl overflow-hidden">
              {results.map((r, i) => (
                <li key={i} className="border-b border-white/10 last:border-0">
                  <button
                    onClick={() => {
                      onPickPlace(r);
                      setResults([]);
                    }}
                    className="w-full text-left px-3 py-2.5 text-sm hover:bg-white/10"
                  >
                    {r.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button
          onClick={onOpenSettings}
          title="Configurações e ajuda"
          aria-label="Configurações e ajuda"
          className={`${box} order-3 md:order-5 w-11 h-11 flex items-center justify-center hover:bg-slate-900`}
        >
          <Settings className="w-5 h-5" />
        </button>

        <div className={`${box} order-4 md:order-2 flex p-1 h-11`} role="group" aria-label="Modo de uso">
          {(
            [
              ['simple', 'Simples', 'bg-emerald-500'],
              ['surveyor', 'Profissional', 'bg-sky-400'],
            ] as const
          ).map(([id, label, color]) => (
            <button
              key={id}
              onClick={() => onModeChange(id)}
              aria-pressed={mode === id}
              className={`px-3 rounded-lg text-xs font-semibold transition ${
                mode === id ? `${color} text-slate-950` : 'text-slate-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={`${box} order-5 md:order-4 flex items-center gap-0.5 p-1 h-11 ml-auto md:ml-0`}>
          <button
            onClick={onUndo}
            disabled={!canUndo}
            title="Desfazer (Ctrl+Z)"
            aria-label="Desfazer"
            className="p-2 rounded-lg hover:bg-white/10 disabled:opacity-30"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title="Refazer (Ctrl+Y)"
            aria-label="Refazer"
            className="p-2 rounded-lg hover:bg-white/10 disabled:opacity-30"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => onLayerChange(next.id)}
            title={`Trocar para ${next.label}`}
            className="flex items-center gap-1.5 px-2 h-full rounded-lg text-xs font-medium hover:bg-white/10"
          >
            <Layers className="w-4 h-4 text-amber-400" />
            {LAYERS[layer].label}
          </button>
          {mode === 'surveyor' && (
            <button
              onClick={onToggleGrid}
              title="Malha de coordenadas UTM"
              aria-label="Malha de coordenadas UTM"
              aria-pressed={showGrid}
              className={`p-2 rounded-lg ${showGrid ? 'bg-sky-500/30 text-sky-300' : 'hover:bg-white/10'}`}
            >
              <Grid className="w-4 h-4" />
            </button>
          )}
          {canRotate && (
            <button
              onClick={onToggleNorthLock}
              title={northLocked ? 'Norte fixo para cima' : 'Rotação livre'}
              aria-label="Fixar o Norte para cima"
              aria-pressed={northLocked}
              className={`p-2 rounded-lg ${northLocked ? 'bg-emerald-500/30 text-emerald-300' : 'hover:bg-white/10'}`}
            >
              <Compass className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};

import React from 'react';
import { Home, LocateFixed, Ruler, Search } from 'lucide-react';
import type { AppMode } from '../types/gis';
import { Dialog } from './Dialog';

interface WelcomeDialogProps {
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
  onSearch: () => void;
  onUseGps: () => void;
  onOpenSample: () => void;
  onClose: () => void;
}

const MODES = [
  {
    id: 'simple' as const,
    icon: Home,
    title: 'Quero medir meu terreno',
    text: 'Só o essencial: área, lados e perímetro.',
  },
  {
    id: 'surveyor' as const,
    icon: Ruler,
    title: 'Sou profissional',
    text: 'UTM, azimutes, memorial, relevo e arquivos para CAD.',
  },
];

const STEPS = [
  'Ache o terreno pelo endereço, CEP, link do Google Maps ou GPS.',
  'Aperte "Começar a medir" e toque em cada canto do terreno, dando a volta nele.',
  'Aperte "Concluir". A área e o tamanho de cada lado aparecem na hora.',
];

export const WelcomeDialog: React.FC<WelcomeDialogProps> = ({
  mode,
  onModeChange,
  onSearch,
  onUseGps,
  onOpenSample,
  onClose,
}) => (
  <Dialog title="Como você quer usar o GeoMeasure?" onClose={onClose}>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {MODES.map(({ id, icon: Icon, title, text }) => (
        <button
          key={id}
          onClick={() => onModeChange(id)}
          aria-pressed={mode === id}
          className={`text-left rounded-xl border p-3 transition ${
            mode === id
              ? 'border-emerald-400 bg-emerald-500/15'
              : 'border-white/15 bg-white/5 hover:bg-white/10'
          }`}
        >
          <Icon className="w-5 h-5 text-emerald-400 mb-1.5" />
          <div className="font-semibold text-sm">{title}</div>
          <div className="text-xs text-slate-300 mt-0.5">{text}</div>
        </button>
      ))}
    </div>

    <h3 className="font-semibold text-sm mt-5 mb-2">Medir leva três passos</h3>
    <ol className="space-y-2 text-sm text-slate-200">
      {STEPS.map((s, i) => (
        <li key={i} className="flex gap-2.5">
          <span className="shrink-0 w-6 h-6 rounded-full bg-emerald-500 text-slate-950 font-bold text-xs flex items-center justify-center">
            {i + 1}
          </span>
          <span className="pt-0.5">{s}</span>
        </li>
      ))}
    </ol>

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-5">
      <button
        onClick={onSearch}
        className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold py-3 text-sm hover:bg-emerald-400"
      >
        <Search className="w-4 h-4" /> Buscar meu terreno
      </button>
      <button
        onClick={onUseGps}
        className="flex items-center justify-center gap-2 rounded-xl bg-white/10 font-semibold py-3 text-sm hover:bg-white/20"
      >
        <LocateFixed className="w-4 h-4" /> Estou no terreno agora
      </button>
    </div>
    <button
      onClick={onOpenSample}
      className="w-full mt-3 py-1 text-sm text-sky-300 hover:underline"
    >
      Ver um exemplo pronto
    </button>
  </Dialog>
);

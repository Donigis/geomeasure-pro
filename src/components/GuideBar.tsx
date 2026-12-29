import React from 'react';
import { Check, MapPin, Trash2, Undo2, X } from 'lucide-react';
import type { GeometryFeature } from '../types/gis';

interface GuideBarProps {
  feature: GeometryFeature | undefined;
  drawing: boolean;
  crosshairEnabled: boolean;
  isWalking: boolean;
  zoom: number;
  selected: { index: number; vertexId: string } | null;
  onStart: () => void;
  onFinish: () => void;
  onFixPoint: () => void;
  onUndo: () => void;
  onDeleteSelected: () => void;
  onClearSelection: () => void;
}

const primary =
  'flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-slate-950 font-bold px-4 py-2.5 text-sm hover:bg-emerald-400 disabled:opacity-40';
const secondary =
  'flex items-center justify-center gap-1.5 rounded-xl bg-white/10 px-3 py-2.5 text-sm font-medium hover:bg-white/20';

/** Barra que diz ao usuário qual é o próximo passo e traz o botão correspondente */
export const GuideBar: React.FC<GuideBarProps> = ({
  feature,
  drawing,
  crosshairEnabled,
  isWalking,
  zoom,
  selected,
  onStart,
  onFinish,
  onFixPoint,
  onUndo,
  onDeleteSelected,
  onClearSelection,
}) => {
  if (!feature) return null;
  const count = feature.vertices.length;
  const isArea = feature.kind === 'polygon';
  const min = isArea ? 3 : 2;
  const what = isArea ? 'canto' : 'ponto';

  let message: string;
  let actions: React.ReactNode;

  if (selected) {
    message = `${isArea ? 'Canto' : 'Ponto'} ${selected.index + 1} selecionado. Arraste no mapa para ajustar.`;
    actions = (
      <>
        <button onClick={onDeleteSelected} className={`${secondary} text-rose-300`}>
          <Trash2 className="w-4 h-4" /> Remover
        </button>
        <button onClick={onClearSelection} className={secondary}>
          <X className="w-4 h-4" /> Fechar
        </button>
      </>
    );
  } else if (drawing) {
    if (isWalking) {
      message = `Ande pela divisa do terreno. ${count} pontos gravados.`;
    } else if (crosshairEnabled) {
      message = `Mova o mapa até o alvo ficar sobre o ${count + 1}º ${what}.`;
    } else if (count === 0) {
      message = `Toque no 1º ${what} ${isArea ? 'do terreno' : 'da distância'}.`;
    } else if (count < min) {
      message = `Agora toque no ${count + 1}º ${what}${isArea ? ', dando a volta no terreno' : ''}.`;
    } else {
      message = isArea
        ? `${count} cantos marcados. Toque no próximo ou aperte Concluir.`
        : `${count} pontos marcados. Continue ou aperte Concluir.`;
    }
    actions = (
      <>
        {crosshairEnabled && !isWalking && (
          <button onClick={onFixPoint} className={primary}>
            <MapPin className="w-4 h-4" /> Marcar aqui
          </button>
        )}
        {count > 0 && (
          <button onClick={onUndo} className={secondary}>
            <Undo2 className="w-4 h-4" /> Voltar
          </button>
        )}
        <button
          onClick={onFinish}
          className={count >= min && !(crosshairEnabled && !isWalking) ? primary : secondary}
        >
          <Check className="w-4 h-4" /> {count === 0 ? 'Cancelar' : 'Concluir'}
        </button>
      </>
    );
  } else if (count === 0) {
    message =
      zoom < 16
        ? 'Primeiro ache seu terreno: busque o endereço acima ou aproxime o mapa.'
        : 'Achou o terreno? Então vamos marcar os cantos.';
    actions = (
      <button onClick={onStart} className={primary}>
        <MapPin className="w-4 h-4" /> Começar a medir
      </button>
    );
  } else {
    return null;
  }

  return (
    <div className="fixed z-30 bottom-[84px] md:bottom-6 inset-x-2 md:left-[190px] md:right-[424px] flex justify-center pointer-events-none">
      <div className="pointer-events-auto max-w-xl rounded-2xl bg-slate-950/95 border border-emerald-400/40 shadow-2xl text-white p-3 flex flex-col lg:flex-row items-center gap-2.5 lg:gap-4">
        <p className="text-sm text-center lg:text-left" role="status">
          {message}
        </p>
        <div className="flex flex-wrap justify-center gap-2 shrink-0">{actions}</div>
      </div>
    </div>
  );
};

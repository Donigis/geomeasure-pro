import React from 'react';
import { Crosshair, Footprints, Navigation, Radio, Target, X } from 'lucide-react';
import type { AppMode, GpsSample, Vertex } from '../types/gis';
import { formatDistance, formatNumber } from '../utils/geodesy';
import { MAX_WALK_ACCURACY_M } from '../hooks/useFieldGps';

interface FieldToolsOverlayProps {
  mode: AppMode;
  crosshairEnabled: boolean;
  onToggleCrosshair: () => void;
  mapCenter: { lat: number; lng: number };
  gpsActive: boolean;
  currentGps: GpsSample | null;
  accuracyStatus: 'green' | 'yellow' | 'red' | 'none';
  heading: number | null;
  onEnableCompass: () => void;
  isWalking: boolean;
  onToggleWalking: () => void;
  isAveraging: boolean;
  averagingSecondsLeft: number;
  averagingSamplesCount: number;
  onStartAveraging: () => void;
  stakeoutVertex: { label: string; vertex: Vertex } | null;
  stakeoutGuidance: { distanceM: number; bearingDeg: number; relativeArrowDeg: number } | null;
  onClearStakeout: () => void;
}

const base =
  'rounded-xl border w-[60px] md:w-auto h-12 md:h-11 md:px-3 shadow-lg flex flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 text-[10px] md:text-xs font-semibold transition';
const idle = 'bg-slate-950/90 border-white/15 text-white hover:bg-slate-900';

export const FieldToolsOverlay: React.FC<FieldToolsOverlayProps> = ({
  mode,
  crosshairEnabled,
  onToggleCrosshair,
  mapCenter,
  gpsActive,
  currentGps,
  accuracyStatus,
  heading,
  onEnableCompass,
  isWalking,
  onToggleWalking,
  isAveraging,
  averagingSecondsLeft,
  averagingSamplesCount,
  onStartAveraging,
  stakeoutVertex,
  stakeoutGuidance,
  onClearStakeout,
}) => {
  const status = {
    green: { color: 'bg-emerald-500 text-slate-950', text: 'Boa precisão' },
    yellow: { color: 'bg-amber-400 text-slate-950', text: 'Precisão média' },
    red: { color: 'bg-rose-500 text-white', text: 'Precisão baixa' },
    none: { color: 'bg-slate-700 text-slate-200', text: 'Procurando sinal' },
  }[accuracyStatus];

  const weakWhileWalking =
    isWalking && (!currentGps || currentGps.accuracy > MAX_WALK_ACCURACY_M);

  return (
    <>
      {crosshairEnabled && (
        <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center">
          <div className="relative flex items-center justify-center w-24 h-24 rounded-full border-2 border-emerald-400">
            <div className="absolute w-full h-px bg-emerald-400" />
            <div className="absolute h-full w-px bg-emerald-400" />
            <div className="w-1.5 h-1.5 rounded-full bg-rose-500 ring-1 ring-white" />
          </div>
          {mode === 'surveyor' && (
            <span className="absolute mt-36 px-2 py-0.5 rounded bg-slate-950/90 text-[11px] font-mono text-emerald-300">
              {mapCenter.lat.toFixed(6)}, {mapCenter.lng.toFixed(6)}
            </span>
          )}
        </div>
      )}

      <div className="fixed left-2 md:left-3 top-[112px] md:top-20 z-30 flex flex-col gap-2 items-start">
        {gpsActive && (
          <div className="rounded-xl bg-slate-950/90 border border-white/15 p-2 text-white shadow-lg flex items-center gap-2">
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${status.color}`}>
              {currentGps ? `±${formatNumber(currentGps.accuracy, 0)} m` : 'GPS'}
            </span>
            <span className="text-[11px] text-slate-200">{status.text}</span>
          </div>
        )}

        <button
          onClick={onToggleCrosshair}
          aria-pressed={crosshairEnabled}
          aria-label="Mira para marcar com precisão"
          title="Mostra um alvo fixo no centro: mova o mapa embaixo dele para marcar com precisão"
          className={`${base} ${crosshairEnabled ? 'bg-emerald-500 border-emerald-300 text-slate-950' : idle}`}
        >
          <Crosshair className="w-4 h-4" />
          <span className="md:hidden">Mira</span>
          <span className="hidden md:inline">Mira de precisão</span>
        </button>

        <button
          onClick={onToggleWalking}
          aria-pressed={isWalking}
          aria-label="Medir caminhando"
          title="Ande pela divisa com o celular: o GPS vai marcando o contorno"
          className={`${base} ${isWalking ? 'bg-amber-400 border-amber-200 text-slate-950' : idle}`}
        >
          <Footprints className="w-4 h-4" />
          <span className="md:hidden">{isWalking ? 'Parar' : 'Caminhar'}</span>
          <span className="hidden md:inline">{isWalking ? 'Parar caminhada' : 'Medir caminhando'}</span>
        </button>

        <button
          onClick={onStartAveraging}
          disabled={isAveraging}
          aria-label="Marcar onde estou"
          title="Fique parado sobre o canto por 15 segundos para marcá-lo pelo GPS"
          className={`${base} ${isAveraging ? 'bg-sky-400 border-sky-200 text-slate-950' : idle}`}
        >
          <Radio className="w-4 h-4" />
          <span className="md:hidden">{isAveraging ? `${averagingSecondsLeft} s` : 'Estou aqui'}</span>
          <span className="hidden md:inline">
            {isAveraging ? `Fique parado: ${averagingSecondsLeft} s` : 'Marcar onde estou'}
          </span>
        </button>

        {(mode === 'surveyor' || stakeoutVertex) && (
          <button
            onClick={onEnableCompass}
            aria-label="Ligar bússola"
            title="Ligar a bússola do aparelho"
            className={`${base} ${idle}`}
          >
            <Navigation
              className="w-4 h-4 text-sky-400"
              style={{ transform: `rotate(${(heading ?? 0) - 45}deg)` }}
            />
            <span>
              {heading !== null ? `${heading.toFixed(0)}°` : 'Bússola'}
            </span>
          </button>
        )}

        {(isAveraging || weakWhileWalking) && (
          <p
            role="status"
            className="max-w-[210px] rounded-xl bg-slate-950/95 border border-amber-400/50 px-3 py-2 text-xs text-amber-100"
          >
            {isAveraging
              ? `Fique parado sobre o canto: ${averagingSecondsLeft} s (${averagingSamplesCount} leituras).`
              : 'Sinal de GPS fraco. Fique em local aberto; os pontos voltam a ser gravados quando melhorar.'}
          </p>
        )}
      </div>

      {stakeoutVertex && (
        <div className="fixed top-[112px] md:top-20 right-2 md:right-[424px] z-30 rounded-2xl bg-slate-950/95 border border-sky-400/50 p-3 text-white shadow-2xl w-56">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5 text-sky-300 text-xs font-bold">
              <Target className="w-4 h-4" />
              <span>Ir até {stakeoutVertex.label}</span>
            </div>
            <button onClick={onClearStakeout} aria-label="Parar navegação" className="p-1 text-slate-300 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          {stakeoutGuidance ? (
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 shrink-0 rounded-full bg-sky-500/20 border border-sky-400 flex items-center justify-center">
                {/* O ícone já nasce apontando 45° para a direita */}
                <Navigation
                  className="w-6 h-6 text-sky-300"
                  style={{ transform: `rotate(${stakeoutGuidance.relativeArrowDeg - 45}deg)` }}
                />
              </div>
              <div>
                <div className="text-xl font-bold text-emerald-400">
                  {formatDistance(stakeoutGuidance.distanceM)}
                </div>
                <div className="text-[11px] text-slate-300">
                  Azimute {formatNumber(stakeoutGuidance.bearingDeg, 1)}°
                </div>
                {heading === null && (
                  <div className="text-[11px] text-amber-200">Seta em relação ao Norte</div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-300">Aguardando o GPS para calcular a direção.</p>
          )}
        </div>
      )}
    </>
  );
};

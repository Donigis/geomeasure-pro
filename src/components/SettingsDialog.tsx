import React, { useState } from 'react';
import { Download, HelpCircle, Upload } from 'lucide-react';
import type { MapEngine } from '../services/settings';
import { Dialog } from './Dialog';

interface SettingsDialogProps {
  engine: MapEngine;
  googleKey: string;
  onSave: (engine: MapEngine, googleKey: string) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onOpenHelp: () => void;
  onClose: () => void;
}

export const SettingsDialog: React.FC<SettingsDialogProps> = ({
  engine,
  googleKey,
  onSave,
  onExportBackup,
  onImportBackup,
  onOpenHelp,
  onClose,
}) => {
  const [choice, setChoice] = useState<MapEngine>(engine);
  const [key, setKey] = useState(googleKey);
  const missingKey = choice === 'google' && !key.trim();
  const changed = choice !== engine || key.trim() !== googleKey;

  return (
    <Dialog title="Configurações" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!missingKey) onSave(choice, key.trim());
        }}
      >
        <fieldset className="space-y-2">
          <legend className="font-semibold text-sm mb-2">Qual mapa usar</legend>
          {(
            [
              ['free', 'Mapa gratuito', 'Satélite da Esri e ruas do OpenStreetMap. Já funciona, sem cadastro.'],
              ['google', 'Google Maps', 'Imagens do Google. Precisa de uma chave da sua conta Google Cloud.'],
            ] as const
          ).map(([id, title, text]) => (
            <label
              key={id}
              className={`flex gap-3 rounded-xl border p-3 cursor-pointer ${
                choice === id ? 'border-emerald-400 bg-emerald-500/15' : 'border-white/15 bg-white/5'
              }`}
            >
              <input
                type="radio"
                name="engine"
                checked={choice === id}
                onChange={() => setChoice(id)}
                className="mt-1 accent-emerald-500"
              />
              <span>
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block text-xs text-slate-300">{text}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {choice === 'google' && (
          <div className="mt-3 rounded-xl bg-white/5 border border-white/10 p-3 text-sm space-y-2">
            <label className="block font-semibold" htmlFor="gkey">
              Chave do Google Maps
            </label>
            <input
              id="gkey"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg bg-slate-900 border border-white/20 px-3 py-2 font-mono text-xs"
            />
            <ol className="list-decimal pl-5 text-xs text-slate-300 space-y-1">
              <li>
                Entre em{' '}
                <a
                  href="https://console.cloud.google.com/google/maps-apis"
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-300 underline"
                >
                  console.cloud.google.com
                </a>{' '}
                e crie um projeto. O Google pede um cartão para ativar.
              </li>
              <li>Ative: Maps JavaScript API, Geocoding API e Elevation API.</li>
              <li>Em Credenciais, crie uma chave de API e cole aqui.</li>
              <li>Restrinja a chave ao endereço deste site, para ninguém mais usá-la.</li>
            </ol>
            <p className="text-xs text-slate-400">A chave fica guardada somente neste navegador.</p>
          </div>
        )}

        <button
          type="submit"
          disabled={!changed || missingKey}
          className="w-full mt-3 rounded-xl bg-emerald-500 text-slate-950 font-semibold py-2.5 text-sm hover:bg-emerald-400 disabled:opacity-40"
        >
          Salvar mapa
        </button>
      </form>

      <h3 className="font-semibold text-sm mt-6 mb-1">Cópia de segurança</h3>
      <p className="text-xs text-slate-300 mb-2">
        Seus projetos ficam só neste aparelho. Limpar os dados do navegador apaga tudo, então guarde
        uma cópia.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={onExportBackup}
          className="flex items-center justify-center gap-2 rounded-xl bg-white/10 py-2.5 text-sm hover:bg-white/20"
        >
          <Download className="w-4 h-4" /> Salvar cópia
        </button>
        <label className="flex items-center justify-center gap-2 rounded-xl bg-white/10 py-2.5 text-sm hover:bg-white/20 cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-emerald-400">
          <Upload className="w-4 h-4" /> Restaurar cópia
          <input
            type="file"
            accept=".json"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportBackup(file);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      <button
        onClick={onOpenHelp}
        className="w-full mt-5 flex items-center justify-center gap-2 text-sm text-sky-300 hover:underline"
      >
        <HelpCircle className="w-4 h-4" /> Ver as instruções de novo
      </button>
    </Dialog>
  );
};

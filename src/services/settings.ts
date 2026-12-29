export type MapEngine = 'free' | 'google';

const ENGINE_KEY = 'geomeasure:engine';
const API_KEY = 'geomeasure:google-key';

const envKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const builtInKey = envKey && envKey !== 'SUA_CHAVE_AQUI' ? envKey : '';

export function getGoogleKey(): string {
  return localStorage.getItem(API_KEY) || builtInKey;
}

/** Com chave disponível usa o Google, a menos que o usuário tenha escolhido o gratuito */
export function getEngine(): MapEngine {
  if (!getGoogleKey()) return 'free';
  return localStorage.getItem(ENGINE_KEY) === 'free' ? 'free' : 'google';
}

export function setEngine(engine: MapEngine): void {
  localStorage.setItem(ENGINE_KEY, engine);
}

export function setGoogleKey(key: string): void {
  if (key) localStorage.setItem(API_KEY, key);
  else localStorage.removeItem(API_KEY);
}

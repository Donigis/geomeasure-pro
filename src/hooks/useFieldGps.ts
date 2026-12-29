import { useCallback, useEffect, useRef, useState } from 'react';
import type { GpsSample, Vertex } from '../types/gis';
import { averageGpsSamples, geodesicInverse } from '../utils/geodesy';

interface UseFieldGpsOptions {
  onWalkPoint: (lat: number, lng: number, accuracy: number) => void;
  onError: (message: string) => void;
}

/** Leituras piores que isto são ignoradas no Modo Caminhada */
export const MAX_WALK_ACCURACY_M = 10;
const MIN_STEP_M = 2.5;

function gpsErrorMessage(err: GeolocationPositionError): string {
  if (err.code === err.PERMISSION_DENIED) {
    return window.isSecureContext
      ? 'Localização bloqueada. Toque no cadeado ao lado do endereço do site e permita "Localização".'
      : 'O GPS só funciona em endereço seguro (https). Veja o LEIA-ME para usar no celular.';
  }
  if (err.code === err.TIMEOUT) {
    return 'O GPS está demorando a responder. Vá para um local aberto e aguarde.';
  }
  return 'Não foi possível obter sua localização. Verifique se o GPS está ligado.';
}

export function useFieldGps({ onWalkPoint, onError }: UseFieldGpsOptions) {
  const [currentGps, setCurrentGps] = useState<GpsSample | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [heading, setHeading] = useState<number | null>(null);
  const [isWalking, setIsWalking] = useState(false);
  const [isAveraging, setIsAveraging] = useState(false);
  const [averagingSecondsLeft, setAveragingSecondsLeft] = useState(0);
  const [averagingSamplesCount, setAveragingSamplesCount] = useState(0);

  const watchId = useRef<number | null>(null);
  const isWalkingRef = useRef(false);
  const lastWalkSample = useRef<GpsSample | null>(null);
  const averagingRef = useRef<GpsSample[] | null>(null);
  const averagingTimer = useRef<number | undefined>(undefined);
  const firstFix = useRef<((s: GpsSample) => void) | null>(null);
  const callbacks = useRef({ onWalkPoint, onError });
  callbacks.current = { onWalkPoint, onError };

  const stopWatch = useCallback(() => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    setIsActive(false);
  }, []);

  /** Liga o GPS (só quando o usuário pede). onFirstFix recebe a próxima posição. */
  const start = useCallback(
    (onFirstFix?: (s: GpsSample) => void) => {
      if (onFirstFix) firstFix.current = onFirstFix;
      if (watchId.current !== null) return;
      if (!('geolocation' in navigator)) {
        callbacks.current.onError('Este navegador não oferece localização por GPS.');
        return;
      }
      setIsActive(true);
      watchId.current = navigator.geolocation.watchPosition(
        ({ coords, timestamp }) => {
          const sample: GpsSample = {
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy: coords.accuracy,
            altitude: coords.altitude,
            timestamp,
          };
          setCurrentGps(sample);
          firstFix.current?.(sample);
          firstFix.current = null;

          if (averagingRef.current) {
            averagingRef.current.push(sample);
            setAveragingSamplesCount(averagingRef.current.length);
          }

          if (isWalkingRef.current && sample.accuracy <= MAX_WALK_ACCURACY_M) {
            const prev = lastWalkSample.current;
            if (!prev || geodesicInverse(prev, sample).distanceM >= MIN_STEP_M) {
              lastWalkSample.current = sample;
              // A altitude do GPS oscila vários metros entre passos e distorceria a declividade
              callbacks.current.onWalkPoint(sample.lat, sample.lng, sample.accuracy);
            }
          }
        },
        (err) => {
          callbacks.current.onError(gpsErrorMessage(err));
          if (err.code === err.PERMISSION_DENIED) {
            isWalkingRef.current = false;
            setIsWalking(false);
            setCurrentGps(null);
            stopWatch();
          }
        },
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 }
      );
    },
    [stopWatch]
  );

  useEffect(
    () => () => {
      stopWatch();
      window.clearInterval(averagingTimer.current);
    },
    [stopWatch]
  );

  const toggleWalking = useCallback(() => {
    lastWalkSample.current = null;
    isWalkingRef.current = !isWalkingRef.current;
    setIsWalking(isWalkingRef.current);
    if (isWalkingRef.current) start();
  }, [start]);

  // Mantém a tela acesa na caminhada: com a tela apagada o navegador pausa o GPS
  useEffect(() => {
    if (!isWalking || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          if (cancelled) void l.release();
          else lock = l;
        })
        .catch(() => undefined);
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release();
    };
  }, [isWalking]);

  // Bússola: usa apenas a leitura absoluta (em relação ao Norte)
  const [compassOn, setCompassOn] = useState(false);
  useEffect(() => {
    if (!compassOn) return;
    const handler = (e: Event) => {
      const ev = e as DeviceOrientationEvent & { webkitCompassHeading?: number };
      const screenAngle = window.screen.orientation?.angle ?? 0;
      if (typeof ev.webkitCompassHeading === 'number') {
        setHeading((ev.webkitCompassHeading + screenAngle) % 360);
      } else if (ev.absolute && typeof ev.alpha === 'number') {
        setHeading((360 - ev.alpha + screenAngle) % 360);
      }
    };
    window.addEventListener('deviceorientationabsolute', handler);
    window.addEventListener('deviceorientation', handler);
    return () => {
      window.removeEventListener('deviceorientationabsolute', handler);
      window.removeEventListener('deviceorientation', handler);
    };
  }, [compassOn]);

  const enableCompass = useCallback(async () => {
    if (typeof DeviceOrientationEvent === 'undefined') {
      callbacks.current.onError('Este aparelho não tem bússola.');
      return;
    }
    const devOrient = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof devOrient.requestPermission === 'function') {
      try {
        if ((await devOrient.requestPermission()) !== 'granted') return;
      } catch {
        return;
      }
    }
    setCompassOn(true);
  }, []);

  /** Coleta parado no local por alguns segundos e devolve a média ponderada */
  const startPointAveraging = useCallback(
    (
      durationSeconds: number,
      onComplete: (result: ReturnType<typeof averageGpsSamples>) => void
    ) => {
      if (averagingRef.current) return;
      start();
      averagingRef.current = [];
      setAveragingSamplesCount(0);
      setIsAveraging(true);
      setAveragingSecondsLeft(durationSeconds);

      let left = durationSeconds;
      averagingTimer.current = window.setInterval(() => {
        left -= 1;
        setAveragingSecondsLeft(left);
        if (left > 0) return;
        window.clearInterval(averagingTimer.current);
        const samples = averagingRef.current ?? [];
        averagingRef.current = null;
        setIsAveraging(false);
        onComplete(averageGpsSamples(samples));
      }, 1000);
    },
    [start]
  );

  /** Distância restante e direção até um vértice (locação) */
  const getStakeoutGuidance = (target: Vertex | null) => {
    if (!target || !currentGps) return null;
    const { distanceM, azimuthDeg } = geodesicInverse(currentGps, target);
    return {
      distanceM,
      bearingDeg: azimuthDeg,
      relativeArrowDeg: heading !== null ? (azimuthDeg - heading + 360) % 360 : azimuthDeg,
    };
  };

  const accuracyStatus: 'green' | 'yellow' | 'red' | 'none' = !currentGps
    ? 'none'
    : currentGps.accuracy < 3
    ? 'green'
    : currentGps.accuracy <= 7
    ? 'yellow'
    : 'red';

  return {
    currentGps,
    isActive,
    start,
    accuracyStatus,
    heading,
    enableCompass,
    isWalking,
    toggleWalking,
    isAveraging,
    averagingSecondsLeft,
    averagingSamplesCount,
    startPointAveraging,
    getStakeoutGuidance,
  };
}

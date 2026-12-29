import React, { useEffect, useRef, useState } from 'react';
import { Loader } from '@googlemaps/js-api-loader';
import { buildUtmGrid } from '../../utils/utmGrid';
import {
  buildSegmentLabels,
  gpsElement,
  gridLabelElement,
  initialView,
  isClosed,
  labelElement,
  midpointElement,
  vertexElement,
  viewPadding,
  type MapViewProps,
} from './mapShared';

// Opcional: um Map ID vetorial libera a rotação do mapa
const MAP_ID = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || undefined;
export const GOOGLE_CAN_ROTATE = Boolean(MAP_ID);

interface GoogleMapProps extends MapViewProps {
  apiKey: string;
  /** Chamado quando o Google recusa a chave ou não carrega */
  onFail: (message: string) => void;
}

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

let loader: Loader | null = null;

type LatLng = { lat: number; lng: number };

interface HtmlMarkerOptions {
  map: google.maps.Map;
  position: LatLng;
  content: HTMLElement;
  zIndex?: number;
  onTap?: () => void;
  onDragEnd?: (lat: number, lng: number) => void;
}

/** Elemento HTML preso a uma coordenada, com toque e arraste. Não depende de Map ID. */
function addHtmlMarker(opts: HtmlMarkerOptions): { remove: () => void } {
  const { map, content, onTap, onDragEnd } = opts;
  const interactive = Boolean(onTap || onDragEnd);
  let position = opts.position;
  content.style.position = 'absolute';
  content.style.zIndex = String(opts.zIndex ?? 0);
  if (!interactive) content.style.pointerEvents = 'none';

  class HtmlMarker extends google.maps.OverlayView {
    onAdd() {
      const panes = this.getPanes();
      (interactive ? panes?.overlayMouseTarget : panes?.overlayLayer)?.appendChild(content);
    }
    draw() {
      const p = this.getProjection()?.fromLatLngToDivPixel(new google.maps.LatLng(position));
      if (!p) return;
      content.style.left = `${p.x}px`;
      content.style.top = `${p.y}px`;
    }
    onRemove() {
      content.remove();
    }
  }
  const overlay = new HtmlMarker();

  if (interactive) {
    google.maps.OverlayView.preventMapHitsAndGesturesFrom(content);
    content.style.touchAction = 'none';
    let start: { x: number; y: number; origin: google.maps.Point } | null = null;
    let dragged = false;
    content.addEventListener('pointerdown', (e) => {
      const origin = overlay
        .getProjection()
        ?.fromLatLngToContainerPixel(new google.maps.LatLng(position));
      if (!origin || e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, origin };
      dragged = false;
      content.setPointerCapture(e.pointerId);
    });
    content.addEventListener('pointermove', (e) => {
      if (!start || !onDragEnd) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      // Tremor do dedo não conta como arraste
      if (!dragged && Math.hypot(dx, dy) < 5) return;
      dragged = true;
      const ll = overlay
        .getProjection()
        .fromContainerPixelToLatLng(new google.maps.Point(start.origin.x + dx, start.origin.y + dy));
      if (ll) {
        position = ll.toJSON();
        overlay.draw();
      }
    });
    content.addEventListener('pointerup', () => {
      if (!start) return;
      start = null;
      if (dragged) onDragEnd?.(position.lat, position.lng);
      else onTap?.();
    });
    content.addEventListener('pointercancel', () => {
      start = null;
      position = opts.position;
      overlay.draw();
    });
  }
  overlay.setMap(map);
  return { remove: () => overlay.setMap(null) };
}

function boundsOf(points: { lat: number; lng: number }[]): google.maps.LatLngBounds {
  const b = new google.maps.LatLngBounds();
  points.forEach((p) => b.extend({ lat: p.lat, lng: p.lng }));
  return b;
}

function fit(map: google.maps.Map, points: { lat: number; lng: number }[]): void {
  map.fitBounds(boundsOf(points), viewPadding());
  google.maps.event.addListenerOnce(map, 'idle', () => {
    if ((map.getZoom() ?? 0) > 20) map.setZoom(20);
  });
}

export const GoogleMap: React.FC<GoogleMapProps> = (props) => {
  const divRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [zoom, setZoom] = useState(4);
  const [settledView, setSettledView] = useState(0);

  useEffect(() => {
    let mounted = true;
    // O Google não rejeita a promessa quando a chave é inválida: avisa por esta função global
    window.gm_authFailure = () =>
      propsRef.current.onFail(
        'O Google recusou a chave informada. Voltamos para o mapa gratuito; confira a chave em Configurações.'
      );

    loader ??= new Loader({ apiKey: props.apiKey, version: 'weekly', language: 'pt-BR' });
    Promise.all([
      loader.importLibrary('maps'),
      loader.importLibrary('geocoding'),
      loader.importLibrary('elevation'),
    ])
      .then(([{ Map }]) => {
        if (!mounted || !divRef.current) return;
        const view = initialView(propsRef.current.features);
        const m = new Map(divRef.current, {
          center: view.center,
          zoom: view.zoom,
          mapTypeId: propsRef.current.layerType,
          mapId: MAP_ID,
          disableDefaultUI: true,
          scaleControl: true,
          clickableIcons: false,
          tilt: 0,
          gestureHandling: 'greedy',
          maxZoom: 22,
        });
        if (view.points.length) fit(m, view.points);

        const report = (settled: boolean) => {
          const c = m.getCenter();
          if (c) propsRef.current.onCenterChange(c.lat(), c.lng(), m.getZoom() ?? 0, settled);
        };
        m.addListener('center_changed', () => report(false));
        m.addListener('idle', () => {
          report(true);
          setZoom(m.getZoom() ?? 0);
          setSettledView((n) => n + 1);
        });
        m.addListener('click', (e: google.maps.MapMouseEvent) => {
          const p = propsRef.current;
          if (e.latLng && p.drawing && !p.crosshairEnabled) {
            p.onAddVertex(e.latLng.lat(), e.latLng.lng());
          }
        });
        setMap(m);
      })
      .catch(() => {
        loader = null;
        if (mounted) {
          propsRef.current.onFail(
            'Não foi possível carregar o Google Maps. Voltamos para o mapa gratuito.'
          );
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    map?.setOptions({
      disableDoubleClickZoom: props.drawing,
      draggableCursor: props.drawing && !props.crosshairEnabled ? 'crosshair' : undefined,
    });
  }, [map, props.drawing, props.crosshairEnabled]);

  useEffect(() => {
    if (!map) return;
    map.setMapTypeId(props.layerType);
    map.setOptions({
      rotateControl: !props.northLocked,
      headingInteractionEnabled: !props.northLocked,
      tiltInteractionEnabled: false,
    });
    if (props.northLocked) map.setHeading(0);
    map.setTilt(0);
  }, [map, props.layerType, props.northLocked]);

  useEffect(() => {
    if (!map || !props.command) return;
    const cmd = props.command;
    if (cmd.type === 'center') {
      map.setCenter({ lat: cmd.lat, lng: cmd.lng });
      if (cmd.zoom) map.setZoom(cmd.zoom);
    } else if (cmd.points.length) {
      fit(map, cmd.points);
    }
  }, [map, props.command]);

  const { features, activeFeatureId, selectedVertexId, mode, drawing } = props;

  useEffect(() => {
    if (!map) return;
    const shapes: (google.maps.Polygon | google.maps.Polyline)[] = [];
    features.forEach((f) => {
      if (!f.visible) return;
      const path = f.vertices.map((v) => ({ lat: v.lat, lng: v.lng }));
      const outline = { strokeColor: '#000', strokeOpacity: 0.8, strokeWeight: 6, clickable: false, map };
      const stroke = { strokeColor: f.color, strokeOpacity: 1, strokeWeight: 3, clickable: false, map };
      if (isClosed(f)) {
        shapes.push(
          new google.maps.Polygon({ ...outline, paths: path, fillOpacity: 0, zIndex: 1 }),
          new google.maps.Polygon({
            ...stroke,
            paths: path,
            fillColor: f.color,
            fillOpacity: f.operation === 'subtract' ? 0.35 : 0.2,
            zIndex: 2,
          })
        );
      } else if (path.length >= 2) {
        shapes.push(
          new google.maps.Polyline({ ...outline, path, zIndex: 1 }),
          new google.maps.Polyline({ ...stroke, path, zIndex: 2 })
        );
      }
    });
    return () => shapes.forEach((s) => s.setMap(null));
  }, [map, features]);

  useEffect(() => {
    if (!map) return;
    const markers: { remove: () => void }[] = [];

    features.forEach((f) => {
      if (!f.visible) return;
      const active = f.id === activeFeatureId;

      buildSegmentLabels(f).forEach((s) => {
        const px = s.px0 * 2 ** zoom;
        if (px < 44) return;
        const position = { lat: s.lat, lng: s.lng };
        markers.push(addHtmlMarker({ map, position, content: labelElement(s, !active), zIndex: 1 }));
        if (!active || drawing || px < 90) return;
        const insert = (lat: number, lng: number) =>
          propsRef.current.onInsertMidpoint(f.id, s.index, lat, lng);
        markers.push(
          addHtmlMarker({
            map,
            position,
            content: midpointElement(),
            zIndex: 2,
            onTap: () => insert(s.lat, s.lng),
            onDragEnd: insert,
          })
        );
      });

      f.vertices.forEach((v, i) => {
        const closes =
          active && drawing && i === 0 && f.kind === 'polygon' && f.vertices.length >= 3;
        markers.push(
          addHtmlMarker({
            map,
            position: { lat: v.lat, lng: v.lng },
            content: vertexElement({
              index: i,
              color: f.color,
              active,
              selected: v.id === selectedVertexId,
              mode,
              closes,
            }),
            zIndex: active ? 10 : 3,
            onTap: active ? () => propsRef.current.onVertexTap(f.id, v.id, i) : undefined,
            onDragEnd: active
              ? (lat, lng) => propsRef.current.onMoveVertex(f.id, v.id, lat, lng)
              : undefined,
          })
        );
      });
    });
    return () => markers.forEach((m) => m.remove());
  }, [map, features, activeFeatureId, selectedVertexId, mode, drawing, zoom]);

  useEffect(() => {
    const b = map?.getBounds()?.toJSON();
    if (!map || !b || !props.showGrid) return;
    const items = buildUtmGrid(b).map((line) => ({
      line: new google.maps.Polyline({
        path: line.path,
        strokeColor: '#7dd3fc',
        strokeOpacity: 0.75,
        strokeWeight: 1,
        clickable: false,
        map,
      }),
      label: addHtmlMarker({
        map,
        position: line.labelAt,
        content: gridLabelElement(line.label),
      }),
    }));
    return () =>
      items.forEach((i) => {
        i.line.setMap(null);
        i.label.remove();
      });
  }, [map, props.showGrid, settledView]);

  useEffect(() => {
    if (!map || !props.gps) return;
    const position = { lat: props.gps.lat, lng: props.gps.lng };
    const circle = new google.maps.Circle({
      map,
      center: position,
      radius: props.gps.accuracy,
      strokeColor: '#38bdf8',
      strokeWeight: 1,
      fillColor: '#38bdf8',
      fillOpacity: 0.12,
      clickable: false,
    });
    const dot = addHtmlMarker({ map, position, content: gpsElement() });
    return () => {
      circle.setMap(null);
      dot.remove();
    };
  }, [map, props.gps]);

  return <div ref={divRef} className="w-full h-full bg-slate-900" />;
};

/** Altitudes pela Elevation API (só com o mapa do Google ativo) */
export async function fetchGoogleElevations(
  points: { lat: number; lng: number }[]
): Promise<number[]> {
  const service = new google.maps.ElevationService();
  const out: number[] = [];
  for (let i = 0; i < points.length; i += 256) {
    const res = await service.getElevationForLocations({ locations: points.slice(i, i + 256) });
    out.push(...res.results.map((r) => r.elevation));
  }
  return out;
}

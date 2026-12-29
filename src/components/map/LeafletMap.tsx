import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LAYER_SOURCES, loadTile, type TileSource } from '../../services/tiles';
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

const MAX_ZOOM = 22;

/** Camada de quadros que amplia o zoom anterior quando não há foto no nível pedido */
function createTileLayer(source: TileSource): L.GridLayer {
  const Layer = L.GridLayer.extend({
    createTile(coords: L.Coords, done: L.DoneCallback) {
      const canvas = document.createElement('canvas');
      const sharp =
        source.sharp && window.devicePixelRatio > 1 && coords.z < source.maxNativeZoom;
      const parts = sharp ? 2 : 1;
      canvas.width = canvas.height = 256 * parts;
      const ctx = canvas.getContext('2d');
      const jobs: Promise<void>[] = [];
      for (let dx = 0; dx < parts; dx++) {
        for (let dy = 0; dy < parts; dy++) {
          jobs.push(
            loadTile(
              source,
              coords.z + (sharp ? 1 : 0),
              coords.x * parts + dx,
              coords.y * parts + dy
            ).then((t) => {
              if (t) ctx?.drawImage(t.img, t.sx, t.sy, t.size, t.size, dx * 256, dy * 256, 256, 256);
            })
          );
        }
      }
      void Promise.all(jobs).then(() => done(undefined, canvas));
      return canvas;
    },
  });
  return new (Layer as unknown as new (o: L.GridLayerOptions) => L.GridLayer)({
    maxZoom: MAX_ZOOM,
    attribution: source.attribution || undefined,
    updateWhenZooming: false,
    keepBuffer: 3,
  });
}

const icon = (html: HTMLElement) =>
  L.divIcon({ html, className: 'gm-icon', iconSize: [0, 0], iconAnchor: [0, 0] });

export const LeafletMap: React.FC<MapViewProps> = (props) => {
  const divRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [map, setMap] = useState<L.Map | null>(null);
  const [zoom, setZoom] = useState(4);
  const [settledView, setSettledView] = useState(0);

  useEffect(() => {
    if (!divRef.current) return;
    const m = L.map(divRef.current, {
      zoomControl: false,
      attributionControl: false,
      maxZoom: MAX_ZOOM,
      minZoom: 3,
      worldCopyJump: true,
    });
    L.control.attribution({ position: 'bottomleft', prefix: false }).addTo(m);
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(m);

    const view = initialView(propsRef.current.features);
    if (view.points.length) {
      const pad = viewPadding();
      m.fitBounds(L.latLngBounds(view.points.map((p) => [p.lat, p.lng])), {
        paddingTopLeft: [pad.left, pad.top],
        paddingBottomRight: [pad.right, pad.bottom],
        maxZoom: 20,
        animate: false,
      });
    } else {
      m.setView([view.center.lat, view.center.lng], view.zoom);
    }

    const report = (settled: boolean) => {
      const c = m.getCenter().wrap();
      propsRef.current.onCenterChange(c.lat, c.lng, m.getZoom(), settled);
    };
    m.on('move', () => report(false));
    m.on('moveend', () => {
      report(true);
      setZoom(m.getZoom());
      setSettledView((n) => n + 1);
    });
    m.on('click', (e: L.LeafletMouseEvent) => {
      const p = propsRef.current;
      if (p.crosshairEnabled || !p.drawing) return;
      const ll = e.latlng.wrap();
      p.onAddVertex(ll.lat, ll.lng);
    });
    setZoom(m.getZoom());
    report(true);
    setMap(m);
    return () => {
      m.remove();
      setMap(null);
    };
  }, []);

  // Dois toques rápidos ao marcar cantos não podem virar zoom
  useEffect(() => {
    if (!map) return;
    if (props.drawing) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
    map.getContainer().style.cursor =
      props.drawing && !props.crosshairEnabled ? 'crosshair' : '';
  }, [map, props.drawing, props.crosshairEnabled]);

  useEffect(() => {
    if (!map) return;
    const layers = LAYER_SOURCES[props.layerType].map((s, i) =>
      createTileLayer(s).setZIndex(i + 1).addTo(map)
    );
    return () => layers.forEach((l) => l.remove());
  }, [map, props.layerType]);

  useEffect(() => {
    if (!map || !props.command) return;
    const cmd = props.command;
    if (cmd.type === 'center') {
      map.setView([cmd.lat, cmd.lng], cmd.zoom ?? map.getZoom());
    } else if (cmd.points.length) {
      const pad = viewPadding();
      map.fitBounds(L.latLngBounds(cmd.points.map((p) => [p.lat, p.lng])), {
        paddingTopLeft: [pad.left, pad.top],
        paddingBottomRight: [pad.right, pad.bottom],
        maxZoom: 20,
      });
    }
  }, [map, props.command]);

  // Formas
  const { features, activeFeatureId, selectedVertexId, mode, drawing } = props;
  useEffect(() => {
    if (!map) return;
    const group = L.layerGroup().addTo(map);

    features.forEach((f) => {
      if (!f.visible) return;
      const path = f.vertices.map((v) => [v.lat, v.lng] as L.LatLngTuple);
      const base = { interactive: false, lineJoin: 'round' as const };
      if (isClosed(f)) {
        L.polygon(path, { ...base, color: '#000', opacity: 0.8, weight: 6, fill: false }).addTo(group);
        L.polygon(path, {
          ...base,
          color: f.color,
          weight: 3,
          fillColor: f.color,
          fillOpacity: f.operation === 'subtract' ? 0.35 : 0.2,
        }).addTo(group);
      } else if (path.length >= 2) {
        L.polyline(path, { ...base, color: '#000', opacity: 0.8, weight: 6 }).addTo(group);
        L.polyline(path, { ...base, color: f.color, weight: 3 }).addTo(group);
      }
    });
    return () => {
      group.remove();
    };
  }, [map, features]);

  // Etiquetas, cantos e pontos médios
  useEffect(() => {
    if (!map) return;
    const group = L.layerGroup().addTo(map);

    features.forEach((f) => {
      if (!f.visible) return;
      const active = f.id === activeFeatureId;

      buildSegmentLabels(f).forEach((s) => {
        const px = s.px0 * 2 ** zoom;
        if (px < 44) return;
        L.marker([s.lat, s.lng], {
          icon: icon(labelElement(s, !active)),
          interactive: false,
          keyboard: false,
        }).addTo(group);
        if (!active || drawing || px < 90) return;
        const mid = L.marker([s.lat, s.lng], {
          icon: icon(midpointElement()),
          draggable: true,
          keyboard: false,
        }).addTo(group);
        mid.on('click', () => propsRef.current.onInsertMidpoint(f.id, s.index, s.lat, s.lng));
        mid.on('dragend', () => {
          const p = mid.getLatLng();
          propsRef.current.onInsertMidpoint(f.id, s.index, p.lat, p.lng);
        });
      });

      f.vertices.forEach((v, i) => {
        const closes =
          active && drawing && i === 0 && f.kind === 'polygon' && f.vertices.length >= 3;
        const marker = L.marker([v.lat, v.lng], {
          icon: icon(
            vertexElement({
              index: i,
              color: f.color,
              active,
              selected: v.id === selectedVertexId,
              mode,
              closes,
            })
          ),
          draggable: active,
          interactive: active,
          keyboard: false,
          zIndexOffset: active ? 1000 : 0,
        }).addTo(group);
        if (!active) return;
        marker.on('click', () => propsRef.current.onVertexTap(f.id, v.id, i));
        marker.on('dragend', () => {
          const p = marker.getLatLng();
          propsRef.current.onMoveVertex(f.id, v.id, p.lat, p.lng);
        });
      });
    });
    return () => {
      group.remove();
    };
  }, [map, features, activeFeatureId, selectedVertexId, mode, drawing, zoom]);

  // Malha UTM real
  useEffect(() => {
    if (!map || !props.showGrid) return;
    const b = map.getBounds();
    const group = L.layerGroup().addTo(map);
    buildUtmGrid({
      north: b.getNorth(),
      south: b.getSouth(),
      east: b.getEast(),
      west: b.getWest(),
    }).forEach((line) => {
      L.polyline(
        line.path.map((p) => [p.lat, p.lng] as L.LatLngTuple),
        { color: '#7dd3fc', weight: 1, opacity: 0.75, interactive: false }
      ).addTo(group);
      L.marker([line.labelAt.lat, line.labelAt.lng], {
        icon: icon(gridLabelElement(line.label)),
        interactive: false,
        keyboard: false,
      }).addTo(group);
    });
    return () => {
      group.remove();
    };
  }, [map, props.showGrid, settledView]);

  useEffect(() => {
    if (!map || !props.gps) return;
    const { lat, lng, accuracy } = props.gps;
    const group = L.layerGroup([
      L.circle([lat, lng], {
        radius: accuracy,
        color: '#38bdf8',
        weight: 1,
        fillOpacity: 0.12,
        interactive: false,
      }),
      L.marker([lat, lng], { icon: icon(gpsElement()), interactive: false, keyboard: false }),
    ]).addTo(map);
    return () => {
      group.remove();
    };
  }, [map, props.gps]);

  return <div ref={divRef} className="w-full h-full bg-slate-900" />;
};

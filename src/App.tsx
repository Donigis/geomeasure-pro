import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppMode, GeoProject, GeometryFeature, MapLayerType, Vertex } from './types/gis';
import { computeProjectNetArea, createId, geodesicDirect, simplifyTrack } from './utils/geodesy';
import {
  createProject,
  createSampleProject,
  deleteProject,
  listProjects,
  parseBackup,
  saveProject,
  serializeBackup,
} from './services/storage';
import { getEngine, getGoogleKey, setEngine, setGoogleKey } from './services/settings';
import { fetchFreeElevations, parseQuery, searchPlaces, type PlaceResult } from './services/search';
import {
  downloadBlob,
  exportCsv,
  exportDxf,
  exportGeoJson,
  exportKml,
  exportKmz,
  importGeoFile,
} from './utils/fileFormats';
import { buildMemorial } from './utils/memorial';
import { buildShareText, buildSummaryImage, exportImage, exportPdf } from './utils/report';
import { useHistory } from './hooks/useHistory';
import { useFieldGps } from './hooks/useFieldGps';
import { TopBar } from './components/TopBar';
import { LeafletMap } from './components/map/LeafletMap';
import { GOOGLE_CAN_ROTATE, GoogleMap, fetchGoogleElevations } from './components/map/GoogleMap';
import { LAST_VIEW_KEY, type ViewCommand } from './components/map/mapShared';
import { FieldToolsOverlay } from './components/FieldToolsOverlay';
import { GuideBar } from './components/GuideBar';
import { MeasurementPanel, type ExportKind } from './components/MeasurementPanel';
import { ProjectDrawer } from './components/ProjectDrawer';
import { SettingsDialog } from './components/SettingsDialog';
import { WelcomeDialog } from './components/WelcomeDialog';

const FEATURE_COLORS = ['#00FF88', '#FACC15', '#38BDF8', '#C084FC', '#FB923C'];
const MODE_KEY = 'geomeasure:mode';
const LAST_PROJECT_KEY = 'geomeasure:last-project';
const WELCOME_KEY = 'geomeasure:welcome-seen';

const isNarrow = () => window.innerWidth < 768;

/** Desfazer mexe só no desenho; nome e anotações digitados depois são mantidos */
const keepTexts = (restored: GeoProject, current: GeoProject): GeoProject => ({
  ...restored,
  name: current.name,
  folder: current.folder,
  notes: current.notes,
  referenceAreaM2: current.referenceAreaM2,
});

/** Carrega os projetos antes de montar o editor, para nunca gravar por cima do que já existe */
export default function App() {
  const [initial, setInitial] = useState<GeoProject[] | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);

  useEffect(() => {
    listProjects()
      .catch(() => {
        setStorageFailed(true);
        return [];
      })
      .then((stored) => setInitial(stored.length ? stored : [createProject()]));
  }, []);

  if (!initial) return null;
  return <Editor initialProjects={initial} storageFailed={storageFailed} />;
}

function Editor({
  initialProjects,
  storageFailed,
}: {
  initialProjects: GeoProject[];
  storageFailed: boolean;
}) {
  const [projects, setProjects] = useState(initialProjects);
  const [first] = useState(() => {
    const lastId = localStorage.getItem(LAST_PROJECT_KEY);
    return initialProjects.find((p) => p.id === lastId) ?? initialProjects[0];
  });
  const {
    state: project,
    set,
    replace,
    reset,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useHistory<GeoProject>(first, keepTexts);

  const [mode, setMode] = useState<AppMode>(() =>
    localStorage.getItem(MODE_KEY) === 'surveyor' ? 'surveyor' : 'simple'
  );
  const [engine, setEngineState] = useState(getEngine);
  const [layerType, setLayerType] = useState<MapLayerType>('hybrid');
  const [activeFeatureId, setActiveFeatureId] = useState(first.features[0]?.id ?? '');
  const [drawing, setDrawing] = useState(false);
  const [selectedVertexId, setSelectedVertexId] = useState<string | null>(null);
  const [panelExpanded, setPanelExpanded] = useState(() => !isNarrow());
  const [crosshairEnabled, setCrosshairEnabled] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [northLocked, setNorthLocked] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(() => !localStorage.getItem(WELCOME_KEY));
  const [command, setCommand] = useState<ViewCommand | null>(null);
  const [view, setView] = useState({ lat: 0, lng: 0, zoom: 4 });
  const centerRef = useRef({ lat: 0, lng: 0 });
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [stakeoutTarget, setStakeoutTarget] = useState<{ label: string; vertex: Vertex } | null>(null);
  const [isLoadingElevation, setIsLoadingElevation] = useState(false);
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const [toast, setToast] = useState<string | null>(
    storageFailed
      ? 'Este navegador não permite salvar projetos. Baixe seus arquivos antes de fechar.'
      : null
  );

  const activeFeature = project.features.find((f) => f.id === activeFeatureId) ?? project.features[0];
  const activeId = activeFeature?.id ?? '';

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 7000);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => localStorage.setItem(MODE_KEY, mode), [mode]);

  // Salvamento automático: só quando o projeto muda de fato
  const savedRef = useRef<GeoProject>(first);
  useEffect(() => {
    localStorage.setItem(LAST_PROJECT_KEY, project.id);
    if (savedRef.current === project) return;
    savedRef.current = project;
    const stamped = { ...project, updatedAt: Date.now() };
    setProjects((prev) =>
      prev.some((p) => p.id === project.id)
        ? prev.map((p) => (p.id === project.id ? stamped : p))
        : [stamped, ...prev]
    );
    saveProject(stamped)
      .then(() => navigator.storage?.persist?.())
      .catch(() =>
        setToast('Não consegui salvar neste aparelho. Baixe uma cópia em Configurações antes de fechar.')
      );
  }, [project]);

  const updateFeature = useCallback(
    (id: string, fn: (f: GeometryFeature) => GeometryFeature) =>
      set((curr) => ({ ...curr, features: curr.features.map((f) => (f.id === id ? fn(f) : f)) })),
    [set]
  );

  const addVertex = useCallback(
    (v: Omit<Vertex, 'id'>) =>
      updateFeature(activeId, (f) => ({
        ...f,
        visible: true,
        vertices: [...f.vertices, { id: createId('v'), ...v }],
      })),
    [activeId, updateFeature]
  );

  const startDrawing = useCallback(() => {
    setDrawing(true);
    setSelectedVertexId(null);
    if (isNarrow()) setPanelExpanded(false);
  }, []);

  const gps = useFieldGps({
    onWalkPoint: (lat, lng, accuracy) => {
      addVertex({ lat, lng, accuracy, source: 'gps' });
      setCommand({ type: 'center', lat, lng });
    },
    onError: setToast,
  });

  const finishDrawing = useCallback(() => {
    setDrawing(false);
    setCrosshairEnabled(false);
    if (gps.isWalking) {
      gps.toggleWalking();
      updateFeature(activeId, (f) => ({
        ...f,
        vertices: simplifyTrack(f.vertices, f.kind === 'polygon'),
      }));
    }
    if (activeFeature && activeFeature.vertices.length >= 2) {
      setPanelExpanded(true);
      setCommand({ type: 'fit', points: activeFeature.vertices });
    }
  }, [activeFeature, activeId, updateFeature, gps.isWalking, gps.toggleWalking]);

  const deleteVertex = useCallback(
    (featureId: string, vertexId: string) => {
      setSelectedVertexId(null);
      updateFeature(featureId, (f) => ({
        ...f,
        vertices: f.vertices.filter((v) => v.id !== vertexId),
      }));
    },
    [updateFeature]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Dentro de campos de texto, os atalhos são do próprio campo
      if ((e.target as HTMLElement).closest?.('input, textarea, select, dialog')) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
        e.preventDefault();
        if (key === 'y' || e.shiftKey) redo();
        else undo();
      } else if ((key === 'delete' || key === 'backspace') && selectedVertexId) {
        deleteVertex(activeId, selectedVertexId);
      } else if (key === 'escape') {
        setSelectedVertexId(null);
        if (drawing) finishDrawing();
      } else if (key === 'enter' && drawing && e.target === document.body) {
        finishDrawing();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, deleteVertex, activeId, selectedVertexId, drawing, finishDrawing]);

  const openProject = (p: GeoProject) => {
    if (gps.isWalking) gps.toggleWalking();
    savedRef.current = p;
    reset(p);
    setActiveFeatureId(p.features[0]?.id ?? '');
    setDrawing(false);
    setSelectedVertexId(null);
    setStakeoutTarget(null);
    const points = p.features.flatMap((f) => f.vertices);
    if (points.length) setCommand({ type: 'fit', points });
  };

  const createAndOpen = (p: GeoProject) => {
    openProject(p);
    setProjects((prev) => [p, ...prev]);
    saveProject(p).catch(() => setToast('Não consegui salvar este projeto no aparelho.'));
  };

  const handleSearch = async (query: string): Promise<PlaceResult[]> => {
    const parsed = parseQuery(query);
    if (parsed.type === 'coordinates') {
      setCommand({ type: 'center', lat: parsed.lat, lng: parsed.lng, zoom: 19 });
      return [];
    }
    if (parsed.type === 'short-link') {
      setToast(
        'Esse link curto não mostra a posição. Abra-o no navegador e copie o endereço completo, ou copie as coordenadas do Google Maps.'
      );
      return [];
    }
    try {
      const found = await searchPlaces(query, engine === 'google');
      if (found.length === 0) {
        setToast('Não encontrei esse lugar. Tente só a rua e a cidade, ou o CEP.');
        return [];
      }
      if (found.length === 1) {
        goTo(found[0]);
        return [];
      }
      return found;
    } catch {
      setToast('A busca não respondeu. Verifique sua internet e tente de novo.');
      return [];
    }
  };

  const goTo = (place: PlaceResult) =>
    setCommand({ type: 'center', lat: place.lat, lng: place.lng, zoom: place.zoom });

  const locateMe = () => {
    if (gps.currentGps) {
      setCommand({ type: 'center', lat: gps.currentGps.lat, lng: gps.currentGps.lng, zoom: 19 });
      return;
    }
    setToast('Procurando sua localização. Se o navegador perguntar, toque em Permitir.');
    gps.start((s) => {
      setToast(null);
      setCommand({ type: 'center', lat: s.lat, lng: s.lng, zoom: 19 });
    });
  };

  const handleFetchElevations = async () => {
    if (!activeFeature?.vertices.length) return;
    setIsLoadingElevation(true);
    const target = activeFeature;
    try {
      let elevations: number[];
      try {
        elevations =
          engine === 'google'
            ? await fetchGoogleElevations(target.vertices)
            : await fetchFreeElevations(target.vertices);
      } catch (err) {
        if (engine !== 'google') throw err;
        elevations = await fetchFreeElevations(target.vertices);
      }
      const byId = new Map(target.vertices.map((v, i) => [v.id, elevations[i]]));
      updateFeature(target.id, (f) => ({
        ...f,
        vertices: f.vertices.map((v) => ({ ...v, elevation: byId.get(v.id) ?? v.elevation })),
      }));
    } catch {
      setToast('O serviço de altitudes não respondeu. Tente novamente em instantes.');
    } finally {
      setIsLoadingElevation(false);
    }
  };

  const handleImport = async (file: File) => {
    try {
      const imported = await importGeoFile(file);
      set((curr) => ({
        ...curr,
        features: [...curr.features.filter((f) => f.vertices.length > 0), ...imported],
      }));
      setActiveFeatureId(imported[0].id);
      setDrawing(false);
      setCommand({ type: 'fit', points: imported.flatMap((f) => f.vertices) });
    } catch (err) {
      setToast((err as Error).message);
    }
  };

  const handleShare = async () => {
    const text = buildShareText(project);
    const blob = await buildSummaryImage(project);
    const file = new File([blob], 'medicao.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text });
        return;
      } catch (err) {
        // O usuário fechou a janela de compartilhar
        if ((err as Error).name === 'AbortError') return;
      }
    }
    await navigator.clipboard.writeText(text);
    setToast('Resumo copiado. Agora é só colar no WhatsApp ou no e-mail.');
  };

  const handleExport = async (kind: ExportKind) => {
    setExporting(kind);
    try {
      if (kind === 'pdf') await exportPdf(project, mode);
      else if (kind === 'png') await exportImage(project);
      else if (kind === 'share') await handleShare();
      else if (kind === 'kml') exportKml(project);
      else if (kind === 'kmz') await exportKmz(project);
      else if (kind === 'geojson') exportGeoJson(project);
      else if (kind === 'csv') exportCsv(project);
      else if (kind === 'dxf') exportDxf(project);
      else if (activeFeature) {
        await navigator.clipboard.writeText(buildMemorial(activeFeature));
        setToast('Memorial copiado. Cole no Word e revise antes de usar.');
      }
    } catch (err) {
      console.error(err);
      setToast('Não consegui gerar o arquivo. Verifique sua internet e tente de novo.');
    } finally {
      setExporting(null);
    }
  };

  const closeWelcome = () => {
    localStorage.setItem(WELCOME_KEY, '1');
    setWelcomeOpen(false);
  };

  const mapProps = {
    features: project.features,
    activeFeatureId: activeId,
    selectedVertexId,
    mode,
    layerType,
    drawing,
    crosshairEnabled,
    showGrid: showGrid && mode === 'surveyor',
    northLocked,
    gps: gps.currentGps,
    command,
    onAddVertex: (lat: number, lng: number) => addVertex({ lat, lng, source: 'map' }),
    onMoveVertex: (featureId: string, vertexId: string, lat: number, lng: number) =>
      updateFeature(featureId, (f) => ({
        ...f,
        vertices: f.vertices.map((v) =>
          v.id === vertexId
            ? { ...v, lat, lng, elevation: undefined, accuracy: undefined, source: 'map' }
            : v
        ),
      })),
    onInsertMidpoint: (featureId: string, afterIndex: number, lat: number, lng: number) =>
      updateFeature(featureId, (f) => {
        const vertices = [...f.vertices];
        vertices.splice(afterIndex + 1, 0, { id: createId('v'), lat, lng, source: 'map' });
        return { ...f, vertices };
      }),
    onVertexTap: (_featureId: string, vertexId: string, index: number) => {
      if (drawing) {
        const closes = index === 0 && activeFeature.kind === 'polygon' && activeFeature.vertices.length >= 3;
        if (closes) finishDrawing();
        return;
      }
      setSelectedVertexId(vertexId);
      if (isNarrow()) setPanelExpanded(false);
    },
    onCenterChange: (lat: number, lng: number, zoom: number, settled: boolean) => {
      centerRef.current = { lat, lng };
      if (crosshairEnabled || settled) setView({ lat, lng, zoom });
      if (settled) localStorage.setItem(LAST_VIEW_KEY, JSON.stringify({ lat, lng, zoom }));
    },
  };

  const selectedIndex = activeFeature?.vertices.findIndex((v) => v.id === selectedVertexId) ?? -1;

  return (
    <main className="relative w-screen h-[100dvh] overflow-hidden bg-slate-950">
      <div className="absolute inset-0 z-0 isolate">
        {engine === 'google' ? (
          <GoogleMap
            {...mapProps}
            apiKey={getGoogleKey()}
            onFail={(message) => {
              setEngine('free');
              setEngineState('free');
              setToast(message);
            }}
          />
        ) : (
          <LeafletMap {...mapProps} />
        )}
      </div>

      <TopBar
        mode={mode}
        onModeChange={setMode}
        layerType={layerType}
        onLayerChange={setLayerType}
        showGrid={showGrid}
        onToggleGrid={() => setShowGrid((v) => !v)}
        canRotate={engine === 'google' && GOOGLE_CAN_ROTATE}
        northLocked={northLocked}
        onToggleNorthLock={() => setNorthLocked((v) => !v)}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onLocateMe={locateMe}
        onSearch={handleSearch}
        onPickPlace={goTo}
        searchInputRef={searchInputRef}
        onOpenProjects={() => setDrawerOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        projectName={project.name}
      />

      <FieldToolsOverlay
        mode={mode}
        crosshairEnabled={crosshairEnabled}
        onToggleCrosshair={() => {
          setCrosshairEnabled((v) => !v);
          if (!crosshairEnabled) {
            setView((v) => ({ ...v, ...centerRef.current }));
            startDrawing();
          }
        }}
        mapCenter={view}
        gpsActive={gps.isActive}
        currentGps={gps.currentGps}
        accuracyStatus={gps.accuracyStatus}
        heading={gps.heading}
        onEnableCompass={() => void gps.enableCompass()}
        isWalking={gps.isWalking}
        onToggleWalking={() => {
          if (gps.isWalking) {
            finishDrawing();
            return;
          }
          startDrawing();
          const center = (s: { lat: number; lng: number }) =>
            setCommand({ type: 'center', lat: s.lat, lng: s.lng, zoom: 19 });
          if (gps.currentGps) center(gps.currentGps);
          else gps.start(center);
          gps.toggleWalking();
        }}
        isAveraging={gps.isAveraging}
        averagingSecondsLeft={gps.averagingSecondsLeft}
        averagingSamplesCount={gps.averagingSamplesCount}
        onStartAveraging={() => {
          startDrawing();
          gps.startPointAveraging(15, (res) => {
            if (!res) {
              setToast('O GPS não enviou nenhuma leitura. Vá para um local aberto e tente de novo.');
              return;
            }
            addVertex({
              lat: res.lat,
              lng: res.lng,
              accuracy: res.estimatedAccuracy,
              elevation: res.elevation,
              source: 'gps',
            });
            setCommand({ type: 'center', lat: res.lat, lng: res.lng, zoom: 19 });
            setToast(
              `Ponto marcado com ${res.usedCount} leituras do GPS, erro de cerca de ${res.estimatedAccuracy.toFixed(0)} m.`
            );
          });
        }}
        stakeoutVertex={stakeoutTarget}
        stakeoutGuidance={gps.getStakeoutGuidance(stakeoutTarget?.vertex ?? null)}
        onClearStakeout={() => setStakeoutTarget(null)}
      />

      <div className={panelExpanded ? 'hidden md:block' : ''}>
        <GuideBar
          feature={activeFeature}
          drawing={drawing}
          crosshairEnabled={crosshairEnabled}
          isWalking={gps.isWalking}
          zoom={view.zoom}
          selected={
            selectedIndex >= 0 ? { index: selectedIndex, vertexId: selectedVertexId! } : null
          }
          onStart={startDrawing}
          onFinish={finishDrawing}
          onFixPoint={() => addVertex({ ...centerRef.current, source: 'map' })}
          onUndo={undo}
          onDeleteSelected={() => selectedVertexId && deleteVertex(activeId, selectedVertexId)}
          onClearSelection={() => setSelectedVertexId(null)}
        />
      </div>

      <MeasurementPanel
        project={project}
        mode={mode}
        activeFeatureId={activeId}
        drawing={drawing}
        expanded={panelExpanded}
        onToggleExpanded={() => setPanelExpanded((v) => !v)}
        onSelectFeature={(id) => {
          setActiveFeatureId(id);
          setSelectedVertexId(null);
          setDrawing(false);
        }}
        onAddFeature={(kind, operation) => {
          const n = project.features.length;
          const base = operation === 'subtract' ? 'Desconto' : kind === 'polygon' ? 'Área' : 'Distância';
          const next: GeometryFeature = {
            id: createId('feat'),
            name: `${base} ${n + 1}`,
            kind,
            operation,
            color: operation === 'subtract' ? '#FB7185' : FEATURE_COLORS[n % FEATURE_COLORS.length],
            vertices: [],
            visible: true,
          };
          set((curr) => ({ ...curr, features: [...curr.features, next] }));
          setActiveFeatureId(next.id);
          startDrawing();
        }}
        onUpdateFeature={(id, changes) => updateFeature(id, (f) => ({ ...f, ...changes }))}
        onDeleteFeature={(id) => {
          setSelectedVertexId(null);
          setDrawing(false);
          set((curr) => ({ ...curr, features: curr.features.filter((f) => f.id !== id) }));
          setToast('Medida excluída. Use Desfazer para recuperar.');
        }}
        onContinueDrawing={startDrawing}
        onClearVertices={() => {
          updateFeature(activeId, (f) => ({ ...f, vertices: [] }));
          startDrawing();
          setToast('Medida apagada. Use Desfazer para recuperar.');
        }}
        onImportFile={(file) => void handleImport(file)}
        onAddManualVertex={(lat, lng) => {
          addVertex({ lat, lng, source: 'manual' });
          setCommand({ type: 'center', lat, lng, zoom: 19 });
        }}
        onAddByAzimuth={(azimuth, distance) => {
          const last = activeFeature.vertices[activeFeature.vertices.length - 1];
          if (!last) return;
          const p = geodesicDirect(last, azimuth, distance);
          addVertex({ ...p, source: 'manual' });
          setCommand({ type: 'fit', points: [...activeFeature.vertices, p] });
        }}
        onDeleteVertex={deleteVertex}
        onUpdateVertex={(vertexId, changes) =>
          updateFeature(activeId, (f) => ({
            ...f,
            vertices: f.vertices.map((v) => (v.id === vertexId ? { ...v, ...changes } : v)),
          }))
        }
        onFetchElevations={() => void handleFetchElevations()}
        isLoadingElevation={isLoadingElevation}
        onUpdateProject={(changes) => replace((curr) => ({ ...curr, ...changes }))}
        onStakeoutVertex={(label, vertex) => {
          setStakeoutTarget({ label, vertex });
          gps.start();
        }}
        onExport={(kind) => void handleExport(kind)}
        exporting={exporting}
        onError={setToast}
      />

      <ProjectDrawer
        open={drawerOpen}
        project={project}
        projects={projects}
        onClose={() => setDrawerOpen(false)}
        onSelect={openProject}
        onCreate={(name, folder) => createAndOpen(createProject(name, folder))}
        onRename={(changes) => replace((curr) => ({ ...curr, ...changes }))}
        onDelete={(target) => {
          const measured = computeProjectNetArea(target.features).netAreaM2 > 0;
          if (measured && !window.confirm(`Excluir "${target.name}"? Não dá para desfazer.`)) return;
          deleteProject(target.id).catch(() => setToast('Não consegui excluir este projeto.'));
          const remaining = projects.filter((p) => p.id !== target.id);
          setProjects(remaining);
          if (target.id !== project.id) return;
          if (remaining[0]) openProject(remaining[0]);
          else createAndOpen(createProject());
        }}
      />

      {settingsOpen && (
        <SettingsDialog
          engine={engine}
          googleKey={getGoogleKey()}
          onClose={() => setSettingsOpen(false)}
          onSave={(nextEngine, key) => {
            setGoogleKey(key);
            setEngine(nextEngine);
            // O Google só pode ser carregado uma vez por página com cada chave
            window.location.reload();
          }}
          onExportBackup={() =>
            downloadBlob(
              new Blob([serializeBackup(projects)], { type: 'application/json' }),
              `geomeasure-copia-${new Date().toISOString().slice(0, 10)}.json`
            )
          }
          onImportBackup={async (file) => {
            try {
              const restored = parseBackup(await file.text());
              const content = (p: GeoProject) =>
                JSON.stringify([p.name, p.folder, p.notes, p.features]);
              const existing = new Map(projects.map((p) => [p.id, content(p)]));
              // Projetos iguais aos atuais são ignorados; versões diferentes entram como cópia.
              // Nada é sobrescrito.
              const added = restored
                .filter((p) => existing.get(p.id) !== content(p))
                .map((p) =>
                  existing.has(p.id) ? { ...p, id: createId('proj'), name: `${p.name} (cópia)` } : p
                );
              for (const p of added) await saveProject(p);
              setProjects((prev) => [...added, ...prev]);
              setSettingsOpen(false);
              if (added[0]) openProject(added[0]);
              setToast(
                added.length
                  ? `${added.length} projeto(s) restaurado(s).`
                  : 'Os projetos desta cópia já estão aqui.'
              );
            } catch (err) {
              setSettingsOpen(false);
              setToast((err as Error).message);
            }
          }}
          onOpenHelp={() => {
            setSettingsOpen(false);
            setWelcomeOpen(true);
          }}
        />
      )}

      {welcomeOpen && (
        <WelcomeDialog
          mode={mode}
          onModeChange={setMode}
          onClose={closeWelcome}
          onSearch={() => {
            closeWelcome();
            setTimeout(() => searchInputRef.current?.focus(), 50);
          }}
          onUseGps={() => {
            closeWelcome();
            locateMe();
          }}
          onOpenSample={() => {
            closeWelcome();
            createAndOpen(createSampleProject());
          }}
        />
      )}

      {toast && (
        <div className="fixed z-50 top-[112px] md:top-20 inset-x-0 flex justify-center px-14 md:px-3 pointer-events-none">
          <button
            onClick={() => setToast(null)}
            role="status"
            className="pointer-events-auto max-w-md rounded-xl bg-white text-slate-900 text-sm font-medium px-4 py-3 shadow-2xl text-left"
          >
            {toast}
          </button>
        </div>
      )}
    </main>
  );
}

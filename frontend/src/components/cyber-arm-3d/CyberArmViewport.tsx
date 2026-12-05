import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Archive, Eye, Focus, Layers, Upload, User, Zap, ZoomIn, ZoomOut } from 'lucide-react';
import type { CyberArmVisualState } from '@/lib/types/telemetry';
import { usePrefersReducedMotion } from '@/lib/motion/presets';
import type { BuiltinModelPreset } from './CyberArmScene';

const CyberArmScene = lazy(() => import('./CyberArmScene'));

interface CyberArmViewportProps {
  pressure: number;
  visualState: CyberArmVisualState;
  isTesting: boolean;
  onTriggerDemoPulse?: () => void;
}

const STATE_BADGE: Record<CyberArmVisualState, { label: string; className: string }> = {
  offline: {
    label: 'Siaga',
    className: 'border-white/20 bg-[#05101C]/75 text-[#CBE8F8]',
  },
  standby: {
    label: 'Standby',
    className: 'border-[#38E8FF]/45 bg-[#061A2B]/80 text-[#7CF3FF]',
  },
  active_inflating: {
    label: 'Inflasi',
    className: 'border-[#00F5D4]/55 bg-[#052424]/80 text-[#7CFFF0]',
  },
  triggered_limit: {
    label: 'TERPICU',
    className: 'border-[#FF4D7D]/70 bg-[#2E0815]/85 text-[#FF9AB5]',
  },
  signal_degraded: {
    label: 'Terganggu',
    className: 'border-[#F5A623]/60 bg-[#261A07]/85 text-[#FFD27D]',
  },
};

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

function HumanArmFallback2D({
  modelPreset,
  pressure,
  visualState,
}: {
  modelPreset: BuiltinModelPreset;
  pressure: number;
  visualState: CyberArmVisualState;
}) {
  const pct = Math.min(100, Math.max(0, (pressure / 220) * 100));
  const accent =
    visualState === 'triggered_limit'
      ? '#FF2A5F'
      : visualState === 'signal_degraded'
        ? '#F5A623'
        : visualState === 'offline'
          ? '#475E7B'
          : '#00E5FF';

  const imgSrc =
    modelPreset === 'blue_diagram'
      ? '/models/blue_diagram_human.png?v=1'
      : '/models/gigachad.png?v=1';

  return (
    <div
      className="relative flex h-full w-full flex-col items-center justify-center bg-[#02060B] p-4"
      role="img"
      aria-label={`Visualisasi 2D lengan dengan manset tekanan ${pressure.toFixed(1)}, status ${STATE_BADGE[visualState].label}`}
    >
      <img
        src={imgSrc}
        alt="Model 3D Hologram Tele-BP"
        className="max-h-[460px] w-auto object-contain opacity-90"
        style={{ filter: `drop-shadow(0 0 18px ${accent}66)` }}
      />
      <p className="mt-3 font-mono-tabular text-xs text-[#8BA0B8]">
        Mode 2D Fallback · Tekanan {pressure.toFixed(1)} mmHg ({Math.round(pct)}%)
      </p>
    </div>
  );
}

export function CyberArmViewport({
  pressure,
  visualState,
  isTesting,
  onTriggerDemoPulse,
}: CyberArmViewportProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [webglSupported] = useState(() => detectWebGLSupport());
  const [force2D, setForce2D] = useState(false);
  const [manualCamera, setManualCamera] = useState<'human' | 'arm' | null>(null);
  const [cameraActionId, setCameraActionId] = useState(0);
  const [zoomStepRequest, setZoomStepRequest] = useState({ id: 0, delta: 1 });
  const [tabHidden, setTabHidden] = useState(false);
  const [modelPreset, setModelPreset] = useState<BuiltinModelPreset>('blue_diagram');
  const [customGlbUrl, setCustomGlbUrl] = useState<string | null>(null);
  const [customModelName, setCustomModelName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const autoCamera: 'human' | 'arm' =
    isTesting ||
    visualState === 'active_inflating' ||
    visualState === 'triggered_limit'
      ? 'arm'
      : 'human';

  useEffect(() => {
    setManualCamera(null);
    setCameraActionId((n) => n + 1);
  }, [autoCamera]);

  useEffect(() => {
    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    return () => {
      if (customGlbUrl && customGlbUrl.startsWith('blob:')) {
        URL.revokeObjectURL(customGlbUrl);
      }
    };
  }, [customGlbUrl]);

  const handleUploadGlb = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const blobUrl = URL.createObjectURL(file);
    setCustomGlbUrl(blobUrl);
    setCustomModelName(file.name);
    setCameraActionId((n) => n + 1);
  };

  const cameraMode = manualCamera ?? autoCamera;
  const badge = STATE_BADGE[visualState];
  const show3D = webglSupported && !force2D;

  const selectCameraPreset = (mode: 'human' | 'arm') => {
    setManualCamera(mode);
    setCameraActionId((n) => n + 1);
  };

  const stepZoom = (delta: number) => {
    setZoomStepRequest((prev) => ({ id: prev.id + 1, delta }));
  };

  const toggleArchivedModel = () => {
    setCustomGlbUrl(null);
    setCustomModelName(null);
    setModelPreset((prev) => (prev === 'blue_diagram' ? 'gigachad' : 'blue_diagram'));
    setCameraActionId((n) => n + 1);
  };

  return (
    <section
      aria-label="Visualisasi 3D hologram manusia futuristik dengan jantung holografik dan manset tekanan reaktif"
      className={`relative flex h-full flex-col overflow-hidden rounded-[28px] border bg-[#02060B] transition-shadow ${
        visualState === 'triggered_limit'
          ? 'border-[#FF4D7D]/70 shadow-[0_18px_46px_rgba(224,32,87,0.28)]'
          : 'border-white/85 shadow-[0_18px_46px_rgba(14,54,102,0.18)]'
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={handleUploadGlb}
        className="hidden"
      />

      {/* Top HUD Header Strip (clean single-row, zero horizontal scrollbar) */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#040C16]/95 px-3 py-2">
        <div
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              visualState === 'triggered_limit'
                ? 'bg-[#FF4D7D]'
                : visualState === 'offline'
                  ? 'bg-[#74C5E8]'
                  : 'bg-[#00E5FF]'
            }`}
          />
          <span className="max-w-[120px] truncate">
            {customModelName ? `${badge.label} · ${customModelName}` : badge.label}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {show3D && (
            <>
              <button
                type="button"
                onClick={() => selectCameraPreset('human')}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                  cameraMode === 'human'
                    ? 'border-[#38E8FF]/65 bg-[#0B334F]/85 text-[#88F6FF]'
                    : 'border-white/15 bg-[#061220]/75 text-[#A9C4DB] hover:text-white'
                }`}
              >
                <User className="h-3 w-3" aria-hidden="true" />
                <span>Penuh</span>
              </button>
              <button
                type="button"
                onClick={() => selectCameraPreset('arm')}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                  cameraMode === 'arm'
                    ? 'border-[#38E8FF]/65 bg-[#0B334F]/85 text-[#88F6FF]'
                    : 'border-white/15 bg-[#061220]/75 text-[#A9C4DB] hover:text-white'
                }`}
              >
                <Focus className="h-3 w-3" aria-hidden="true" />
                <span>Lengan</span>
              </button>
              <button
                type="button"
                onClick={() => stepZoom(0.78)}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#061220]/75 text-[#CBE4F6] hover:border-[#38E8FF]/60 hover:text-[#88F6FF]"
                aria-label="Perbesar zoom 3D"
                title="Zoom In"
              >
                <ZoomIn className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => stepZoom(1.28)}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#061220]/75 text-[#CBE4F6] hover:border-[#38E8FF]/60 hover:text-[#88F6FF]"
                aria-label="Perkecil zoom 3D"
                title="Zoom Out"
              >
                <ZoomOut className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={toggleArchivedModel}
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors ${
                  !customGlbUrl && modelPreset === 'gigachad'
                    ? 'border-[#38E8FF]/65 bg-[#0B334F]/85 text-[#88F6FF]'
                    : 'border-white/15 bg-[#061220]/75 text-[#A9C4DB] hover:border-[#38E8FF]/60 hover:text-[#88F6FF]'
                }`}
                aria-label={modelPreset === 'blue_diagram' ? 'Buka model Arsip' : 'Kembali ke Hologram'}
                title={modelPreset === 'blue_diagram' ? 'Arsip (model Gigachad)' : 'Hologram Diagram Biru'}
              >
                <Archive className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#061220]/75 text-[#A9C4DB] hover:border-[#38E8FF]/60 hover:text-[#88F6FF]"
                aria-label="Muat file model 3D .glb kustom"
                title="Muat file model 3D .glb kustom"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setForce2D((v) => !v)}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#061220]/75 text-[#A9C4DB] hover:border-[#38E8FF]/60 hover:text-white"
            aria-label={show3D ? 'Ganti ke tampilan 2D' : 'Ganti ke tampilan 3D'}
            title={show3D ? 'Mode 2D Fallback' : 'Mode 3D Hologram'}
            aria-pressed={force2D}
          >
            {show3D ? (
              <Layers className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Eye className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Responsive Elongated 3D Hologram Stage — fills exact flex height without overflow */}
      <div className="relative min-h-[320px] w-full flex-1">
        <div className="absolute inset-0">
          {show3D ? (
            <Suspense
              fallback={
                <div className="flex h-full w-full items-center justify-center text-xs text-[#8BA0B8]">
                  Memuat hologram 3D...
                </div>
              }
            >
              <CyberArmScene
                modelPreset={modelPreset}
                customGlbUrl={customGlbUrl}
                pressure={pressure}
                visualState={visualState}
                reducedMotion={reducedMotion}
                cameraMode={cameraMode}
                cameraActionId={cameraActionId}
                zoomStepRequest={zoomStepRequest}
                paused={tabHidden}
              />
            </Suspense>
          ) : (
            <HumanArmFallback2D
              modelPreset={modelPreset}
              pressure={pressure}
              visualState={visualState}
            />
          )}
        </div>
      </div>

      {/* Subtle Bottom Translucent Control Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#040C16]/90 px-3 py-1.5 text-[10.5px]">
        <span className="text-[#8EB0CC]">
          {cameraMode === 'human'
            ? 'Tarik untuk putar 360° · scroll / tombol +/- untuk zoom bebas'
            : 'Mode Zoom Lengan aktif · tarik atau scroll untuk atur sudut pandang'}
        </span>
        {onTriggerDemoPulse && (
          <button
            type="button"
            onClick={onTriggerDemoPulse}
            className="inline-flex items-center gap-1 rounded-full border border-[#FF4D7D]/55 bg-[#FF2A5F]/18 px-2.5 py-0.5 font-semibold text-[#FF94B1] transition-colors hover:bg-[#FF2A5F]/30 hover:text-white"
          >
            <Zap className="h-3 w-3" aria-hidden="true" />
            <span>Uji Trigger</span>
          </button>
        )}
      </div>
    </section>
  );
}

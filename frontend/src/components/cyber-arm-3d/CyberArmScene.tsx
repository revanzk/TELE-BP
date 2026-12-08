import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, createPortal, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Grid, Html, OrbitControls, useGLTF } from '@react-three/drei';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import * as THREE from 'three';
import type { CyberArmVisualState } from '@/lib/types/telemetry';
import {
  computeCardiacBeat,
  createHologramBodyMaterial,
  HolographicChamberStage,
  HolographicHeartSystem,
  TronNeonFloor,
} from './HologramRig';

export type BuiltinModelPreset = 'blue_diagram' | 'gigachad';

export interface CyberArmSceneProps {
  modelPreset: BuiltinModelPreset;
  customGlbUrl: string | null;
  pressure: number;
  visualState: CyberArmVisualState;
  isTesting: boolean;
  reducedMotion: boolean;
  cameraMode: 'human' | 'arm';
  cameraActionId: number;
  zoomStepRequest: { id: number; delta: number };
  paused: boolean;
}

interface PresetAnatomyConfig {
  url: string;
  cuffPos: [number, number, number];
  cuffRot: [number, number, number];
  cuffRadius: number;
  cuffSleeveHeight: number;
  scanRingRadius: number;
  scanRingRest: [number, number, number];
  scanRingOffset: [number, number, number];
  armFocus: [number, number, number];
  handFocus: [number, number, number];
  veinPoints: [number, number, number][];
}

const PRESET_CONFIGS: Record<BuiltinModelPreset, PresetAnatomyConfig> = {
  blue_diagram: {
    url: '/models/blue_diagram_human.glb?v=1',
    cuffPos: [0.238, 1.254, -0.047],
    cuffRot: [0.078, 0.0, 0.275],
    cuffRadius: 0.064,
    cuffSleeveHeight: 0.142,
    scanRingRadius: 0.068,
    scanRingRest: [0.296, 1.03, -0.052],
    scanRingOffset: [-0.008, 0.0, -0.042],
    armFocus: [0.242, 1.25, -0.045],
    handFocus: [0.335, 0.90, -0.015],
    veinPoints: [
      [0.244, 1.242, -0.002],
      [0.284, 1.120, -0.012],
      [0.312, 0.992, -0.006],
      [0.352, 0.878, 0.022],
    ],
  },
  gigachad: {
    url: '/models/gigachad.glb?v=360-4',
    cuffPos: [0.242, 1.252, -0.004],
    cuffRot: [-0.12, 0.0, 0.20],
    cuffRadius: 0.082,
    cuffSleeveHeight: 0.145,
    scanRingRadius: 0.084,
    scanRingRest: [0.252, 1.03, 0.038],
    scanRingOffset: [-0.006, 0.0, -0.048],
    armFocus: [0.242, 1.255, 0.005],
    handFocus: [0.225, 0.9, 0.09],
    veinPoints: [
      [0.244, 1.24, 0.052],
      [0.272, 1.11, 0.068],
      [0.246, 0.98, 0.098],
      [0.224, 0.87, 0.125],
    ],
  },
};

const STATE_ACCENT: Record<
  CyberArmVisualState,
  { color: string; emissiveIntensity: number }
> = {
  offline: { color: '#3E5573', emissiveIntensity: 0.2 },
  standby: { color: '#00E5FF', emissiveIntensity: 0.95 },
  active_inflating: { color: '#00F5D4', emissiveIntensity: 1.75 },
  triggered_limit: { color: '#FF2A5F', emissiveIntensity: 2.8 },
  signal_degraded: { color: '#F5A623', emissiveIntensity: 1.3 },
};

interface FocusRefs {
  armCenter: THREE.Vector3;
  handPos: THREE.Vector3;
  bodyCenterY: number;
  ready: boolean;
}

function findBone(map: Record<string, THREE.Object3D>, candidates: string[]): THREE.Object3D | undefined {
  for (const name of candidates) {
    if (map[name]) return map[name];
  }
  const lowerEntries = Object.entries(map).map(([k, v]) => [k.toLowerCase(), v] as const);
  for (const candidate of candidates) {
    const needle = candidate.toLowerCase();
    const hit = lowerEntries.find(([k]) => k === needle || k.endsWith(`:${needle}`) || k.includes(needle));
    if (hit) return hit[1];
  }
  return undefined;
}

/**
 * Full 360° unrestricted OrbitControls + deterministic auto-zoom rig:
 * - Wide shot shows full 360° sculpted model
 * - Auto-zooms smoothly straight onto left bicep cuff & forearm during testing
 * - Yields immediately on wheel or drag so user can orbit 360° and zoom freely
 */
function CameraRig({
  cameraMode,
  cameraActionId,
  zoomStepRequest,
  reducedMotion,
  focusRefs,
}: {
  cameraMode: 'human' | 'arm';
  cameraActionId: number;
  zoomStepRequest: { id: number; delta: number };
  reducedMotion: boolean;
  focusRefs: React.MutableRefObject<FocusRefs>;
}) {
  const { camera, gl } = useThree();
  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const transitionRemaining = useRef(0);
  const goalPos = useRef(new THREE.Vector3(0.18, 0.98, 3.75));
  const goalLook = useRef(new THREE.Vector3(0.0, 0.91, 0.0));
  const lastZoomReqId = useRef(0);

  useEffect(() => {
    transitionRemaining.current = reducedMotion ? 0.05 : 1.35;
  }, [cameraMode, cameraActionId, reducedMotion]);

  useEffect(() => {
    const dom = gl.domElement;
    const cancelTransition = () => {
      transitionRemaining.current = 0;
    };
    dom.addEventListener('wheel', cancelTransition, { passive: true });
    dom.addEventListener('pointerdown', cancelTransition, { passive: true });
    return () => {
      dom.removeEventListener('wheel', cancelTransition);
      dom.removeEventListener('pointerdown', cancelTransition);
    };
  }, [gl]);

  useEffect(() => {
    if (zoomStepRequest.id === 0 || zoomStepRequest.id === lastZoomReqId.current) return;
    lastZoomReqId.current = zoomStepRequest.id;
    const controls = controlsRef.current;
    if (!controls) return;

    transitionRemaining.current = 0;
    const offset = camera.position.clone().sub(controls.target);
    const nextDist = THREE.MathUtils.clamp(offset.length() * zoomStepRequest.delta, 0.32, 5.4);
    offset.setLength(nextDist);
    camera.position.copy(controls.target).add(offset);
    controls.update();
  }, [zoomStepRequest, camera]);

  useFrame((_state, delta) => {
    const controls = controlsRef.current;
    if (!controls || transitionRemaining.current <= 0) return;

    if (cameraMode === 'human') {
      const cy = focusRefs.current.bodyCenterY || 0.91;
      goalPos.current.set(0.18, cy + 0.07, 3.75);
      goalLook.current.set(0.0, cy, 0.0);
    } else if (focusRefs.current.ready) {
      const focusPoint = focusRefs.current.armCenter
        .clone()
        .lerp(focusRefs.current.handPos, 0.22);
      focusPoint.y += 0.04;
      goalLook.current.copy(focusPoint);
      goalPos.current.set(
        focusPoint.x + 0.26,
        focusPoint.y + 0.12,
        focusPoint.z + 0.98,
      );
    } else {
      return;
    }

    const smooth = reducedMotion ? 1 : 1 - Math.exp(-delta * 5.2);
    camera.position.lerp(goalPos.current, smooth);
    controls.target.lerp(goalLook.current, smooth);
    controls.update();

    transitionRemaining.current = Math.max(0, transitionRemaining.current - delta);
    if (
      camera.position.distanceTo(goalPos.current) < 0.01 &&
      controls.target.distanceTo(goalLook.current) < 0.01
    ) {
      transitionRemaining.current = 0;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableZoom
      enableRotate
      enablePan={false}
      zoomSpeed={1.15}
      minDistance={0.32}
      maxDistance={5.4}
      minPolarAngle={Math.PI * 0.12}
      maxPolarAngle={Math.PI * 0.82}
    />
  );
}

/**
 * 3D Reactive Cyberpunk Blood-Pressure Cuff + ESP32/HX710B Pod + Crimson Shockwave
 */
function ReactiveCuff3D({
  position,
  rotation,
  radius,
  sleeveHeight,
  pressure,
  visualState,
  reducedMotion,
  holographic = false,
  onHover,
}: {
  position: [number, number, number];
  rotation: [number, number, number];
  radius: number;
  sleeveHeight: number;
  pressure: number;
  visualState: CyberArmVisualState;
  reducedMotion: boolean;
  holographic?: boolean;
  onHover: (part: 'cuff' | 'sensor' | null) => void;
}) {
  const cuffRef = useRef<THREE.Group>(null);
  const shockwaveRef = useRef<THREE.Mesh>(null);
  const normalizedPressure = useMemo(() => Math.min(1.25, Math.max(0, pressure / 180)), [pressure]);
  const accent = STATE_ACCENT[visualState];
  const accentColor = useMemo(() => new THREE.Color(accent.color), [accent.color]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const isActive = visualState === 'active_inflating' || visualState === 'triggered_limit';
    const isTriggered = visualState === 'triggered_limit';

    if (cuffRef.current) {
      const expand = 1 + normalizedPressure * 0.2;
      const pulse =
        !reducedMotion && isActive ? Math.sin(t * (isTriggered ? 9.5 : 4.5)) * 0.02 : 0;
      const targetScale = expand + pulse;
      cuffRef.current.scale.x = THREE.MathUtils.lerp(
        cuffRef.current.scale.x,
        targetScale,
        Math.min(1, delta * 8),
      );
      cuffRef.current.scale.z = THREE.MathUtils.lerp(
        cuffRef.current.scale.z,
        targetScale,
        Math.min(1, delta * 8),
      );
    }

    if (shockwaveRef.current) {
      if (isTriggered && !reducedMotion) {
        const wave = (t * 1.9) % 1;
        const s = 1 + wave * 1.6;
        shockwaveRef.current.visible = true;
        shockwaveRef.current.scale.set(s, s, 1);
        (shockwaveRef.current.material as THREE.MeshBasicMaterial).opacity = (1 - wave) * 0.88;
      } else if (isTriggered && reducedMotion) {
        shockwaveRef.current.visible = true;
        shockwaveRef.current.scale.set(1.3, 1.3, 1);
        (shockwaveRef.current.material as THREE.MeshBasicMaterial).opacity = 0.65;
      } else {
        shockwaveRef.current.visible = false;
      }
    }
  });

  return (
    <group
      ref={cuffRef}
      position={position}
      rotation={rotation}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover('cuff');
      }}
      onPointerOut={() => onHover(null)}
    >
      <mesh castShadow={!holographic}>
        <cylinderGeometry args={[radius, radius * 0.93, sleeveHeight, 40]} />
        <meshStandardMaterial
          color={holographic ? '#041C2E' : '#0B1320'}
          roughness={holographic ? 0.25 : 0.68}
          metalness={holographic ? 0.55 : 0.32}
          transparent={holographic}
          opacity={holographic ? 0.62 : 1}
          emissive={accentColor}
          emissiveIntensity={
            visualState === 'offline'
              ? holographic
                ? 0.25
                : 0.04
              : (holographic ? 0.45 : 0.2) + normalizedPressure * 0.35
          }
        />
      </mesh>

      {[-0.36, 0, 0.36].map((frac, idx) => (
        <mesh key={idx} position={[0, sleeveHeight * frac, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[radius * 1.03, radius * 0.055, 12, 44]} />
          <meshStandardMaterial
            color={accentColor}
            emissive={accentColor}
            emissiveIntensity={accent.emissiveIntensity}
          />
        </mesh>
      ))}

      <group
        position={[radius * 0.82, 0, radius * 0.65]}
        rotation={[0, 0.85, 0]}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover('sensor');
        }}
        onPointerOut={() => onHover(null)}
      >
        <mesh castShadow>
          <boxGeometry args={[radius * 0.72, sleeveHeight * 0.54, radius * 0.32]} />
          <meshStandardMaterial color="#142033" metalness={0.78} roughness={0.26} />
        </mesh>
        <mesh position={[0, sleeveHeight * 0.06, radius * 0.17]}>
          <boxGeometry args={[radius * 0.22, sleeveHeight * 0.28, radius * 0.05]} />
          <meshStandardMaterial
            color={accentColor}
            emissive={accentColor}
            emissiveIntensity={accent.emissiveIntensity * 1.5}
          />
        </mesh>
      </group>

      <mesh ref={shockwaveRef} rotation={[Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[radius * 1.2, radius * 1.46, 48]} />
        <meshBasicMaterial
          color="#FF2A5F"
          transparent
          opacity={0.78}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

/**
 * Full 360° 3D Sculpted Medical Blue Diagram / Preserved Archive GLB
 * with exact 3D-fitted reactive cuff on the left bicep, arterial pulse stream, and bio-scan ring.
 */
function Full360HumanGlb({
  modelUrl,
  isBuiltinPreset,
  isHologramMode,
  anatomy,
  pressure,
  visualState,
  isTesting,
  reducedMotion,
  focusRefs,
}: {
  modelUrl: string;
  isBuiltinPreset: boolean;
  isHologramMode: boolean;
  anatomy: PresetAnatomyConfig;
  pressure: number;
  visualState: CyberArmVisualState;
  isTesting: boolean;
  reducedMotion: boolean;
  focusRefs: React.MutableRefObject<FocusRefs>;
}) {
  const gltf = useGLTF(modelUrl);
  const rootRef = useRef<THREE.Group>(null);
  const scanRingRef = useRef<THREE.Mesh>(null);
  const pulseOrbRef = useRef<THREE.Mesh>(null);
  const [hoveredPart, setHoveredPart] = useState<'cuff' | 'sensor' | null>(null);

  const holoBodyMat = useMemo(
    () => (isHologramMode ? createHologramBodyMaterial() : null),
    [isHologramMode],
  );

  useEffect(() => {
    return () => {
      holoBodyMat?.dispose();
    };
  }, [holoBodyMat]);

  const { clonedScene, normScale, yOffset } = useMemo(() => {
    const cloned = cloneSkeleton(gltf.scene);
    cloned.updateMatrixWorld(true);
    cloned.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        if (holoBodyMat) {
          mesh.material = holoBodyMat;
          mesh.castShadow = false;
          mesh.receiveShadow = false;
        } else {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      }
    });
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    box.getSize(size);
    const height = size.y > 0.01 ? size.y : 1.82;
    const scale = 1.82 / height;
    return { clonedScene: cloned, normScale: scale, yOffset: -box.min.y * scale };
  }, [gltf.scene, holoBodyMat]);

  const { leftArmBone, leftForeArmBone, leftHandBone, armBoneLen } = useMemo(() => {
    const map: Record<string, THREE.Object3D> = {};
    clonedScene.traverse((obj) => {
      if (obj.name) map[obj.name] = obj;
    });
    const la = findBone(map, ['LeftArm', 'mixamorig:LeftArm', 'upper_arm.L', 'Arm_L']);
    const lfa = findBone(map, ['LeftForeArm', 'mixamorig:LeftForeArm', 'forearm.L', 'ForeArm_L']);
    const lh = findBone(map, ['LeftHand', 'mixamorig:LeftHand', 'hand.L', 'Hand_L']);
    const armLen = lfa && lfa.position.length() > 0.001 ? lfa.position.length() : 0.27;
    return { leftArmBone: la, leftForeArmBone: lfa, leftHandBone: lh, armBoneLen: armLen };
  }, [clonedScene]);

  const accent = STATE_ACCENT[visualState];
  const accentColor = useMemo(() => new THREE.Color(accent.color), [accent.color]);
  const normalizedPressure = useMemo(() => Math.min(1.25, Math.max(0, pressure / 180)), [pressure]);

  // Exact 3D forearm arterial path matched to the active 3D model preset
  const forearmCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3(
        anatomy.veinPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      ),
    [anatomy],
  );

  const forearmVeinGeo = useMemo(
    () => new THREE.TubeGeometry(forearmCurve, 32, 0.0055, 8, false),
    [forearmCurve],
  );

  const tmpA = useMemo(() => new THREE.Vector3(), []);
  const tmpF = useMemo(() => new THREE.Vector3(), []);
  const tmpH = useMemo(() => new THREE.Vector3(), []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const isActive = visualState === 'active_inflating' || visualState === 'triggered_limit';
    const isTriggered = visualState === 'triggered_limit';

    // Animate translucent hologram shader uniforms synced to live telemetry & heartbeat
    if (holoBodyMat) {
      const bpm = isTriggered ? 124 : isActive ? 94 + Math.min(24, pressure * 0.13) : 70;
      const beat = reducedMotion ? 0.15 : computeCardiacBeat(t, bpm);
      holoBodyMat.uniforms.uTime.value = reducedMotion ? 0 : t;
      holoBodyMat.uniforms.uPulse.value = beat;
      holoBodyMat.uniforms.uGlitch.value = reducedMotion
        ? 0
        : isTriggered
          ? 0.85
          : visualState === 'signal_degraded'
            ? 0.48
            : 0.05;
      if (isTriggered) {
        holoBodyMat.uniforms.uPrimaryColor.value.set('#2894FF');
        holoBodyMat.uniforms.uRimColor.value.set('#FF5E8A');
        holoBodyMat.uniforms.uIntensity.value = 1.38;
      } else if (visualState === 'active_inflating') {
        holoBodyMat.uniforms.uPrimaryColor.value.set('#00D8FF');
        holoBodyMat.uniforms.uRimColor.value.set('#7CFFF0');
        holoBodyMat.uniforms.uIntensity.value = 1.28;
      } else if (visualState === 'signal_degraded') {
        holoBodyMat.uniforms.uPrimaryColor.value.set('#14A8E0');
        holoBodyMat.uniforms.uRimColor.value.set('#FFD178');
        holoBodyMat.uniforms.uIntensity.value = 1.15;
      } else {
        holoBodyMat.uniforms.uPrimaryColor.value.set('#0AC4FF');
        holoBodyMat.uniforms.uRimColor.value.set('#A4F9FF');
        holoBodyMat.uniforms.uIntensity.value = 1.2;
      }
    }

    // Subtle organic breathing on the whole 3D figure
    if (rootRef.current && !reducedMotion) {
      const breath = Math.sin(t * (isTriggered ? 3.8 : 1.45)) * 0.0055;
      rootRef.current.scale.set(1 + breath * 0.35, 1 + breath, 1 + breath * 0.35);
    }

    // Update focus targets for CameraRig auto-zoom
    focusRefs.current.bodyCenterY = 0.91;
    if (!isBuiltinPreset && leftArmBone && leftForeArmBone) {
      leftArmBone.getWorldPosition(tmpA);
      leftForeArmBone.getWorldPosition(tmpF);
      if (leftHandBone) leftHandBone.getWorldPosition(tmpH);
      else tmpH.copy(tmpF).add(new THREE.Vector3(0.12, -0.15, 0.08));
      focusRefs.current.armCenter.copy(tmpA).lerp(tmpF, 0.5);
      focusRefs.current.handPos.copy(tmpH);
      focusRefs.current.ready = true;
    } else {
      focusRefs.current.armCenter.set(...anatomy.armFocus);
      focusRefs.current.handPos.set(...anatomy.handFocus);
      focusRefs.current.ready = true;
    }

    // Holographic scan ring gliding along the real 3D forearm
    if (scanRingRef.current) {
      if (visualState === 'offline' || reducedMotion) {
        scanRingRef.current.position.set(...anatomy.scanRingRest);
      } else {
        const speed = isTriggered ? 2.1 : isActive ? 1.2 : 0.4;
        const frac = (t * speed) % 1;
        const pt = forearmCurve.getPointAt(frac);
        scanRingRef.current.position.set(
          pt.x + anatomy.scanRingOffset[0],
          pt.y + anatomy.scanRingOffset[1],
          pt.z + anatomy.scanRingOffset[2],
        );
      }
    }

    // Pulsing arterial pressure orb moving down the forearm vein
    if (pulseOrbRef.current) {
      if (visualState === 'offline' || reducedMotion) {
        pulseOrbRef.current.visible = false;
      } else {
        pulseOrbRef.current.visible = true;
        const speed = isTriggered ? 2.6 : isActive ? 1.5 : 0.55;
        const frac = (t * speed) % 1;
        pulseOrbRef.current.position.copy(forearmCurve.getPointAt(frac));
      }
    }
  });

  return (
    <group ref={rootRef}>
      <group position={[0, yOffset, 0]} scale={[normScale, normScale, normScale]}>
        <primitive object={clonedScene} />

        {/* If uploaded .glb has a skeleton, bind cuff directly to its LeftArm bone */}
        {!isBuiltinPreset &&
          leftArmBone &&
          createPortal(
            <ReactiveCuff3D
              position={[0, armBoneLen * 0.48, 0]}
              rotation={[0, 0, 0]}
              radius={armBoneLen * 0.27}
              sleeveHeight={armBoneLen * 0.44}
              pressure={pressure}
              visualState={visualState}
              reducedMotion={reducedMotion}
              onHover={setHoveredPart}
            />,
            leftArmBone,
          )}
      </group>

      {/* Beating Holographic 3D Heart + Internal Arterial Tree visible right inside the translucent chest */}
      {isHologramMode && (
        <HolographicHeartSystem
          visualState={visualState}
          pressure={pressure}
          reducedMotion={reducedMotion}
          isActive={isTesting}
        />
      )}

      {/* Fit 3D cuff & glowing vein to exact 3D bicep/forearm for built-in presets or unrigged .glb */}
      {(isBuiltinPreset || !leftArmBone) && (
        <>
          <ReactiveCuff3D
            position={anatomy.cuffPos}
            rotation={anatomy.cuffRot}
            radius={anatomy.cuffRadius}
            sleeveHeight={anatomy.cuffSleeveHeight}
            pressure={pressure}
            visualState={visualState}
            reducedMotion={reducedMotion}
            holographic={isHologramMode}
            onHover={setHoveredPart}
          />

          <mesh geometry={forearmVeinGeo}>
            <meshStandardMaterial
              color={accentColor}
              emissive={accentColor}
              emissiveIntensity={visualState === 'offline' ? 0.06 : accent.emissiveIntensity * 1.1}
              transparent
              opacity={visualState === 'offline' ? 0.18 : 0.85}
            />
          </mesh>

          <mesh ref={pulseOrbRef} visible={false}>
            <sphereGeometry args={[0.013, 14, 14]} />
            <meshBasicMaterial color={accentColor} />
          </mesh>

          <mesh
            ref={scanRingRef}
            position={anatomy.scanRingRest}
            rotation={[Math.PI / 2, anatomy.cuffRot[2] * 0.5, 0]}
          >
            <torusGeometry args={[anatomy.scanRingRadius, 0.0038, 10, 44]} />
            <meshBasicMaterial
              color={accentColor}
              transparent
              opacity={visualState === 'offline' ? 0.16 : 0.82}
            />
          </mesh>
        </>
      )}

      {hoveredPart && (
        <Html position={[0.38, 1.32, 0.12]} distanceFactor={2.4}>
          <div className="pointer-events-none whitespace-nowrap border border-[#00E5FF]/60 bg-[#070B12]/95 px-2.5 py-1.5 text-[11px] text-[#E8F0F8] shadow-lg">
            {hoveredPart === 'sensor' ? (
              <>
                <div className="font-semibold text-[#00E5FF]">Modul ESP32 + HX710B</div>
                <div className="font-mono-tabular text-[#8BA0B8]">
                  Tekanan: {pressure.toFixed(1)} · Status: {visualState}
                </div>
              </>
            ) : (
              <>
                <div className="font-semibold text-[#00E5FF]">Manset Lengan Atas 360°</div>
                <div className="font-mono-tabular text-[#8BA0B8]">
                  Inflasi: +{Math.round(normalizedPressure * 20)}%
                </div>
              </>
            )}
          </div>
        </Html>
      )}
    </group>
  );
}

useGLTF.preload(PRESET_CONFIGS.blue_diagram.url);

export default function CyberArmScene({
  modelPreset,
  customGlbUrl,
  pressure,
  visualState,
  isTesting,
  reducedMotion,
  cameraMode,
  cameraActionId,
  zoomStepRequest,
  paused,
}: CyberArmSceneProps) {
  const accentHex = STATE_ACCENT[visualState].color;
  const anatomy = PRESET_CONFIGS[modelPreset];
  const focusRefs = useRef<FocusRefs>({
    armCenter: new THREE.Vector3(...anatomy.armFocus),
    handPos: new THREE.Vector3(...anatomy.handFocus),
    bodyCenterY: 0.91,
    ready: true,
  });

  const activeUrl = customGlbUrl ?? anatomy.url;
  const isHologramMode = !customGlbUrl && modelPreset === 'blue_diagram';

  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={paused ? 'demand' : 'always'}
      camera={{ position: [0.18, 0.98, 3.75], fov: 35, near: 0.04, far: 40 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <color attach="background" args={[isHologramMode ? '#02060B' : '#070B12']} />
      <fog attach="fog" args={[isHologramMode ? '#02060B' : '#070B12', 4.6, 11.2]} />

      {isHologramMode ? (
        <>
          {/* Futuristic dark holographic projection chamber lighting */}
          <ambientLight intensity={0.28} color="#4AB8E8" />
          <directionalLight position={[2.0, 3.2, 2.8]} intensity={0.65} color="#7EEBFF" />
          <directionalLight position={[-2.2, 2.4, -2.6]} intensity={0.85} color="#00C8FF" />
          <pointLight
            position={[0.85, 1.25, 1.05]}
            intensity={visualState === 'triggered_limit' ? 3.2 : 1.4}
            color={accentHex}
          />
        </>
      ) : (
        <>
          {/* 360° Studio Key + Back Rim Lighting for solid archive / custom GLB models */}
          <ambientLight intensity={0.85} color="#E6EEF7" />
          <directionalLight position={[2.2, 3.6, 3.2]} intensity={1.45} color="#FFF6EE" castShadow />
          <directionalLight position={[-2.2, 2.6, -2.8]} intensity={1.25} color="#7CE8FF" />
          <pointLight
            position={[0.9, 1.2, 1.0]}
            intensity={visualState === 'triggered_limit' ? 3.5 : 1.35}
            color={accentHex}
          />
        </>
      )}

      <Full360HumanGlb
        key={`${activeUrl}-${isHologramMode ? 'holo' : 'solid'}`}
        modelUrl={activeUrl}
        isBuiltinPreset={!customGlbUrl}
        isHologramMode={isHologramMode}
        anatomy={anatomy}
        pressure={pressure}
        visualState={visualState}
        isTesting={isTesting}
        reducedMotion={reducedMotion}
        focusRefs={focusRefs}
      />

      {isHologramMode ? (
        <>
          <HolographicChamberStage visualState={visualState} reducedMotion={reducedMotion} />
          <TronNeonFloor
            active={isTesting || visualState === 'active_inflating' || visualState === 'triggered_limit'}
            visualState={visualState}
            reducedMotion={reducedMotion}
            isHologramMode={true}
          />
          <Grid
            position={[0, -0.056, 0]}
            args={[14, 14]}
            cellSize={0.42}
            cellThickness={0.45}
            cellColor="#082438"
            sectionSize={1.68}
            sectionThickness={0.9}
            sectionColor={visualState === 'triggered_limit' ? '#4F1226' : '#0B4968'}
            fadeDistance={7.5}
            fadeStrength={2.2}
          />
        </>
      ) : (
        <>
          <TronNeonFloor
            active={isTesting || visualState === 'active_inflating' || visualState === 'triggered_limit'}
            visualState={visualState}
            reducedMotion={reducedMotion}
            isHologramMode={false}
          />
          <Grid
            position={[0, 0.002, 0]}
            args={[10, 10]}
            cellSize={0.35}
            cellThickness={0.6}
            cellColor="#132238"
            sectionSize={1.4}
            sectionThickness={1}
            sectionColor={visualState === 'triggered_limit' ? '#5E152A' : '#0E3B52'}
            fadeDistance={7}
            fadeStrength={1.6}
          />
          <ContactShadows position={[0, 0.001, 0]} opacity={0.55} scale={4.5} blur={2.2} far={2.5} />
        </>
      )}

      <CameraRig
        cameraMode={cameraMode}
        cameraActionId={cameraActionId}
        zoomStepRequest={zoomStepRequest}
        reducedMotion={reducedMotion}
        focusRefs={focusRefs}
      />
    </Canvas>
  );
}

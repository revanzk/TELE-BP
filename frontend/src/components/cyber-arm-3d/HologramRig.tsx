import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { CyberArmVisualState } from '@/lib/types/telemetry';

export const HOLO_HEART_GLB_URL = '/models/holo_heart.glb?v=1';

const HOLO_BODY_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uGlitch;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 pos = position;
    vec4 worldPos = modelMatrix * vec4(pos, 1.0);

    // Subtle futuristic hologram horizontal jitter when alert/glitch active
    float glitchWave = sin(worldPos.y * 42.0 - uTime * 24.0) * sin(uTime * 11.0);
    float glitchMask = smoothstep(0.92, 0.99, abs(glitchWave)) * uGlitch;
    worldPos.x += glitchMask * 0.012 * sign(glitchWave);

    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const HOLO_BODY_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uPrimaryColor;
  uniform vec3 uRimColor;
  uniform float uIntensity;
  uniform float uPulse;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 norm = normalize(vWorldNormal);

    // Double-sided Fresnel: glowing edges, completely see-through interior!
    float ndv = clamp(abs(dot(viewDir, norm)), 0.0, 1.0);
    float edge = max(1.0 - ndv, 0.0);
    float fresnel = pow(edge, 2.3);
    float hotRim = pow(edge, 5.0);

    // Fine 3D volumetric holographic grid (horizontal + vertical projection lattice)
    float hLine = smoothstep(0.90, 0.99, abs(sin(vWorldPos.y * 74.0)));
    float vLine = smoothstep(0.93, 0.995, abs(sin(vWorldPos.x * 78.0))) * 0.65
                + smoothstep(0.93, 0.995, abs(sin(vWorldPos.z * 78.0))) * 0.35;
    float grid = clamp(hLine * 0.55 + vLine * 0.45, 0.0, 1.0);

    // High-frequency projector scanlines drifting softly upward
    float scanMicro = 0.82 + 0.18 * sin(vWorldPos.y * 230.0 - uTime * 4.5);

    // Upward volumetric hologram scan sweep band
    float sweepY = mod(uTime * 0.42, 2.2) - 0.18;
    float sweepBand = exp(-pow((vWorldPos.y - sweepY) * 7.5, 2.0)) * 0.55;

    // Ground-projector energy concentration near ankles & feet (matching humahologram.webp)
    float emitterGlow = exp(-max(vWorldPos.y, 0.0) * 3.8) * 0.55;

    // Subtle vertical shimmer rays
    float rays = 0.9 + 0.1 * sin(vWorldPos.x * 55.0 + uTime * 1.4);

    // Combine translucent holographic energy
    float coreEnergy = 0.045 + grid * 0.16 + sweepBand * 0.25 + emitterGlow * 0.22;
    float totalGlow = (coreEnergy + fresnel * 0.92 + hotRim * 0.85) * scanMicro * rays;
    totalGlow *= (0.95 + uPulse * 0.14) * uIntensity;

    vec3 col = mix(uPrimaryColor, uRimColor, clamp(fresnel * 0.85 + hotRim * 0.6 + sweepBand * 0.5, 0.0, 1.0));
    col += uRimColor * hotRim * 0.65;

    // Keep alpha low in center so the body is genuinely see-through (heart visible right inside!)
    float alpha = clamp(coreEnergy * 0.72 + fresnel * 0.78 + hotRim * 0.35, 0.03, 0.92) * scanMicro;

    gl_FragColor = vec4(col * totalGlow, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const HOLO_HEART_VERTEX = /* glsl */ `
  uniform float uBeat;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    // Organic systolic expansion along vertex normals on every lub-dub beat
    vec3 displaced = position + normal * (uBeat * 0.0085);
    vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const HOLO_HEART_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uBeat;
  uniform vec3 uCoreColor;
  uniform vec3 uRimColor;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 norm = normalize(vWorldNormal);
    float ndv = clamp(abs(dot(viewDir, norm)), 0.0, 1.0);
    float edge = max(1.0 - ndv, 0.0);
    float fresnel = pow(edge, 2.0);
    float hotRim = pow(edge, 4.2);

    float scan = 0.84 + 0.16 * sin(vWorldPos.y * 320.0 - uTime * 7.0);
    float pulseBoost = 1.0 + uBeat * 1.15;

    vec3 col = mix(uCoreColor, uRimColor, clamp(fresnel * 0.75 + uBeat * 0.25, 0.0, 1.0));
    col += vec3(1.0, 0.88, 0.94) * hotRim * (0.45 + uBeat * 0.55);

    float alpha = clamp(0.32 + fresnel * 0.65 + uBeat * 0.22, 0.25, 0.96) * scan;
    gl_FragColor = vec4(col * (0.95 + fresnel * 0.85) * pulseBoost * scan, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const PROJECTION_CONE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const PROJECTION_CONE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float edgeFade = pow(clamp(abs(dot(viewDir, normalize(vWorldNormal))), 0.0, 1.0), 0.65);

    // Smooth vertical fade from bright emitter ring at bottom (vUv.y = 0) up into air
    float verticalFade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.4);

    // Subtle vertical holographic light beams rising from the projector base
    float beamAngle = vUv.x * 6.2831853;
    float beams = 0.55
      + 0.25 * sin(beamAngle * 14.0 + uTime * 0.5)
      + 0.20 * sin(beamAngle * 29.0 - uTime * 0.9);

    float alpha = verticalFade * edgeFade * beams * 0.22;
    gl_FragColor = vec4(uColor * (1.25 * verticalFade + 0.35), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const BACKDROP_GLOW_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BACKDROP_GLOW_FRAGMENT = /* glsl */ `
  uniform vec3 uAccent;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec2 centered = (vUv - vec2(0.5, 0.48)) * vec2(1.15, 0.92);
    float dist = length(centered);
    float aura = exp(-dist * dist * 5.2) * 0.26;
    float verticalCol = exp(-pow((vUv.x - 0.5) * 4.2, 2.0)) * smoothstep(0.0, 0.85, 1.0 - vUv.y) * 0.11;
    float shimmer = 0.94 + 0.06 * sin(uTime * 1.1);
    vec3 col = mix(vec3(0.008, 0.022, 0.042), uAccent, (aura + verticalCol) * shimmer);
    gl_FragColor = vec4(col, clamp((aura + verticalCol) * 1.4, 0.0, 0.85));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createHologramBodyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPrimaryColor: { value: new THREE.Color('#0CC8FF') },
      uRimColor: { value: new THREE.Color('#9BF6FF') },
      uIntensity: { value: 1.18 },
      uPulse: { value: 0 },
      uGlitch: { value: 0.08 },
    },
    vertexShader: HOLO_BODY_VERTEX,
    fragmentShader: HOLO_BODY_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Realistic double-peak "Lub-Dub" cardiac pulse envelope in [0, 1].
 */
export function computeCardiacBeat(elapsedSec: number, bpm: number): number {
  const period = 60 / Math.max(40, bpm);
  const phase = (elapsedSec % period) / period;
  const lub = Math.exp(-Math.pow((phase - 0.14) / 0.055, 2));
  const dub = 0.62 * Math.exp(-Math.pow((phase - 0.31) / 0.065, 2));
  return Math.min(1, lub + dub);
}

/**
 * Glowing 3D Anatomical Holographic Heart inside the chest + internal subclavian/brachial artery
 * routing directly to the BP cuff on the left upper arm.
 */
export function HolographicHeartSystem({
  visualState,
  pressure,
  reducedMotion,
  isActive = false,
}: {
  visualState: CyberArmVisualState;
  pressure: number;
  reducedMotion: boolean;
  isActive?: boolean;
}) {
  const heartGltf = useGLTF(HOLO_HEART_GLB_URL);
  const heartGroupRef = useRef<THREE.Group>(null);
  const coreLightRef = useRef<THREE.PointLight>(null);
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const arterialPacketRef = useRef<THREE.Mesh>(null);

  const heartMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uBeat: { value: 0 },
          uCoreColor: { value: new THREE.Color('#FF2A6D') },
          uRimColor: { value: new THREE.Color('#66F3FF') },
        },
        vertexShader: HOLO_HEART_VERTEX,
        fragmentShader: HOLO_HEART_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [],
  );

  const heartScene = useMemo(() => {
    const cloned = heartGltf.scene.clone(true);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).material = heartMat;
      }
    });
    return cloned;
  }, [heartGltf.scene, heartMat]);

  useEffect(() => {
    return () => {
      heartMat.dispose();
    };
  }, [heartMat]);

  // Anatomical subclavian -> axillary -> brachial artery connecting heart arch to left bicep BP cuff!
  const arteryCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.018, 1.385, -0.004),
        new THREE.Vector3(0.095, 1.430, -0.014),
        new THREE.Vector3(0.185, 1.385, -0.032),
        new THREE.Vector3(0.238, 1.265, -0.046),
      ]),
    [],
  );

  const arteryGeo = useMemo(() => new THREE.TubeGeometry(arteryCurve, 32, 0.0052, 8, false), [arteryCurve]);

  useEffect(() => {
    return () => {
      arteryGeo.dispose();
    };
  }, [arteryGeo]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const isTriggered = visualState === 'triggered_limit';
    const isInflating = visualState === 'active_inflating' || isTriggered;
    const heartRunning = isActive || isInflating;
    const bpm = isTriggered ? 124 : isInflating ? 94 + Math.min(24, pressure * 0.13) : 70;
    const beat = !heartRunning ? 0 : reducedMotion ? 0.25 : computeCardiacBeat(t, bpm);

    heartMat.uniforms.uTime.value = heartRunning ? t : 0;
    heartMat.uniforms.uBeat.value = beat;
    if (isTriggered) {
      heartMat.uniforms.uCoreColor.value.set('#FF1E56');
      heartMat.uniforms.uRimColor.value.set('#FF99B8');
    } else if (visualState === 'active_inflating') {
      heartMat.uniforms.uCoreColor.value.set('#FF3370');
      heartMat.uniforms.uRimColor.value.set('#44FFE8');
    } else {
      heartMat.uniforms.uCoreColor.value.set('#FF2D6B');
      heartMat.uniforms.uRimColor.value.set('#6CF4FF');
    }

    if (heartGroupRef.current) {
      const s = 1.0 + beat * 0.095;
      heartGroupRef.current.scale.set(s, s, s);
    }

    if (coreLightRef.current) {
      coreLightRef.current.intensity = heartRunning
        ? 1.1 + beat * (isTriggered ? 2.4 : 1.4)
        : 0.85;
      coreLightRef.current.color.set(isTriggered ? '#FF2A5F' : '#FF477E');
    }

    if (pulseRingRef.current) {
      if (!heartRunning) {
        pulseRingRef.current.visible = false;
      } else if (reducedMotion) {
        pulseRingRef.current.visible = true;
        pulseRingRef.current.scale.set(1.15, 1.15, 1);
        (pulseRingRef.current.material as THREE.MeshBasicMaterial).opacity = 0.25;
      } else {
        pulseRingRef.current.visible = true;
        const period = 60 / bpm;
        const frac = (t % period) / period;
        const ringScale = 0.8 + frac * 1.9;
        pulseRingRef.current.scale.set(ringScale, ringScale, 1);
        (pulseRingRef.current.material as THREE.MeshBasicMaterial).opacity =
          Math.max(0, (1 - frac) * (isTriggered ? 0.65 : 0.42));
      }
    }

    if (arterialPacketRef.current) {
      if (!heartRunning || reducedMotion || visualState === 'offline') {
        arterialPacketRef.current.visible = false;
      } else {
        arterialPacketRef.current.visible = true;
        const speed = isTriggered ? 1.85 : isInflating ? 1.25 : 0.72;
        const frac = (t * speed) % 1;
        arterialPacketRef.current.position.copy(arteryCurve.getPointAt(frac));
      }
    }
  });

  const arteryHex =
    visualState === 'triggered_limit'
      ? '#FF2A5F'
      : visualState === 'active_inflating'
        ? '#00F5D4'
        : '#FF477E';

  return (
    <group>
      {/* Anatomical Beating Holographic Heart inside the center-left chest */}
      <group ref={heartGroupRef} position={[0.016, 1.325, -0.005]} rotation={[0.05, 0.18, 0.08]}>
        <primitive object={heartScene} />
      </group>

      {/* Soft internal cardiac radiance illuminating inside the see-through ribcage */}
      <pointLight
        ref={coreLightRef}
        position={[0.016, 1.325, 0.015]}
        distance={0.68}
        decay={2}
        intensity={1.5}
        color="#FF477E"
      />

      {/* Expanding holographic ECG pulse halo radiating from the heart */}
      <mesh ref={pulseRingRef} position={[0.016, 1.325, 0.012]}>
        <ringGeometry args={[0.068, 0.075, 48]} />
        <meshBasicMaterial
          color={arteryHex}
          transparent
          opacity={0.35}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Internal glowing arterial pathway from heart arch into left bicep BP cuff */}
      <mesh geometry={arteryGeo}>
        <meshBasicMaterial
          color={arteryHex}
          transparent
          opacity={0.72}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* Luminous blood-pressure pulse packet streaming from heart to left cuff */}
      <mesh ref={arterialPacketRef} visible={false}>
        <sphereGeometry args={[0.011, 12, 12]} />
        <meshBasicMaterial
          color="#FFFFFF"
          transparent
          opacity={0.95}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

/**
 * Futuristic Holographic Emitter Table, Concentric Projector Rings, Volumetric Upward Light Cone,
 * Floating Cyan Data Motes, and Deep Atmospheric Chamber Backdrop (inspired by humahologram.webp).
 */
export function HolographicChamberStage({
  visualState,
  reducedMotion,
}: {
  visualState: CyberArmVisualState;
  reducedMotion: boolean;
}) {
  const outerHudRingRef = useRef<THREE.Mesh>(null);
  const innerHudRingRef = useRef<THREE.Mesh>(null);
  const motesRef = useRef<THREE.Points>(null);

  const accentHex =
    visualState === 'triggered_limit'
      ? '#FF2A5F'
      : visualState === 'signal_degraded'
        ? '#F5A623'
        : visualState === 'active_inflating'
          ? '#00F5D4'
          : '#00D8FF';

  const coneMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color('#00D8FF') },
        },
        vertexShader: PROJECTION_CONE_VERTEX,
        fragmentShader: PROJECTION_CONE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [],
  );

  const backdropMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uAccent: { value: new THREE.Color('#083952') },
        },
        vertexShader: BACKDROP_GLOW_VERTEX,
        fragmentShader: BACKDROP_GLOW_FRAGMENT,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  // Floating holographic dust / energy motes gently drifting upward around the projection column
  const motesGeo = useMemo(() => {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = (i * 2.39996) % (Math.PI * 2);
      const radius = 0.22 + ((i * 37) % 100) / 100 * 0.72;
      const y = ((i * 53) % 100) / 100 * 2.05;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      coneMat.dispose();
      backdropMat.dispose();
      motesGeo.dispose();
    };
  }, [coneMat, backdropMat, motesGeo]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    coneMat.uniforms.uTime.value = t;
    coneMat.uniforms.uColor.value.set(accentHex);
    backdropMat.uniforms.uTime.value = t;
    backdropMat.uniforms.uAccent.value.set(
      visualState === 'triggered_limit' ? '#4A0C22' : '#0A4461',
    );

    if (!reducedMotion) {
      if (outerHudRingRef.current) {
        outerHudRingRef.current.rotation.z += delta * 0.22;
      }
      if (innerHudRingRef.current) {
        innerHudRingRef.current.rotation.z -= delta * 0.38;
      }
      if (motesRef.current) {
        const pos = motesRef.current.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) + delta * (0.14 + (i % 5) * 0.025);
          if (y > 2.05) y = 0.02;
          pos.setY(i, y);
        }
        pos.needsUpdate = true;
      }
    }
  });

  return (
    <group>
      {/* Atmospheric Futuristic Hologram Chamber Back-Glow */}
      <mesh position={[0, 1.05, -2.8]} material={backdropMat}>
        <planeGeometry args={[7.2, 5.4]} />
      </mesh>

      {/* Sleek Dark Obsidian-Metallic Futuristic Hologram Table / Emitter Plinth */}
      <group position={[0, -0.028, 0]}>
        {/* Main dark reflective holographic emitter tabletop (matching humahologram.webp) */}
        <mesh receiveShadow>
          <boxGeometry args={[2.1, 0.052, 1.65]} />
          <meshStandardMaterial
            color="#040A12"
            roughness={0.18}
            metalness={0.86}
            emissive="#021320"
            emissiveIntensity={0.35}
          />
        </mesh>
        {/* Subtle glowing edge trim around the holo-table */}
        <mesh position={[0, 0.027, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.92, 0.935, 64]} />
          <meshBasicMaterial
            color={accentHex}
            transparent
            opacity={0.14}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        {/* Dark pedestal support column beneath tabletop */}
        <mesh position={[0, -0.34, 0]}>
          <boxGeometry args={[1.35, 0.62, 1.05]} />
          <meshStandardMaterial color="#020509" roughness={0.6} metalness={0.5} />
        </mesh>
      </group>

      {/* Glowing Concentric Holographic Projector Emitter Rings directly beneath feet */}
      <group position={[0, 0.003, 0]}>
        {/* Primary razor-bright cyan emitter ring (signature visual from humahologram.webp) */}
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.325, 0.348, 72]} />
          <meshBasicMaterial
            color="#A6FAFF"
            transparent
            opacity={0.92}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>

        {/* Soft luminous glass emitter disc reflection pool */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.001, 0]}>
          <circleGeometry args={[0.33, 64]} />
          <meshBasicMaterial
            color={accentHex}
            transparent
            opacity={0.22}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>

        {/* Wide outer glow halo on polished tabletop surface */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.0015, 0]}>
          <ringGeometry args={[0.34, 0.68, 72]} />
          <meshBasicMaterial
            color={accentHex}
            transparent
            opacity={0.11}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>

        {/* Slowly rotating outer segmented telemetry HUD ring */}
        <mesh ref={outerHudRingRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
          <ringGeometry args={[0.415, 0.432, 36, 1, 0, Math.PI * 1.45]} />
          <meshBasicMaterial
            color={accentHex}
            transparent
            opacity={0.58}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Counter-rotating inner precision calibration arc */}
        <mesh ref={innerHudRingRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]}>
          <ringGeometry args={[0.255, 0.268, 48, 1, 0, Math.PI * 1.15]} />
          <meshBasicMaterial
            color="#88F6FF"
            transparent
            opacity={0.55}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* Upward Volumetric Holographic Projection Beam rising smoothly from the emitter ring */}
      <mesh position={[0, 0.88, 0]} material={coneMat}>
        <cylinderGeometry args={[0.42, 0.335, 1.76, 48, 1, true]} />
      </mesh>

      {/* Floating Cyan Holographic Energy Motes */}
      <points ref={motesRef} geometry={motesGeo}>
        <pointsMaterial
          color={accentHex}
          size={0.016}
          transparent
          opacity={0.58}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          sizeAttenuation
        />
      </points>

      {/* Subtle upward cyan bounce light from emitter pedestal illuminating underside & table */}
      <pointLight position={[0, 0.18, 0.05]} intensity={2.2} distance={2.8} decay={2} color={accentHex} />
    </group>
  );
}

const TRON_FLOOR_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TRON_FLOOR_FRAGMENT = /* glsl */ `
  uniform float uBurstTime;
  uniform vec3 uPrimaryColor;
  uniform vec3 uSecondaryColor;
  varying vec3 vWorldPos;

  float gridLine(vec2 coord, float thickness) {
    vec2 g = abs(fract(coord - 0.5) - 0.5) / fwidth(coord);
    float d = min(g.x, g.y);
    return 1.0 - min(d / thickness, 1.0);
  }

  void main() {
    if (uBurstTime < 0.0 || uBurstTime > 2.1) discard;

    vec2 xz = vWorldPos.xz;
    float r = length(xz);

    // Square Tron grid cells (minor 0.32m + major 1.28m)
    float minorGrid = gridLine(xz / 0.32, 1.35);
    float majorGrid = gridLine(xz / 1.28, 2.0);

    // Subtle square tile interior border glow
    vec2 cellFrac = abs(fract(xz / 0.32) - 0.5);
    float squareEdge = smoothstep(0.38, 0.50, max(cellFrac.x, cellFrac.y));

    // Glowing intersection nodes at square corners
    vec2 cornerDist = abs(fract(xz / 0.32 + 0.5) - 0.5);
    float nodeGlow = 1.0 - smoothstep(0.0, 0.11, length(cornerDist));

    // Exactly 2 fast Tron radial pulse waves sweeping from center (0,0) to edges (r ~ 7.6) then stopping
    float w1 = uBurstTime * 5.8;
    float w2 = (uBurstTime - 0.42) * 5.8;

    float band1 = (uBurstTime >= 0.0 && w1 <= 8.8)
      ? (smoothstep(1.15, 0.0, abs(r - w1)) + 0.35 * exp(-max(0.0, w1 - r) * 1.1) * step(r, w1))
      : 0.0;
    float band2 = (uBurstTime >= 0.42 && w2 <= 8.8)
      ? (smoothstep(1.15, 0.0, abs(r - w2)) + 0.35 * exp(-max(0.0, w2 - r) * 1.1) * step(r, w2))
      : 0.0;
    float radialWave = clamp(max(band1, band2), 0.0, 1.45);

    float envelope = 1.0 - smoothstep(1.55, 2.05, uBurstTime);
    float outerFade = 1.0 - smoothstep(4.2, 7.6, r);

    float lineEnergy = (minorGrid * 0.9 + majorGrid * 1.2 + nodeGlow * 0.8 + squareEdge * 0.14);
    float intensity = lineEnergy * radialWave * outerFade * envelope * 1.1;

    vec3 col = mix(uSecondaryColor, uPrimaryColor, clamp(radialWave * 0.85, 0.0, 1.0));
    col += vec3(0.45, 0.85, 1.0) * pow(clamp(radialWave - 0.35, 0.0, 1.0), 2.0) * (minorGrid + majorGrid) * 0.55;

    float alpha = clamp(intensity, 0.0, 0.95);
    if (alpha <= 0.005) discard;
    gl_FragColor = vec4(col * intensity, alpha);
  }
`;

/**
 * Tron-inspired neon square grid floor that fires 2 fast radial bursts from the center
 * outward to the edges when Test or Simulasi 4 Hz starts, then stops cleanly.
 */
export function TronNeonFloor({
  active,
  visualState,
  reducedMotion,
  isHologramMode,
}: {
  active: boolean;
  visualState: CyberArmVisualState;
  reducedMotion: boolean;
  isHologramMode: boolean;
}) {
  const prevActiveRef = useRef(false);
  const burstTimeRef = useRef(-1);

  const floorMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uBurstTime: { value: -1 },
          uPrimaryColor: { value: new THREE.Color('#00F0FF') },
          uSecondaryColor: { value: new THREE.Color('#197BFF') },
        },
        vertexShader: TRON_FLOOR_VERTEX,
        fragmentShader: TRON_FLOOR_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      floorMat.dispose();
    };
  }, [floorMat]);

  useFrame((_state, delta) => {
    if (active && !prevActiveRef.current) {
      burstTimeRef.current = 0;
    } else if (!active && prevActiveRef.current) {
      burstTimeRef.current = -1;
    }
    prevActiveRef.current = active;

    if (burstTimeRef.current >= 0) {
      if (reducedMotion) {
        burstTimeRef.current = 0.65;
      } else {
        burstTimeRef.current += delta;
        if (burstTimeRef.current > 2.15) {
          burstTimeRef.current = -1;
        }
      }
    }

    floorMat.uniforms.uBurstTime.value = burstTimeRef.current;

    if (visualState === 'triggered_limit') {
      floorMat.uniforms.uPrimaryColor.value.set('#FF2A6D');
      floorMat.uniforms.uSecondaryColor.value.set('#FF7A59');
    } else if (visualState === 'signal_degraded') {
      floorMat.uniforms.uPrimaryColor.value.set('#FFC145');
      floorMat.uniforms.uSecondaryColor.value.set('#FF7B29');
    } else {
      floorMat.uniforms.uPrimaryColor.value.set('#00F2FF');
      floorMat.uniforms.uSecondaryColor.value.set('#1B78FF');
    }
  });

  return (
    <group>
      {/* Full chamber Tron neon square floor */}
      <mesh
        position={[0, isHologramMode ? -0.054 : 0.003, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={floorMat}
      >
        <planeGeometry args={[16, 16]} />
      </mesh>

      {/* Matched center emitter tabletop surface so the Tron wave starts dead-center under the feet */}
      {isHologramMode && (
        <mesh
          position={[0, 0.0005, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={floorMat}
        >
          <planeGeometry args={[2.08, 1.63]} />
        </mesh>
      )}
    </group>
  );
}

useGLTF.preload(HOLO_HEART_GLB_URL);

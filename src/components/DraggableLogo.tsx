import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';

export type TrailStyle =
  | 'glow-blur'
  | 'sparkles'
  | 'comet-ribbon'
  | 'afterimage'
  | 'supernova';

export interface DraggableLogoPhysicsConfig {
  /** How strongly the logo follows the cursor vs resisting (0.15 = heavy tether, 1.0 = 1:1 follow) */
  tetherFollow: number;
  /** Spring stiffness pulling the logo back home after release */
  springStiffness: number;
  /** Damping factor (lower = more oscillation/overshoot) */
  damping: number;
  /** Multiplier for release toss velocity */
  tossMultiplier: number;
  /** 3D extrusion depth in SVG units */
  extrusionDepth: number;
  /** Whether the logo bounces off viewport edges during flight */
  bounceWalls: boolean;
  /** Enable momentum trail when moving fast */
  enableTrail: boolean;
  /** Visual style of the momentum trail */
  trailStyle: TrailStyle;
  /** Multiplier for trail density, size, and glow intensity */
  trailIntensity: number;
}

export const DEFAULT_DRAGGABLE_LOGO_CONFIG: DraggableLogoPhysicsConfig = {
  tetherFollow: 0.38,
  springStiffness: 115,
  damping: 11.5,
  tossMultiplier: 1.15,
  extrusionDepth: 16,
  bounceWalls: true,
  enableTrail: true,
  trailStyle: 'supernova',
  trailIntensity: 1.0,
};

export interface DraggableLogoProps {
  /** Raw SVG string (must have a viewBox) */
  svgMarkup: string;
  /** Resting 2D face color */
  faceColor?: string;
  /** 3D extruded side color & ghost imprint tint */
  accentColor?: string;
  /** Secondary glow color for high-speed motion trail */
  trailHotColor?: string;
  /** Display width in CSS pixels */
  width?: number;
  /** Display height in CSS pixels */
  height?: number;
  /** Optional physics tuning */
  config?: Partial<DraggableLogoPhysicsConfig>;
  /** Optional callback for live telemetry */
  onTelemetry?: (data: {
    active: boolean;
    dragging: boolean;
    speed: number;
    distance: number;
  }) => void;
  className?: string;
  ariaLabel?: string;
}

interface GlowBlob {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  baseScale: number;
}

interface SparkleParticle {
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  spin: number;
  spinSpeed: number;
  twinklePhase: number;
}

interface RibbonPoint {
  x: number;
  y: number;
  z: number;
  life: number;
  maxLife: number;
  width: number;
}

interface AfterimageGhost {
  mesh: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

/** Soft Gaussian-style radial glow texture for blurred bloom wakes */
function createRadialGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.24)');
  grad.addColorStop(0.78, 'rgba(255, 255, 255, 0.05)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Crisp 4-point star sparkle with a soft center halo */
function createSparkleTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  // Soft outer halo
  const halo = ctx.createRadialGradient(c, c, 0, c, c, c * 0.65);
  halo.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  halo.addColorStop(0.25, 'rgba(255, 255, 255, 0.35)');
  halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // 4-point star spikes
  ctx.fillStyle = 'rgba(255, 255, 255, 1)';
  ctx.beginPath();
  const outer = c * 0.92;
  const inner = c * 0.12;
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const angle = (i * Math.PI) / 4;
    const px = c + Math.cos(angle) * r;
    const py = c + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * A 2D SVG logo that peels off the page into a full-viewport 3D-extruded
 * Three.js object when grabbed, pulled, and tossed, then springs back home.
 */
export const DraggableLogo: React.FC<DraggableLogoProps> = ({
  svgMarkup,
  faceColor = '#241E20',
  accentColor = '#FE3C01',
  trailHotColor = '#FFB800',
  width = 163,
  height = 110,
  config: configOverrides,
  onTelemetry,
  className = '',
  ariaLabel = 'Draggable 3D logo. Grab and toss.',
}) => {
  const cfg = useMemo(
    () => ({ ...DEFAULT_DRAGGABLE_LOGO_CONFIG, ...configOverrides }),
    [configOverrides]
  );

  const slotRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [isDetached, setIsDetached] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const simRef = useRef({
    active: false,
    dragging: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    vrx: 0,
    vry: 0,
    vrz: 0,
    grabOffsetX: 0,
    grabOffsetY: 0,
    pointerX: 0,
    pointerY: 0,
    homeCenterX: 0,
    homeCenterY: 0,
    velSamples: [] as Array<{ vx: number; vy: number; t: number }>,
    lastMoveX: 0,
    lastMoveY: 0,
    lastMoveTime: 0,
    // Trail buffers
    glowBlobs: [] as GlowBlob[],
    glowAcc: 0,
    sparkles: [] as SparkleParticle[],
    sparkleAcc: 0,
    ribbonPoints: [] as RibbonPoint[],
    ribbonAcc: 0,
    afterimageAcc: 0,
    afterimages: [] as AfterimageGhost[],
  });

  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    logoGroup: THREE.Group;
    faceMat: THREE.MeshStandardMaterial;
    sideMat: THREE.MeshStandardMaterial;
    // Glow blur instanced quads
    glowInstanced: THREE.InstancedMesh;
    glowMat: THREE.MeshBasicMaterial;
    glowTex: THREE.CanvasTexture;
    // Sparkles + their mini streak trails
    sparkleInstanced: THREE.InstancedMesh;
    sparkleMat: THREE.MeshBasicMaterial;
    sparkleTex: THREE.CanvasTexture;
    sparkleStreakGeo: THREE.BufferGeometry;
    sparkleStreakLine: THREE.LineSegments;
    // Comet ribbon mesh
    ribbonGeo: THREE.BufferGeometry;
    ribbonMesh: THREE.Mesh;
    ribbonMat: THREE.MeshBasicMaterial;
    dummy: THREE.Object3D;
    rafId: number | null;
    lastFrameTime: number;
    svgViewBox: { w: number; h: number };
  } | null>(null);

  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;

  const accentRef = useRef(accentColor);
  accentRef.current = accentColor;

  const hotRef = useRef(trailHotColor);
  hotRef.current = trailHotColor;

  const onTelemetryRef = useRef(onTelemetry);
  onTelemetryRef.current = onTelemetry;

  // Build / rebuild 3D extruded geometry when svgMarkup or extrusionDepth changes
  const buildLogoMesh = useCallback(
    (
      svg: string,
      depth: number,
      faceMat: THREE.Material,
      sideMat: THREE.Material
    ) => {
      const loader = new SVGLoader();
      const parsed = loader.parse(svg);

      const vbMatch = svg.match(/viewBox=["']([^"']+)["']/i);
      let vbW = width;
      let vbH = height;
      let vbX = 0;
      let vbY = 0;
      if (vbMatch) {
        const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
        if (parts.length === 4 && parts.every((n) => !Number.isNaN(n))) {
          [vbX, vbY, vbW, vbH] = parts;
        }
      }

      const group = new THREE.Group();
      const inner = new THREE.Group();

      for (const path of parsed.paths) {
        const shapes = SVGLoader.createShapes(path);
        for (const shape of shapes) {
          const geom = new THREE.ExtrudeGeometry(shape, {
            depth,
            bevelEnabled: true,
            bevelThickness: Math.min(2.2, depth * 0.15),
            bevelSize: Math.min(1.6, depth * 0.1),
            bevelSegments: 3,
            curveSegments: 24,
          });
          const mesh = new THREE.Mesh(geom, [faceMat, sideMat]);
          inner.add(mesh);
        }
      }

      inner.scale.set(1, -1, 1);
      inner.position.set(-(vbX + vbW / 2), vbY + vbH / 2, -depth / 2);

      const scaleX = width / vbW;
      const scaleY = height / vbH;
      const uniformScale = Math.min(scaleX, scaleY);
      group.scale.set(uniformScale, uniformScale, uniformScale);
      group.add(inner);

      return { group, vbW, vbH };
    },
    [width, height]
  );

  // Initialize Three.js overlay once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const scene = new THREE.Scene();

    const fov = 42;
    const camera = new THREE.PerspectiveCamera(fov, 1, 10, 8000);

    const syncViewport = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      renderer.setSize(vw, vh, false);
      camera.aspect = vw / vh;
      const dist = vh / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
      camera.position.set(0, 0, dist);
      camera.updateProjectionMatrix();
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);

    const ambient = new THREE.AmbientLight(0xffffff, 1.35);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff6ed, 2.2);
    keyLight.position.set(350, 500, 700);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xff7a45, 1.6);
    rimLight.position.set(-450, -250, 260);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.9);
    fillLight.position.set(0, -400, 450);
    scene.add(fillLight);

    const faceMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(faceColor),
      roughness: 0.42,
      metalness: 0.08,
    });

    const sideMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentColor),
      emissive: new THREE.Color(accentColor),
      emissiveIntensity: 0.22,
      roughness: 0.3,
      metalness: 0.12,
    });

    const { group: logoGroup, vbW, vbH } = buildLogoMesh(
      svgMarkup,
      cfgRef.current.extrusionDepth,
      faceMat,
      sideMat
    );
    scene.add(logoGroup);

    // 1. Glow Blur InstancedMesh (soft radial-gradient billboard quads)
    const GLOW_MAX = 96;
    const glowTex = createRadialGlowTexture();
    const glowGeo = new THREE.PlaneGeometry(1, 1);
    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: new THREE.Color('#ffffff'),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glowInstanced = new THREE.InstancedMesh(glowGeo, glowMat, GLOW_MAX);
    glowInstanced.count = 0;
    glowInstanced.frustumCulled = false;
    scene.add(glowInstanced);

    // 2. Animated Sparkles + Mini Streak Trails
    const SPARKLE_MAX = 110;
    const sparkleTex = createSparkleTexture();
    const sparkleGeo = new THREE.PlaneGeometry(1, 1);
    const sparkleMat = new THREE.MeshBasicMaterial({
      map: sparkleTex,
      color: new THREE.Color('#ffffff'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkleInstanced = new THREE.InstancedMesh(sparkleGeo, sparkleMat, SPARKLE_MAX);
    sparkleInstanced.count = 0;
    sparkleInstanced.frustumCulled = false;
    scene.add(sparkleInstanced);

    const sparkleStreakGeo = new THREE.BufferGeometry();
    const streakPositions = new Float32Array(SPARKLE_MAX * 2 * 3);
    const streakColors = new Float32Array(SPARKLE_MAX * 2 * 3);
    sparkleStreakGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(streakPositions, 3)
    );
    sparkleStreakGeo.setAttribute('color', new THREE.BufferAttribute(streakColors, 3));
    sparkleStreakGeo.setDrawRange(0, 0);
    const streakLineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkleStreakLine = new THREE.LineSegments(sparkleStreakGeo, streakLineMat);
    sparkleStreakLine.frustumCulled = false;
    scene.add(sparkleStreakLine);

    // 3. Comet Ribbon Mesh
    const RIBBON_MAX = 48;
    const ribbonGeo = new THREE.BufferGeometry();
    const ribbonPos = new Float32Array(RIBBON_MAX * 2 * 3);
    const ribbonCol = new Float32Array(RIBBON_MAX * 2 * 3);
    ribbonGeo.setAttribute('position', new THREE.BufferAttribute(ribbonPos, 3));
    ribbonGeo.setAttribute('color', new THREE.BufferAttribute(ribbonCol, 3));
    const ribbonIndices: number[] = [];
    for (let i = 0; i < RIBBON_MAX - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      ribbonIndices.push(a, b, c, b, d, c);
    }
    ribbonGeo.setIndex(ribbonIndices);
    ribbonGeo.setDrawRange(0, 0);
    const ribbonMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbonMesh.frustumCulled = false;
    scene.add(ribbonMesh);

    threeRef.current = {
      renderer,
      scene,
      camera,
      logoGroup,
      faceMat,
      sideMat,
      glowInstanced,
      glowMat,
      glowTex,
      sparkleInstanced,
      sparkleMat,
      sparkleTex,
      sparkleStreakGeo,
      sparkleStreakLine,
      ribbonGeo,
      ribbonMesh,
      ribbonMat,
      dummy: new THREE.Object3D(),
      rafId: null,
      lastFrameTime: performance.now(),
      svgViewBox: { w: vbW, h: vbH },
    };

    return () => {
      window.removeEventListener('resize', syncViewport);
      if (threeRef.current?.rafId != null) {
        cancelAnimationFrame(threeRef.current.rafId);
      }
      for (const ghost of simRef.current.afterimages) {
        scene.remove(ghost.mesh);
        ghost.mat.dispose();
      }
      simRef.current.afterimages = [];

      glowGeo.dispose();
      glowMat.dispose();
      glowTex.dispose();
      sparkleGeo.dispose();
      sparkleMat.dispose();
      sparkleTex.dispose();
      sparkleStreakGeo.dispose();
      streakLineMat.dispose();
      ribbonGeo.dispose();
      ribbonMat.dispose();
      faceMat.dispose();
      sideMat.dispose();
      renderer.dispose();
      threeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update colors dynamically
  useEffect(() => {
    const t = threeRef.current;
    if (!t) return;
    t.faceMat.color.set(faceColor);
    t.sideMat.color.set(accentColor);
    t.sideMat.emissive.set(accentColor);
  }, [faceColor, accentColor]);

  // Rebuild geometry if svgMarkup or extrusionDepth changes
  useEffect(() => {
    const t = threeRef.current;
    if (!t) return;
    t.scene.remove(t.logoGroup);
    t.logoGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    const { group, vbW, vbH } = buildLogoMesh(
      svgMarkup,
      cfg.extrusionDepth,
      t.faceMat,
      t.sideMat
    );
    t.logoGroup = group;
    t.svgViewBox = { w: vbW, h: vbH };
    t.scene.add(group);
  }, [svgMarkup, cfg.extrusionDepth, buildLogoMesh]);

  const measureHome = useCallback(() => {
    const el = slotRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    simRef.current.homeCenterX = rect.left + rect.width / 2;
    simRef.current.homeCenterY = rect.top + rect.height / 2;
  }, []);

  const startLoop = useCallback(() => {
    const t = threeRef.current;
    if (!t || t.rafId != null) return;

    t.lastFrameTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - t.lastFrameTime) / 1000));
      t.lastFrameTime = now;

      const s = simRef.current;
      const c = cfgRef.current;

      measureHome();

      if (s.dragging) {
        const targetX = s.pointerX - s.grabOffsetX - s.homeCenterX;
        const targetY = s.pointerY - s.grabOffsetY - s.homeCenterY;

        const pullX = targetX * c.tetherFollow;
        const pullY = targetY * c.tetherFollow;

        const prevX = s.x;
        const lerpRate = 1 - Math.exp(-26 * dt);
        s.x += (pullX - s.x) * lerpRate;
        s.y += (pullY - s.y) * lerpRate;
        s.z += (38 - s.z) * (1 - Math.exp(-14 * dt));

        const instVx = (s.x - prevX) / dt;

        const targetRy = THREE.MathUtils.clamp(targetX * 0.0022, -0.65, 0.65);
        const targetRx = THREE.MathUtils.clamp(-targetY * 0.0022, -0.65, 0.65);
        const targetRz = THREE.MathUtils.clamp(instVx * 0.00025, -0.25, 0.25);

        s.rx += (targetRx - s.rx) * (1 - Math.exp(-16 * dt));
        s.ry += (targetRy - s.ry) * (1 - Math.exp(-16 * dt));
        s.rz += (targetRz - s.rz) * (1 - Math.exp(-16 * dt));
        s.vrx = 0;
        s.vry = 0;
        s.vrz = 0;
      } else {
        const k = c.springStiffness;
        const d = c.damping;

        const ax = -k * s.x - d * s.vx;
        const ay = -k * s.y - d * s.vy;
        const az = -k * 1.4 * s.z - d * 1.2 * s.vz;

        s.vx += ax * dt;
        s.vy += ay * dt;
        s.vz += az * dt;

        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;

        if (c.bounceWalls) {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const screenX = s.homeCenterX + s.x;
          const screenY = s.homeCenterY + s.y;
          const padX = width * 0.42;
          const padY = height * 0.42;

          if (screenX < padX) {
            s.x = padX - s.homeCenterX;
            s.vx = Math.abs(s.vx) * 0.72;
            s.vry += 4.5;
          } else if (screenX > vw - padX) {
            s.x = vw - padX - s.homeCenterX;
            s.vx = -Math.abs(s.vx) * 0.72;
            s.vry -= 4.5;
          }

          if (screenY < padY) {
            s.y = padY - s.homeCenterY;
            s.vy = Math.abs(s.vy) * 0.72;
            s.vrx -= 4.5;
          } else if (screenY > vh - padY) {
            s.y = vh - padY - s.homeCenterY;
            s.vy = -Math.abs(s.vy) * 0.72;
            s.vrx += 4.5;
          }
        }

        const rotK = k * 0.85;
        const rotD = d * 0.82;
        s.vrx += (-rotK * s.rx - rotD * s.vrx) * dt;
        s.vry += (-rotK * s.ry - rotD * s.vry) * dt;
        s.vrz += (-rotK * s.rz - rotD * s.vrz) * dt;

        s.rx += s.vrx * dt;
        s.ry += s.vry * dt;
        s.rz += s.vrz * dt;
      }

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const worldX = s.homeCenterX + s.x - vw / 2;
      const worldY = vh / 2 - (s.homeCenterY + s.y);

      t.logoGroup.position.set(worldX, worldY, s.z);
      t.logoGroup.rotation.set(-s.rx, s.ry, -s.rz);

      const speed = Math.hypot(s.vx, s.vy);
      const hotCol = new THREE.Color(hotRef.current);
      const baseCol = new THREE.Color(accentRef.current);
      const whiteCol = new THREE.Color('#ffffff');
      const tmpCol = new THREE.Color();

      const intensity = c.trailIntensity;
      const style = c.trailStyle;
      const shouldEmit = c.enableTrail && !s.dragging && speed > 170;

      // --- 1. GLOW BLUR EMISSION & UPDATE ---
      if (shouldEmit && (style === 'glow-blur' || style === 'supernova')) {
        s.glowAcc += dt * Math.min(220, speed * 0.14) * intensity;
        while (s.glowAcc >= 1) {
          s.glowAcc -= 1;
          if (s.glowBlobs.length < 96) {
            const jitterX = (Math.random() - 0.5) * width * 0.42;
            const jitterY = (Math.random() - 0.5) * height * 0.42;
            s.glowBlobs.push({
              x: worldX + jitterX,
              y: worldY + jitterY,
              z: s.z - 12,
              vx: -s.vx * 0.05 + (Math.random() - 0.5) * 35,
              vy: s.vy * 0.05 + (Math.random() - 0.5) * 35,
              life: 0,
              maxLife: 0.34 + Math.random() * 0.22,
              baseScale: (54 + Math.min(72, speed * 0.03)) * intensity,
            });
          }
        }
      }

      for (let i = s.glowBlobs.length - 1; i >= 0; i--) {
        const b = s.glowBlobs[i];
        b.life += dt;
        if (b.life >= b.maxLife) {
          s.glowBlobs.splice(i, 1);
          continue;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }

      t.glowInstanced.count = s.glowBlobs.length;
      for (let i = 0; i < s.glowBlobs.length; i++) {
        const b = s.glowBlobs[i];
        const frac = b.life / b.maxLife;
        // Expand softly like a blurred bloom cloud as it fades
        const sc = b.baseScale * (0.7 + frac * 0.85) * (1 - frac * 0.65);
        t.dummy.position.set(b.x, b.y, b.z);
        t.dummy.rotation.set(0, 0, 0);
        t.dummy.scale.set(sc, sc, 1);
        t.dummy.updateMatrix();
        t.glowInstanced.setMatrixAt(i, t.dummy.matrix);

        tmpCol
          .copy(hotCol)
          .lerp(baseCol, Math.min(1, frac * 1.25))
          .multiplyScalar(1 - frac);
        t.glowInstanced.setColorAt(i, tmpCol);
      }
      t.glowInstanced.instanceMatrix.needsUpdate = true;
      if (t.glowInstanced.instanceColor) {
        t.glowInstanced.instanceColor.needsUpdate = true;
      }

      // --- 2. ANIMATED SPARKLES WITH TRAILS ---
      if (shouldEmit && (style === 'sparkles' || style === 'supernova')) {
        s.sparkleAcc += dt * Math.min(190, speed * 0.11) * intensity;
        while (s.sparkleAcc >= 1) {
          s.sparkleAcc -= 1;
          if (s.sparkles.length < 110) {
            const sx = worldX + (Math.random() - 0.5) * width * 0.6;
            const sy = worldY + (Math.random() - 0.5) * height * 0.6;
            const scatterAngle = Math.random() * Math.PI * 2;
            const scatterSpeed = 40 + Math.random() * 140;
            s.sparkles.push({
              x: sx,
              y: sy,
              z: s.z - 6 + (Math.random() - 0.5) * 16,
              prevX: sx,
              prevY: sy,
              vx: -s.vx * 0.12 + Math.cos(scatterAngle) * scatterSpeed,
              vy: s.vy * 0.12 + Math.sin(scatterAngle) * scatterSpeed,
              life: 0,
              maxLife: 0.35 + Math.random() * 0.32,
              size: (14 + Math.random() * 20) * Math.max(0.7, intensity * 0.9),
              spin: Math.random() * Math.PI,
              spinSpeed: (Math.random() - 0.5) * 10,
              twinklePhase: Math.random() * Math.PI * 2,
            });
          }
        }
      }

      const streakPosAttr = t.sparkleStreakGeo.getAttribute(
        'position'
      ) as THREE.BufferAttribute;
      const streakColAttr = t.sparkleStreakGeo.getAttribute(
        'color'
      ) as THREE.BufferAttribute;
      const sPosArr = streakPosAttr.array as Float32Array;
      const sColArr = streakColAttr.array as Float32Array;

      for (let i = s.sparkles.length - 1; i >= 0; i--) {
        const sp = s.sparkles[i];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          s.sparkles.splice(i, 1);
          continue;
        }
        sp.prevX = sp.x;
        sp.prevY = sp.y;
        sp.vx *= Math.exp(-2.8 * dt);
        sp.vy *= Math.exp(-2.8 * dt);
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.spin += sp.spinSpeed * dt;
      }

      t.sparkleInstanced.count = s.sparkles.length;
      for (let i = 0; i < s.sparkles.length; i++) {
        const sp = s.sparkles[i];
        const frac = sp.life / sp.maxLife;
        const twinkle = 0.55 + 0.45 * Math.sin(now * 0.022 + sp.twinklePhase);
        const sc = sp.size * Math.sin(frac * Math.PI) * twinkle;

        t.dummy.position.set(sp.x, sp.y, sp.z);
        t.dummy.rotation.set(0, 0, sp.spin);
        t.dummy.scale.set(sc, sc, 1);
        t.dummy.updateMatrix();
        t.sparkleInstanced.setMatrixAt(i, t.dummy.matrix);

        tmpCol
          .copy(whiteCol)
          .lerp(hotCol, Math.min(1, frac * 1.4))
          .lerp(baseCol, Math.max(0, frac * 1.5 - 0.5))
          .multiplyScalar(1 - frac * 0.5);
        t.sparkleInstanced.setColorAt(i, tmpCol);

        // Mini streak tail behind each sparkle
        const tailLen = 0.045;
        const tx = sp.x - sp.vx * tailLen;
        const ty = sp.y - sp.vy * tailLen;
        const baseIdx = i * 6;
        sPosArr[baseIdx] = sp.x;
        sPosArr[baseIdx + 1] = sp.y;
        sPosArr[baseIdx + 2] = sp.z;
        sPosArr[baseIdx + 3] = tx;
        sPosArr[baseIdx + 4] = ty;
        sPosArr[baseIdx + 5] = sp.z - 2;

        sColArr[baseIdx] = tmpCol.r;
        sColArr[baseIdx + 1] = tmpCol.g;
        sColArr[baseIdx + 2] = tmpCol.b;
        sColArr[baseIdx + 3] = baseCol.r * (1 - frac) * 0.2;
        sColArr[baseIdx + 4] = baseCol.g * (1 - frac) * 0.2;
        sColArr[baseIdx + 5] = baseCol.b * (1 - frac) * 0.2;
      }
      t.sparkleInstanced.instanceMatrix.needsUpdate = true;
      if (t.sparkleInstanced.instanceColor) {
        t.sparkleInstanced.instanceColor.needsUpdate = true;
      }
      t.sparkleStreakGeo.setDrawRange(0, s.sparkles.length * 2);
      streakPosAttr.needsUpdate = true;
      streakColAttr.needsUpdate = true;

      // --- 3. COMET RIBBON ---
      if (shouldEmit && style === 'comet-ribbon') {
        s.ribbonAcc += dt;
        if (s.ribbonAcc >= 0.012) {
          s.ribbonAcc = 0;
          s.ribbonPoints.unshift({
            x: worldX,
            y: worldY,
            z: s.z - 10,
            life: 0,
            maxLife: 0.28,
            width: Math.min(height * 0.48, 28 + speed * 0.018) * intensity,
          });
          if (s.ribbonPoints.length > 48) {
            s.ribbonPoints.pop();
          }
        }
      }

      for (let i = s.ribbonPoints.length - 1; i >= 0; i--) {
        s.ribbonPoints[i].life += dt;
        if (s.ribbonPoints[i].life >= s.ribbonPoints[i].maxLife) {
          s.ribbonPoints.splice(i, 1);
        }
      }

      if (s.ribbonPoints.length >= 2) {
        const rPos = t.ribbonGeo.getAttribute('position') as THREE.BufferAttribute;
        const rCol = t.ribbonGeo.getAttribute('color') as THREE.BufferAttribute;
        const rPosArr = rPos.array as Float32Array;
        const rColArr = rCol.array as Float32Array;

        for (let i = 0; i < s.ribbonPoints.length; i++) {
          const pt = s.ribbonPoints[i];
          const next = s.ribbonPoints[Math.min(i + 1, s.ribbonPoints.length - 1)];
          const prev = s.ribbonPoints[Math.max(i - 1, 0)];
          const dx = next.x - prev.x;
          const dy = next.y - prev.y;
          const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len;
          const ny = dx / len;

          const frac = pt.life / pt.maxLife;
          const halfW = pt.width * (1 - frac);
          const idx = i * 6;

          rPosArr[idx] = pt.x + nx * halfW;
          rPosArr[idx + 1] = pt.y + ny * halfW;
          rPosArr[idx + 2] = pt.z;
          rPosArr[idx + 3] = pt.x - nx * halfW;
          rPosArr[idx + 4] = pt.y - ny * halfW;
          rPosArr[idx + 5] = pt.z;

          tmpCol
            .copy(hotCol)
            .lerp(baseCol, Math.min(1, frac * 1.3))
            .multiplyScalar(1 - frac);

          rColArr[idx] = tmpCol.r;
          rColArr[idx + 1] = tmpCol.g;
          rColArr[idx + 2] = tmpCol.b;
          rColArr[idx + 3] = tmpCol.r;
          rColArr[idx + 4] = tmpCol.g;
          rColArr[idx + 5] = tmpCol.b;
        }
        rPos.needsUpdate = true;
        rCol.needsUpdate = true;
        t.ribbonGeo.setDrawRange(0, (s.ribbonPoints.length - 1) * 6);
      } else {
        t.ribbonGeo.setDrawRange(0, 0);
      }

      // --- 4. AFTERIMAGE ECHOES (3D GHOST CLONES) ---
      if (shouldEmit && style === 'afterimage') {
        s.afterimageAcc += dt;
        if (s.afterimageAcc >= 0.042 && s.afterimages.length < 10) {
          s.afterimageAcc = 0;
          const ghostMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(accentRef.current),
            transparent: true,
            opacity: 0.34 * Math.min(1.5, intensity),
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            wireframe: false,
          });
          const ghostGroup = new THREE.Group();
          ghostGroup.scale.copy(t.logoGroup.scale);
          ghostGroup.position.copy(t.logoGroup.position);
          ghostGroup.position.z -= 6;
          ghostGroup.rotation.copy(t.logoGroup.rotation);

          // Share geometries from logoGroup
          const innerClone = new THREE.Group();
          const srcInner = t.logoGroup.children[0];
          if (srcInner) {
            innerClone.scale.copy(srcInner.scale);
            innerClone.position.copy(srcInner.position);
            srcInner.traverse((child) => {
              if (child instanceof THREE.Mesh) {
                const m = new THREE.Mesh(child.geometry, ghostMat);
                innerClone.add(m);
              }
            });
          }
          ghostGroup.add(innerClone);
          t.scene.add(ghostGroup);
          s.afterimages.push({
            mesh: ghostGroup,
            mat: ghostMat,
            life: 0,
            maxLife: 0.28,
          });
        }
      }

      for (let i = s.afterimages.length - 1; i >= 0; i--) {
        const g = s.afterimages[i];
        g.life += dt;
        if (g.life >= g.maxLife) {
          t.scene.remove(g.mesh);
          g.mat.dispose();
          s.afterimages.splice(i, 1);
          continue;
        }
        const frac = g.life / g.maxLife;
        g.mat.opacity = 0.34 * Math.min(1.5, intensity) * (1 - frac);
      }

      t.renderer.render(t.scene, t.camera);

      const dist = Math.hypot(s.x, s.y);
      onTelemetryRef.current?.({
        active: true,
        dragging: s.dragging,
        speed: Math.round(speed),
        distance: Math.round(dist),
      });

      const trailsCleared =
        s.glowBlobs.length === 0 &&
        s.sparkles.length === 0 &&
        s.ribbonPoints.length === 0 &&
        s.afterimages.length === 0;

      const settled =
        !s.dragging &&
        trailsCleared &&
        dist < 0.65 &&
        Math.abs(s.z) < 0.8 &&
        speed < 4 &&
        Math.abs(s.rx) < 0.012 &&
        Math.abs(s.ry) < 0.012 &&
        Math.abs(s.rz) < 0.012 &&
        Math.hypot(s.vrx, s.vry, s.vrz) < 0.08;

      if (settled) {
        s.active = false;
        s.x = s.y = s.z = 0;
        s.vx = s.vy = s.vz = 0;
        s.rx = s.ry = s.rz = 0;
        s.vrx = s.vry = s.vrz = 0;
        t.renderer.clear();
        t.rafId = null;
        setIsDetached(false);
        onTelemetryRef.current?.({
          active: false,
          dragging: false,
          speed: 0,
          distance: 0,
        });
        return;
      }

      t.rafId = requestAnimationFrame(step);
    };

    t.rafId = requestAnimationFrame(step);
  }, [height, measureHome, width]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const s = simRef.current;
      if (!s.dragging) return;

      const now = performance.now();
      const dt = Math.max(0.001, (now - s.lastMoveTime) / 1000);
      const vx = (e.clientX - s.lastMoveX) / dt;
      const vy = (e.clientY - s.lastMoveY) / dt;

      s.pointerX = e.clientX;
      s.pointerY = e.clientY;
      s.lastMoveX = e.clientX;
      s.lastMoveY = e.clientY;
      s.lastMoveTime = now;

      s.velSamples.push({ vx, vy, t: now });
      while (s.velSamples.length > 0 && now - s.velSamples[0].t > 90) {
        s.velSamples.shift();
      }
    };

    const onPointerUp = () => {
      const s = simRef.current;
      if (!s.dragging) return;
      s.dragging = false;
      setIsDragging(false);

      const now = performance.now();
      const recent = s.velSamples.filter((v) => now - v.t < 110);
      let avgVx = 0;
      let avgVy = 0;
      if (recent.length > 0) {
        for (const sample of recent) {
          avgVx += sample.vx;
          avgVy += sample.vy;
        }
        avgVx /= recent.length;
        avgVy /= recent.length;
      }

      const mult = cfgRef.current.tossMultiplier;
      s.vx = THREE.MathUtils.clamp(avgVx * mult, -3800, 3800);
      s.vy = THREE.MathUtils.clamp(avgVy * mult, -3800, 3800);

      const tossSpeed = Math.hypot(s.vx, s.vy);
      if (tossSpeed > 180) {
        s.vry = THREE.MathUtils.clamp(s.vx * 0.0045, -14, 14);
        s.vrx = THREE.MathUtils.clamp(-s.vy * 0.0045, -14, 14);
        s.vrz = THREE.MathUtils.clamp((s.vx - s.vy) * 0.0018, -8, 8);
        s.vz = Math.min(180, tossSpeed * 0.06);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    measureHome();

    const s = simRef.current;
    const now = performance.now();
    s.active = true;
    s.dragging = true;
    s.pointerX = e.clientX;
    s.pointerY = e.clientY;
    s.lastMoveX = e.clientX;
    s.lastMoveY = e.clientY;
    s.lastMoveTime = now;
    s.velSamples = [];

    const currentScreenX = s.homeCenterX + s.x;
    const currentScreenY = s.homeCenterY + s.y;
    s.grabOffsetX = e.clientX - currentScreenX;
    s.grabOffsetY = e.clientY - currentScreenY;

    setIsDetached(true);
    setIsDragging(true);
    startLoop();
  };

  const tintedSvg = useMemo(() => {
    const fillToUse = isDetached ? `${accentColor}1a` : faceColor;
    const cleaned = svgMarkup.replace(/fill=["'](?!none)[^"']*["']/gi, '');
    return cleaned.replace(
      /<svg\b([^>]*)>/i,
      `<svg$1 width="100%" height="100%" style="display:block;overflow:visible;fill:${fillToUse};transition:${
        isDetached ? 'none' : 'fill 160ms ease'
      };">`
    );
  }, [svgMarkup, isDetached, accentColor, faceColor]);

  return (
    <>
      <div
        ref={slotRef}
        role="img"
        aria-label={ariaLabel}
        onPointerDown={handlePointerDown}
        style={{
          width: `${width}px`,
          height: `${height}px`,
          touchAction: 'none',
          userSelect: 'none',
          cursor: isDragging ? 'grabbing' : 'grab',
        }}
        className={`relative inline-flex items-center justify-center select-none ${className}`}
        dangerouslySetInnerHTML={{ __html: tintedSvg }}
      />

      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-50"
        style={{
          width: '100vw',
          height: '100vh',
          opacity: isDetached ? 1 : 0,
        }}
      />
    </>
  );
};

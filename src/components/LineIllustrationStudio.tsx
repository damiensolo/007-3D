import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Code2,
  Copy,
  FileText,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildBicycleAssembly,
  buildMeshForEntity,
  buildTopographyAssembly,
  buildWaveAssembly,
  buildWhaleAssembly,
  compilePromptToScene,
  createBoxMesh,
  Face3D,
  Mesh3D,
  Polyline3D,
  Vec3,
} from '../utils/linePromptCompiler';
import {
  ConvertedReferenceScene,
  parseGlbReferenceToLineArt,
  parseSvgReferenceToLineArt,
} from '../utils/referenceToLineArt';
import { WebGLReferenceStage } from './WebGLReferenceStage';

export type ProjectionMode = 'isometric' | 'positioned-3d';
export type AnimationArchetype = 'auto' | 'loop' | 'pipeline' | 'draw-in' | 'sweep';
export type AccentPreset = 'monochrome' | 'ice-blue' | 'blueprint' | 'signal-orange';

interface ScenePreset {
  id: string;
  label: string;
  description: string;
  defaultProjection: ProjectionMode;
}

const CONCEPT_PRESETS: ScenePreset[] = [
  {
    id: 'whale',
    label: 'Whale',
    description: 'A glowing whale swimming with water ripples',
    defaultProjection: 'positioned-3d',
  },
  {
    id: 'bicycle',
    label: 'Bicycle',
    description: 'A bicycle with spinning spoked wheels',
    defaultProjection: 'positioned-3d',
  },
  {
    id: 'topo',
    label: 'Topography Map',
    description: '3D topography contour map with glowing peak',
    defaultProjection: 'isometric',
  },
  {
    id: 'waves',
    label: 'Ocean Waves',
    description: 'Dashed ocean waves undulating in 3D',
    defaultProjection: 'isometric',
  },
  {
    id: 'pipeline',
    label: 'Pipeline',
    description: '2 cubes passing through 3 wireframe gates into a glowing diamond',
    defaultProjection: 'isometric',
  },
  {
    id: 'nested',
    label: 'Nested Cage',
    description: 'A glowing diamond inside a large dashed wireframe cube cage',
    defaultProjection: 'positioned-3d',
  },
];

const ACCENT_MAP: Record<
  AccentPreset,
  { label: string; fill: string; stroke: string; darkFill: string }
> = {
  monochrome: {
    label: 'Monochrome',
    fill: '#E4E4E7',
    stroke: '#27272A',
    darkFill: '#27272A',
  },
  'ice-blue': {
    label: 'Ice Blue',
    fill: '#EBF4FF',
    stroke: '#3B82F6',
    darkFill: '#1E3A5F',
  },
  blueprint: {
    label: 'Blueprint',
    fill: '#DBEAFE',
    stroke: '#0D99FF',
    darkFill: '#172554',
  },
  'signal-orange': {
    label: 'Signal Orange',
    fill: '#FFEDD5',
    stroke: '#FE3C01',
    darkFill: '#431407',
  },
};

function rotatePoint(p: Vec3, rx: number, ry: number, rz: number): Vec3 {
  let { x, y, z } = p;
  const cy = Math.cos(rx);
  const sy = Math.sin(rx);
  const y1 = y * cy - z * sy;
  const z1 = y * sy + z * cy;
  y = y1;
  z = z1;

  const cx = Math.cos(ry);
  const sx = Math.sin(ry);
  const x2 = x * cx + z * sx;
  const z2 = -x * sx + z * cx;
  x = x2;
  z = z2;

  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  return { x: x * cz - y * sz, y: x * sz + y * cz, z };
}

interface LineIllustrationStudioProps {
  onBackToCar?: () => void;
  onOpenLogoLab?: () => void;
}

export const LineIllustrationStudio: React.FC<LineIllustrationStudioProps> = ({
  onBackToCar,
  onOpenLogoLab,
}) => {
  const [concept, setConcept] = useState<string>(CONCEPT_PRESETS[0].description);
  const [projection, setProjection] = useState<ProjectionMode>('positioned-3d');
  const [motion, setMotion] = useState<AnimationArchetype>('auto');
  const [accent, setAccent] = useState<AccentPreset>('ice-blue');
  const [strokeWidth, setStrokeWidth] = useState<number>(1.35);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showGuides, setShowGuides] = useState<boolean>(true);
  const [hoverParallax, setHoverParallax] = useState<boolean>(true);
  const [autoRotate, setAutoRotate] = useState<boolean>(true);
  const [expandedStage, setExpandedStage] = useState<boolean>(false);
  const [zoomDisplay, setZoomDisplay] = useState<number>(1);
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [copiedType, setCopiedType] = useState<'prompt' | 'code' | null>(null);

  // Uploaded .SVG or .GLB reference state
  const [uploadedRef, setUploadedRef] = useState<ConvertedReferenceScene | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ nx: 0, ny: 0, hovering: false });
  const cameraRef = useRef({
    yawOffset: 0,
    pitchOffset: 0,
    zoom: 1,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  const resetCameraView = () => {
    cameraRef.current.yawOffset = 0;
    cameraRef.current.pitchOffset = 0;
    cameraRef.current.zoom = 1;
    setZoomDisplay(1);
  };

  const adjustZoom = (delta: number) => {
    const next = Math.min(3.5, Math.max(0.45, cameraRef.current.zoom + delta));
    cameraRef.current.zoom = next;
    setZoomDisplay(Number(next.toFixed(2)));
  };

  const compiled = useMemo(() => compilePromptToScene(concept), [concept]);

  const handleReferenceFile = async (file: File) => {
    setUploadError(null);
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.svg')) {
        const text = await file.text();
        const converted = parseSvgReferenceToLineArt(text, file.name);
        if (converted.faceCount === 0 && converted.edgeCount === 0) {
          setUploadError('No vector paths found in SVG.');
          return;
        }
        setUploadedRef(converted);
      } else if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
        const buf = await file.arrayBuffer();
        const converted = await parseGlbReferenceToLineArt(buf, file.name);
        if (converted.faceCount === 0 && converted.edgeCount === 0) {
          setUploadError('No mesh geometry found in GLB.');
          return;
        }
        setUploadedRef(converted);
      } else {
        setUploadError('Please upload an .svg, .glb, or .gltf file.');
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Failed to parse reference file.'
      );
    }
  };

  // Live 3D Line-Art Canvas Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const start = performance.now();

    const project = (p: Vec3, w: number, h: number, tiltX: number, tiltY: number) => {
      const cam = cameraRef.current;
      const yaw =
        (projection === 'isometric'
          ? Math.PI / 4 + tiltX * 0.14
          : Math.PI / 5 + tiltX * 0.22) + cam.yawOffset;
      const pitch = Math.max(
        -1.35,
        Math.min(
          1.35,
          (projection === 'isometric'
            ? 0.6154797 + tiltY * 0.12
            : 0.46 + tiltY * 0.18) + cam.pitchOffset
        )
      );

      const r1 = rotatePoint(p, 0, yaw, 0);
      const r2 = rotatePoint(r1, pitch, 0, 0);

      if (projection === 'isometric') {
        const scale = Math.min(w, h) * 0.0026 * cam.zoom;
        return {
          sx: w / 2 + r2.x * scale,
          sy: h / 2 - r2.y * scale,
          depth: r2.z,
        };
      } else {
        const camDist = 520;
        const fovScale = ((Math.min(w, h) * 0.96) / (camDist - r2.z)) * cam.zoom;
        return {
          sx: w / 2 + r2.x * fovScale,
          sy: h / 2 - r2.y * fovScale,
          depth: r2.z,
        };
      }
    };

    const render = (now: number) => {
      const t = (now - start) / 1000;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(300, rect.width);
      const h = Math.max(260, rect.height);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const inkColor = darkMode ? '#E4E4E7' : '#27272A';
      const guideColor = darkMode ? 'rgba(228,228,231,0.28)' : 'rgba(39,39,42,0.32)';
      const gridColor = darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
      const whiteFill = darkMode ? '#18181B' : '#FFFFFF';
      const softFill = darkMode ? '#222226' : '#F4F4F5';
      const shadedFill = darkMode ? '#2C2C32' : '#E4E4E7';
      const accentCfg = ACCENT_MAP[accent];
      const accentFill = darkMode ? accentCfg.darkFill : accentCfg.fill;

      const tiltX = hoverParallax ? pointerRef.current.nx : 0;
      const tiltY = hoverParallax ? pointerRef.current.ny : 0;

      // 1. Floor Grid
      if (showGrid) {
        ctx.save();
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        const step = 36;
        const count = 5;
        for (let i = -count; i <= count; i++) {
          const a = project({ x: i * step, y: -95, z: -count * step }, w, h, tiltX, tiltY);
          const b = project({ x: i * step, y: -95, z: count * step }, w, h, tiltX, tiltY);
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();

          const c = project({ x: -count * step, y: -95, z: i * step }, w, h, tiltX, tiltY);
          const d = project({ x: count * step, y: -95, z: i * step }, w, h, tiltX, tiltY);
          ctx.beginPath();
          ctx.moveTo(c.sx, c.sy);
          ctx.lineTo(d.sx, d.sy);
          ctx.stroke();
        }
        ctx.restore();
      }

      const drawPhase =
        motion === 'draw-in' ? (Math.sin(t * 0.9 - Math.PI / 2) + 1) / 2 : 1;

      type DrawItem =
        | {
            kind: 'face';
            pts: Array<{ sx: number; sy: number }>;
            depth: number;
            tint: Face3D['tint'];
            wireOnly?: boolean;
            dashed?: boolean;
            noStroke?: boolean;
          }
        | {
            kind: 'poly';
            pts: Array<{ sx: number; sy: number }>;
            depth: number;
            closed?: boolean;
            dashed?: boolean;
            accent?: boolean;
            fill?: Polyline3D['fill'];
          };

      const drawQueue: DrawItem[] = [];

      const pushMesh = (
        mesh: Mesh3D,
        rx = 0,
        ry = 0,
        rz = 0,
        tx = 0,
        ty = 0,
        tz = 0,
        noStroke = false
      ) => {
        const projected = mesh.vertices.map((v) => {
          const r = rotatePoint(v, rx, ry, rz);
          return project(
            { x: r.x + tx, y: r.y + ty, z: r.z + tz },
            w,
            h,
            tiltX,
            tiltY
          );
        });
        for (const f of mesh.faces) {
          let sumDepth = 0;
          const pts = f.indices.map((idx) => {
            sumDepth += projected[idx].depth;
            return { sx: projected[idx].sx, sy: projected[idx].sy };
          });
          drawQueue.push({
            kind: 'face',
            pts,
            depth: sumDepth / f.indices.length,
            tint: f.tint,
            wireOnly: f.wireOnly,
            dashed: f.dashed,
            noStroke,
          });
        }
      };

      const pushPolyline = (
        poly: Polyline3D,
        rx = 0,
        ry = 0,
        rz = 0,
        tx = 0,
        ty = 0,
        tz = 0
      ) => {
        if (poly.points.length < 2) return;
        let sumDepth = 0;
        const pts = poly.points.map((v) => {
          const r = rotatePoint(v, rx, ry, rz);
          const p = project(
            { x: r.x + tx, y: r.y + ty, z: r.z + tz },
            w,
            h,
            tiltX,
            tiltY
          );
          sumDepth += p.depth;
          return { sx: p.sx, sy: p.sy };
        });
        drawQueue.push({
          kind: 'poly',
          pts,
          depth: sumDepth / pts.length,
          closed: poly.closed,
          dashed: poly.dashed,
          accent: poly.accent,
          fill: poly.fill,
        });
      };

      // --- Mode 1: Uploaded .SVG or .GLB Reference (handled by WebGLReferenceStage) ---
      if (uploadedRef) {
        return;
      } else {
        // --- Mode 2: Live Prompt-Compiled 3D Scene ---
        const entities = compiled.entities;
        const heroComplex = entities.find((e) =>
          ['whale', 'bicycle', 'topography', 'wave'].includes(e.shape)
        );

        if (heroComplex) {
          const rotY =
            motion === 'sweep'
              ? Math.sin(t * 0.8) * 0.5
              : heroComplex.shape === 'topography'
              ? t * 0.18
              : 0;
          const bobY =
            heroComplex.shape === 'whale' ? Math.sin(t * 1.6) * 8 : 0;

          const assembly =
            heroComplex.shape === 'whale'
              ? buildWhaleAssembly(t, heroComplex.scale, {
                  wireOnly: heroComplex.wireOnly,
                  dashed: heroComplex.dashed,
                  accent: heroComplex.accent,
                })
              : heroComplex.shape === 'bicycle'
              ? buildBicycleAssembly(t, heroComplex.scale, {
                  accent: heroComplex.accent,
                })
              : heroComplex.shape === 'topography'
              ? buildTopographyAssembly(t, heroComplex.scale, {
                  accent: heroComplex.accent,
                })
              : buildWaveAssembly(t, heroComplex.scale, {
                  dashed: heroComplex.dashed,
                  accent: heroComplex.accent,
                });

          for (const m of assembly.meshes) {
            pushMesh(m, 0, rotY, 0, 0, bobY, 0);
          }
          for (const pl of assembly.polylines) {
            if (!showGuides && pl.dashed) continue;
            pushPolyline(pl, 0, rotY, 0, 0, bobY, 0);
          }
        } else {
          const activeRelation =
            motion === 'pipeline'
              ? 'pipeline'
              : motion === 'sweep'
              ? 'sweep'
              : compiled.relation;

          const nodePositions: Vec3[] = [];

          if (showGuides && (compiled.hasAxis || activeRelation === 'pipeline')) {
            const axA = project({ x: -195, y: 0, z: 0 }, w, h, tiltX, tiltY);
            const axB = project({ x: 195, y: 0, z: 0 }, w, h, tiltX, tiltY);
            ctx.save();
            ctx.strokeStyle = guideColor;
            ctx.lineWidth = strokeWidth;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(axA.sx, axA.sy);
            ctx.lineTo(axB.sx, axB.sy);
            ctx.stroke();
            ctx.restore();
          }

          if (showGuides && (compiled.hasSpeedLines || activeRelation === 'launch')) {
            ctx.save();
            ctx.strokeStyle = guideColor;
            ctx.lineWidth = strokeWidth;
            for (let i = 0; i < 6; i++) {
              const offset = ((t * 160 + i * 55) % 240) - 120;
              const lx = -70 + (i - 2.5) * 28;
              const p1 = project({ x: lx, y: -offset, z: -20 }, w, h, tiltX, tiltY);
              const p2 = project({ x: lx, y: -offset - 38, z: -20 }, w, h, tiltX, tiltY);
              ctx.beginPath();
              ctx.moveTo(p1.sx, p1.sy);
              ctx.lineTo(p2.sx, p2.sy);
              ctx.stroke();
            }
            ctx.restore();
          }

          const totalInstances = entities.reduce((acc, e) => acc + e.count, 0);
          let globalIdx = 0;

          if (activeRelation === 'pipeline') {
            const gates = entities.filter(
              (e) => e.shape === 'gate' || e.shape === 'ring'
            );
            const movers = entities.filter(
              (e) => e.shape !== 'gate' && e.shape !== 'ring'
            );

            const gateCount = gates.length > 0 ? gates[0].count : 3;
            for (let g = 0; g < gateCount; g++) {
              const gx = gateCount === 1 ? 0 : -85 + (g / (gateCount - 1)) * 170;
              const gateMesh =
                gates[0] != null
                  ? buildMeshForEntity({ ...gates[0], count: 1 })
                  : createBoxMesh(0, 0, 0, 10, 92, 92, { wireOnly: true });
              pushMesh(gateMesh, 0, 0, 0, gx, 0, 0);
            }

            const flow = (t * 0.28) % 1;
            const firstMover = movers[0];
            const lastMover = movers[movers.length - 1] ?? firstMover;
            const moverSlots = Math.max(
              2,
              movers.reduce((s, m) => s + m.count, 0)
            );

            for (let m = 0; m < moverSlots; m++) {
              const f = (flow + m / moverSlots) % 1;
              const px = -155 + f * 310;
              const useTransformed = px > 25 && lastMover !== firstMover;
              const ent = useTransformed ? lastMover : firstMover;
              if (ent) {
                pushMesh(
                  buildMeshForEntity({ ...ent, count: 1 }),
                  t * 0.5,
                  t * 0.9,
                  0,
                  px,
                  0,
                  0
                );
              }
            }
          } else if (activeRelation === 'nested') {
            const outer =
              entities.find((e) => e.wireOnly || e.dashed) ??
              (entities.length > 1 ? entities[entities.length - 1] : null);
            const inner = entities.find((e) => e !== outer) ?? entities[0];

            if (inner) {
              const spin = t * 0.75;
              pushMesh(
                buildMeshForEntity({ ...inner, count: 1 }),
                spin * 0.45,
                spin,
                0,
                0,
                Math.sin(t * 1.8) * 7,
                0
              );
            }
            if (outer && outer !== inner) {
              const spin = -t * 0.45;
              pushMesh(
                buildMeshForEntity({
                  ...outer,
                  scale: Math.max(outer.scale, 2.2),
                  wireOnly: true,
                  dashed: true,
                }),
                spin * 0.35,
                spin * 0.65,
                0
              );
            } else if (inner) {
              pushMesh(
                createBoxMesh(0, 0, 0, 128, 128, 128, {
                  wireOnly: true,
                  dashed: true,
                }),
                -t * 0.3,
                -t * 0.55,
                0
              );
            }
          } else if (activeRelation === 'orbit') {
            const centerEnt =
              entities.find((e) => e.count === 1) ?? entities[entities.length - 1];
            const orbiters = entities.filter((e) => e !== centerEnt);

            if (centerEnt) {
              pushMesh(
                buildMeshForEntity({
                  ...centerEnt,
                  count: 1,
                  scale: centerEnt.scale * 1.2,
                }),
                0,
                t * 0.4,
                0,
                0,
                Math.sin(t * 1.5) * 5,
                0
              );
            }

            const orbList = orbiters.length > 0 ? orbiters : [centerEnt];
            const orbTotal = orbList.reduce((s, e) => s + e.count, 0);
            let oi = 0;
            for (const ent of orbList) {
              for (let k = 0; k < ent.count; k++) {
                const angle = (oi / Math.max(1, orbTotal)) * Math.PI * 2 + t * 0.9;
                const radius = 112;
                const ox = Math.cos(angle) * radius;
                const oz = Math.sin(angle) * radius;
                const oy = Math.sin(angle * 2 + t) * 18;
                pushMesh(
                  buildMeshForEntity({ ...ent, count: 1, scale: ent.scale * 0.72 }),
                  t * 0.8,
                  t * 1.1,
                  0,
                  ox,
                  oy,
                  oz
                );
                oi++;
              }
            }
          } else if (activeRelation === 'stack') {
            for (const ent of entities) {
              for (let k = 0; k < ent.count; k++) {
                const yOff = -48 + globalIdx * 24;
                const isTop = globalIdx === totalInstances - 1;
                const peelLift = isTop ? Math.sin(t * 1.8) * 12 + 12 : 0;
                const peelTilt = isTop ? Math.sin(t * 1.8) * 0.14 : 0;
                pushMesh(
                  buildMeshForEntity({ ...ent, count: 1 }),
                  peelTilt,
                  0,
                  0,
                  0,
                  yOff + peelLift,
                  0
                );
                globalIdx++;
              }
            }
          } else if (activeRelation === 'launch') {
            const hero = entities[0];
            if (hero) {
              const bob = Math.sin(t * 2.2) * 10;
              pushMesh(
                buildMeshForEntity({ ...hero, count: 1, scale: hero.scale * 1.15 }),
                0,
                t * 0.5,
                -0.38,
                0,
                bob,
                0
              );
            }
            const rest = entities.slice(1);
            for (const ent of rest) {
              for (let k = 0; k < ent.count; k++) {
                const angle =
                  (globalIdx / Math.max(1, totalInstances - 1)) * Math.PI * 2;
                const driftY = ((t * 45 + globalIdx * 60) % 180) - 90;
                pushMesh(
                  buildMeshForEntity({ ...ent, count: 1 }),
                  0,
                  0,
                  0,
                  Math.cos(angle) * 110,
                  -driftY,
                  Math.sin(angle) * 70
                );
                globalIdx++;
              }
            }
          } else {
            for (const ent of entities) {
              for (let k = 0; k < ent.count; k++) {
                const angle = (globalIdx / Math.max(1, totalInstances)) * Math.PI * 2;
                const radius = totalInstances === 1 ? 0 : 88;
                const px = Math.cos(angle) * radius;
                const pz = Math.sin(angle) * radius;
                const py = Math.sin(t * 1.6 + globalIdx * 1.2) * 12;
                nodePositions.push({ x: px, y: py, z: pz });

                const rotY =
                  activeRelation === 'sweep' ? Math.sin(t * 1.4) * 0.9 : t * 0.55;
                pushMesh(
                  buildMeshForEntity({ ...ent, count: 1 }),
                  0,
                  rotY,
                  0,
                  px,
                  py,
                  pz
                );
                globalIdx++;
              }
            }
          }

          if (showGuides && activeRelation === 'network' && nodePositions.length > 1) {
            ctx.save();
            ctx.strokeStyle = guideColor;
            ctx.lineWidth = strokeWidth;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            for (let i = 0; i < nodePositions.length; i++) {
              const a = project(nodePositions[i], w, h, tiltX, tiltY);
              const b = project(
                nodePositions[(i + 1) % nodePositions.length],
                w,
                h,
                tiltX,
                tiltY
              );
              ctx.moveTo(a.sx, a.sy);
              ctx.lineTo(b.sx, b.sy);
            }
            ctx.stroke();
            ctx.restore();
          }

          if (showGuides && compiled.hasBeam) {
            const beamAngle = Math.sin(t * 1.3) * 0.9;
            const bx = Math.cos(beamAngle) * 190;
            const bz = Math.sin(beamAngle) * 190;
            const origin = project({ x: 0, y: 36, z: 0 }, w, h, tiltX, tiltY);
            const tip1 = project({ x: bx - 22, y: 20, z: bz + 22 }, w, h, tiltX, tiltY);
            const tip2 = project({ x: bx + 22, y: 52, z: bz - 22 }, w, h, tiltX, tiltY);
            ctx.save();
            ctx.strokeStyle =
              accent === 'monochrome' ? guideColor : accentCfg.stroke;
            ctx.lineWidth = strokeWidth;
            ctx.setLineDash([5, 5]);
            ctx.beginPath();
            ctx.moveTo(origin.sx, origin.sy);
            ctx.lineTo(tip1.sx, tip1.sy);
            ctx.moveTo(origin.sx, origin.sy);
            ctx.lineTo(tip2.sx, tip2.sy);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // Painter's sort (back to front)
      drawQueue.sort((a, b) => a.depth - b.depth);

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      for (const item of drawQueue) {
        if (item.pts.length < 2) continue;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(item.pts[0].sx, item.pts[0].sy);
        for (let i = 1; i < item.pts.length; i++) {
          ctx.lineTo(item.pts[i].sx, item.pts[i].sy);
        }

        if (item.kind === 'face') {
          ctx.closePath();
          if (!item.wireOnly && drawPhase > 0.35) {
            ctx.globalAlpha = Math.min(1, (drawPhase - 0.35) * 1.6);
            ctx.fillStyle =
              item.tint === 'accent'
                ? accentFill
                : item.tint === 'shaded'
                ? shadedFill
                : item.tint === 'soft'
                ? softFill
                : whiteFill;
            ctx.fill();
          }

          if (!item.noStroke) {
            ctx.globalAlpha = motion === 'draw-in' ? Math.max(0.2, drawPhase) : 1;
            ctx.strokeStyle =
              item.dashed
                ? guideColor
                : item.tint === 'accent' && accent !== 'monochrome'
                ? accentCfg.stroke
                : inkColor;
            ctx.lineWidth = strokeWidth;
            if (item.dashed) ctx.setLineDash([4, 4]);
            ctx.stroke();
          }
        } else {
          if (item.closed) ctx.closePath();
          if (item.fill && drawPhase > 0.35) {
            ctx.globalAlpha = Math.min(1, (drawPhase - 0.35) * 1.6);
            ctx.fillStyle =
              item.fill === 'accent'
                ? accentFill
                : item.fill === 'shaded'
                ? shadedFill
                : item.fill === 'soft'
                ? softFill
                : whiteFill;
            ctx.fill();
          }
          ctx.globalAlpha = motion === 'draw-in' ? Math.max(0.2, drawPhase) : 1;
          ctx.strokeStyle =
            item.dashed
              ? guideColor
              : item.accent && accent !== 'monochrome'
              ? accentCfg.stroke
              : inkColor;
          ctx.lineWidth = strokeWidth;
          if (item.dashed) ctx.setLineDash([4, 4]);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [
    accent,
    autoRotate,
    compiled,
    darkMode,
    hoverParallax,
    motion,
    projection,
    showGrid,
    showGuides,
    strokeWidth,
    uploadedRef,
  ]);

  const generatedPrompt = useMemo(() => {
    const projLabel =
      projection === 'isometric'
        ? 'Isometric 3D (orthographic 45° yaw / 35.26° pitch, zero foreshortening)'
        : 'Positioned 3D (perspective camera ~38° FOV, elevated 3/4 angle)';
    const accentLabel = ACCENT_MAP[accent].label;
    return [
      `Subject: ${
        uploadedRef
          ? `Uploaded ${uploadedRef.kind.toUpperCase()} reference (${uploadedRef.name})`
          : concept.trim() || 'Geometric technical assembly'
      }`,
      uploadedRef
        ? `Geometry: ${uploadedRef.faceCount} shaded facets, ${uploadedRef.edgeCount} crease edges`
        : `Parsed Scene: ${compiled.summary}`,
      `Projection: ${projLabel}`,
      `Palette: Monochrome architectural line-art (#FFFFFF/#F4F4F5 faceted fills, ${strokeWidth}px #27272A strokes, dashed [4,4] guides${
        accent !== 'monochrome' ? `, selective ${accentLabel} focal accent` : ''
      })`,
      `Staging: ${showGrid ? 'Faint floor grid (6% opacity)' : 'Clean open canvas'}${
        showGuides ? ' + dashed construction axes' : ''
      }`,
      `Motion: ${motion === 'auto' ? compiled.relation : motion} animation${
        hoverParallax ? ' with subtle pointer parallax tilt' : ''
      }`,
    ].join('\n');
  }, [
    accent,
    compiled.relation,
    compiled.summary,
    concept,
    hoverParallax,
    motion,
    projection,
    showGrid,
    showGuides,
    strokeWidth,
    uploadedRef,
  ]);

  const generatedSnippet = useMemo(() => {
    return `// Califa-style Technical Line Illustration Spec
export const ILLUSTRATION_SPEC = {
  subject: ${JSON.stringify(uploadedRef ? uploadedRef.name : concept.trim())},
  projection: '${projection}',
  motion: '${motion}',
  strokeWidth: ${strokeWidth},
  accent: '${accent}',
  floorGrid: ${showGrid},
  dashedGuides: ${showGuides},
  hoverParallax: ${hoverParallax},
} as const;`;
  }, [
    accent,
    concept,
    hoverParallax,
    motion,
    projection,
    showGrid,
    showGuides,
    strokeWidth,
    uploadedRef,
  ]);

  const copyText = async (type: 'prompt' | 'code', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 1600);
    } catch {
      // ignore clipboard denial
    }
  };

  return (
    <div
      className={`min-h-screen w-full transition-colors duration-300 ${
        darkMode ? 'bg-[#09090B] text-[#F4F4F5]' : 'bg-[#F8F8F6] text-[#18181B]'
      }`}
    >
      {/* Header */}
      <header className="w-full max-w-7xl mx-auto px-6 pt-6 pb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onBackToCar && (
            <button
              onClick={onBackToCar}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition cursor-pointer ${
                darkMode
                  ? 'bg-white/5 border-white/10 text-neutral-300 hover:text-white'
                  : 'bg-white border-black/10 text-neutral-700 hover:text-black'
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to DB5
            </button>
          )}
          {onOpenLogoLab && (
            <button
              onClick={onOpenLogoLab}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition cursor-pointer ${
                darkMode
                  ? 'bg-white/5 border-white/10 text-neutral-300 hover:text-white'
                  : 'bg-white border-black/10 text-neutral-700 hover:text-black'
              }`}
            >
              3D Logo Lab
            </button>
          )}
          <span className="text-xs font-mono uppercase tracking-widest text-neutral-500">
            Line Illustration Studio
          </span>
        </div>

        <button
          onClick={() => setDarkMode((d) => !d)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition cursor-pointer ${
            darkMode
              ? 'bg-white/5 border-white/10 text-amber-300 hover:bg-white/10'
              : 'bg-white border-black/10 text-neutral-700 hover:text-black'
          }`}
        >
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          {darkMode ? 'Light' : 'Dark'}
        </button>
      </header>

      <main className="w-full max-w-7xl mx-auto px-6 py-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Prompt + Reference Upload + Canvas */}
        <div className={`${expandedStage ? 'lg:col-span-12' : 'lg:col-span-8'} space-y-4`}>
          <div
            className={`rounded-2xl border p-4 space-y-3 ${
              darkMode
                ? 'bg-[#121216] border-white/10'
                : 'bg-white border-black/8'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Live Prompt (Renders As You Type)
              </label>
              <span className="text-[11px] font-mono text-neutral-500 truncate max-w-[260px]">
                {uploadedRef ? `Ref: ${uploadedRef.name}` : compiled.summary}
              </span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={concept}
                onChange={(e) => {
                  setUploadedRef(null);
                  setConcept(e.target.value);
                }}
                placeholder="Try: 'a glowing whale', 'a bicycle', '3D topography map', '3 cubes orbiting a sphere'..."
                className={`flex-1 rounded-xl border px-3.5 py-2.5 text-sm outline-none transition ${
                  darkMode
                    ? 'bg-black/30 border-white/10 text-white focus:border-white/30'
                    : 'bg-neutral-50 border-black/10 text-neutral-900 focus:border-black/30'
                }`}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept=".svg,.glb,.gltf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleReferenceFile(file);
                  e.target.value = '';
                }}
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                  darkMode
                    ? 'bg-white/5 border-white/15 hover:bg-white/10 text-white'
                    : 'bg-neutral-100 border-black/10 hover:bg-neutral-200 text-neutral-900'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                Upload .SVG / .GLB
              </button>
            </div>

            {uploadedRef && (
              <div
                className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs ${
                  darkMode
                    ? 'bg-white/5 border-white/10 text-neutral-200'
                    : 'bg-neutral-100 border-black/10 text-neutral-800'
                }`}
              >
                <span>
                  Loaded <strong>{uploadedRef.name}</strong> ({uploadedRef.faceCount}{' '}
                  facets, {uploadedRef.edgeCount} edges)
                </span>
                <button
                  onClick={() => setUploadedRef(null)}
                  className="inline-flex items-center gap-1 text-[11px] text-neutral-500 hover:text-red-500 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
            )}

            {uploadError && (
              <div className="text-xs text-red-500 font-medium">{uploadError}</div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {CONCEPT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setUploadedRef(null);
                    setConcept(p.description);
                    setProjection(p.defaultProjection);
                    setMotion('auto');
                  }}
                  className={`px-2.5 py-1 rounded-full text-[11px] border transition cursor-pointer ${
                    !uploadedRef && concept === p.description
                      ? darkMode
                        ? 'bg-white text-black border-white'
                        : 'bg-neutral-900 text-white border-neutral-900'
                      : darkMode
                      ? 'bg-white/5 border-white/10 text-neutral-300 hover:bg-white/10'
                      : 'bg-neutral-100 border-black/8 text-neutral-700 hover:bg-neutral-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live Canvas Stage (supports Drag & Drop .svg / .glb) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleReferenceFile(file);
            }}
            className={`rounded-3xl border overflow-hidden relative transition ${
              isDraggingFile
                ? 'ring-2 ring-[#FE3C01] border-[#FE3C01]'
                : darkMode
                ? 'bg-[#121216] border-white/10'
                : 'bg-[#FFFFFF] border-black/8'
            }`}
          >
            <div className="absolute top-4 left-4 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono backdrop-blur-sm bg-black/5 border-black/10 dark:bg-white/5 dark:border-white/10">
              <Sparkles className="w-3 h-3 text-[#FE3C01]" />
              {projection === 'isometric' ? 'Isometric 3D' : 'Positioned 3D'} ·{' '}
              {uploadedRef
                ? uploadedRef.kind.toUpperCase()
                : motion === 'auto'
                ? compiled.relation
                : motion}
            </div>

            {/* Top-Right Interactive Camera HUD */}
            <div className="absolute top-4 right-4 z-10 flex items-center gap-1 px-2 py-1 rounded-full border backdrop-blur-sm bg-black/5 border-black/10 dark:bg-white/5 dark:border-white/10 text-[11px] font-mono">
              <button
                onClick={() => adjustZoom(-0.2)}
                title="Zoom Out"
                className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-1 min-w-[38px] text-center">
                {Math.round(zoomDisplay * 100)}%
              </span>
              <button
                onClick={() => adjustZoom(0.2)}
                title="Zoom In"
                className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <span className="opacity-25 px-0.5">|</span>
              <button
                onClick={() => setAutoRotate((r) => !r)}
                title={autoRotate ? 'Pause Auto-Spin' : 'Resume Auto-Spin'}
                className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                {autoRotate ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                onClick={resetCameraView}
                title="Reset Orbit & Zoom"
                className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setExpandedStage((e) => !e)}
                title={expandedStage ? 'Normal Size' : 'Expand Player'}
                className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                {expandedStage ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="absolute bottom-3 left-4 z-10 text-[10px] font-mono text-neutral-400 pointer-events-none">
              Drag to rotate · Scroll to zoom
            </div>
            <div className="absolute bottom-3 right-4 z-10 text-[10px] font-mono text-neutral-400 pointer-events-none">
              Drop .svg or .glb here to stylize
            </div>
            {uploadedRef ? (
              <WebGLReferenceStage
                reference={uploadedRef}
                projection={projection}
                motion={motion}
                strokeWidth={strokeWidth}
                showGrid={showGrid}
                hoverParallax={hoverParallax}
                autoRotate={autoRotate}
                darkMode={darkMode}
                accentColor={ACCENT_MAP[accent].stroke}
                accentMode={accent}
                cameraRef={cameraRef}
                onAdjustZoom={adjustZoom}
                className={`w-full block touch-none cursor-grab active:cursor-grabbing ${
                  expandedStage ? 'h-[72vh] min-h-[540px]' : 'h-[520px] sm:h-[580px]'
                }`}
              />
            ) : (
              <canvas
                ref={canvasRef}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  cameraRef.current.dragging = true;
                  cameraRef.current.lastX = e.clientX;
                  cameraRef.current.lastY = e.clientY;
                }}
                onPointerMove={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  pointerRef.current.nx = ((e.clientX - r.left) / r.width) * 2 - 1;
                  pointerRef.current.ny = ((e.clientY - r.top) / r.height) * 2 - 1;
                  pointerRef.current.hovering = true;

                  if (cameraRef.current.dragging) {
                    const dx = e.clientX - cameraRef.current.lastX;
                    const dy = e.clientY - cameraRef.current.lastY;
                    cameraRef.current.lastX = e.clientX;
                    cameraRef.current.lastY = e.clientY;
                    cameraRef.current.yawOffset += dx * 0.008;
                    cameraRef.current.pitchOffset = Math.max(
                      -1.2,
                      Math.min(1.2, cameraRef.current.pitchOffset + dy * 0.007)
                    );
                  }
                }}
                onPointerUp={(e) => {
                  cameraRef.current.dragging = false;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                onPointerCancel={() => {
                  cameraRef.current.dragging = false;
                }}
                onPointerLeave={() => {
                  pointerRef.current = { nx: 0, ny: 0, hovering: false };
                }}
                onWheel={(e) => {
                  e.preventDefault();
                  const delta = e.deltaY > 0 ? -0.1 : 0.1;
                  adjustZoom(delta);
                }}
                className={`w-full block touch-none cursor-grab active:cursor-grabbing ${
                  expandedStage ? 'h-[72vh] min-h-[540px]' : 'h-[520px] sm:h-[580px]'
                }`}
              />
            )}
          </div>
        </div>

        {/* Right: Style Controls & Export */}
        <div className={`${expandedStage ? 'lg:col-span-12' : 'lg:col-span-4'} space-y-4`}>
          <div
            className={`rounded-3xl border p-5 space-y-5 ${
              darkMode
                ? 'bg-[#121216] border-white/10'
                : 'bg-white border-black/8'
            }`}
          >
            <h2 className="text-sm font-semibold uppercase tracking-wider">
              Style &amp; Projection
            </h2>

            {/* Projection */}
            <div className="space-y-1.5">
              <div className="text-xs text-neutral-500">3D Projection</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['isometric', 'Isometric 3D'],
                    ['positioned-3d', 'Positioned 3D'],
                  ] as Array<[ProjectionMode, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => setProjection(id)}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border transition cursor-pointer ${
                      projection === id
                        ? darkMode
                          ? 'bg-white text-black border-white'
                          : 'bg-neutral-900 text-white border-neutral-900'
                        : darkMode
                        ? 'bg-white/5 border-white/10 text-neutral-300'
                        : 'bg-neutral-50 border-black/10 text-neutral-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Animation Archetype */}
            <div className="space-y-1.5">
              <div className="text-xs text-neutral-500">Motion Override</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['auto', 'Auto (Prompt)'],
                    ['loop', 'Loop'],
                    ['pipeline', 'Pipeline'],
                    ['draw-in', 'Draw-In'],
                    ['sweep', 'Sweep'],
                  ] as Array<[AnimationArchetype, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => setMotion(id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition cursor-pointer ${
                      motion === id
                        ? darkMode
                          ? 'bg-white text-black border-white'
                          : 'bg-neutral-900 text-white border-neutral-900'
                        : darkMode
                        ? 'bg-white/5 border-white/10 text-neutral-300'
                        : 'bg-neutral-50 border-black/10 text-neutral-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Accent */}
            <div className="space-y-1.5">
              <div className="text-xs text-neutral-500">Selective Accent</div>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(ACCENT_MAP) as AccentPreset[]).map((key) => (
                  <button
                    key={key}
                    onClick={() => setAccent(key)}
                    className={`px-3 py-1.5 rounded-xl text-xs border transition cursor-pointer flex items-center gap-2 ${
                      accent === key
                        ? darkMode
                          ? 'bg-white text-black border-white'
                          : 'bg-neutral-900 text-white border-neutral-900'
                        : darkMode
                        ? 'bg-white/5 border-white/10 text-neutral-300'
                        : 'bg-neutral-50 border-black/10 text-neutral-700'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-black/20"
                      style={{ backgroundColor: ACCENT_MAP[key].stroke }}
                    />
                    {ACCENT_MAP[key].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Stroke & Toggles */}
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-neutral-500">Stroke Weight</span>
                <span className="font-mono">{strokeWidth.toFixed(2)}px</span>
              </div>
              <input
                type="range"
                min={0.75}
                max={2.5}
                step={0.1}
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(parseFloat(e.target.value))}
                className={`w-full cursor-pointer ${
                  darkMode ? 'accent-white' : 'accent-neutral-900'
                }`}
              />
            </div>

            <div className="flex flex-wrap gap-3 text-xs pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showGrid}
                  onChange={(e) => setShowGrid(e.target.checked)}
                />
                Floor Grid
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showGuides}
                  onChange={(e) => setShowGuides(e.target.checked)}
                />
                Dashed Guides
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hoverParallax}
                  onChange={(e) => setHoverParallax(e.target.checked)}
                />
                Hover Parallax
              </label>
            </div>
          </div>

          {/* Copyable Prompt / Spec Output */}
          <div
            className={`rounded-3xl border p-5 space-y-3 ${
              darkMode
                ? 'bg-[#121216] border-white/10'
                : 'bg-white border-black/8'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider">
                Repeatable Prompt / Spec
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => copyText('prompt', generatedPrompt)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition ${
                    darkMode
                      ? 'bg-white/5 border-white/10 hover:bg-white/10'
                      : 'bg-neutral-100 border-black/10 hover:bg-neutral-200'
                  }`}
                >
                  {copiedType === 'prompt' ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <FileText className="w-3 h-3" />
                  )}
                  {copiedType === 'prompt' ? 'Copied' : 'Copy Prompt'}
                </button>
                <button
                  onClick={() => copyText('code', generatedSnippet)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition ${
                    darkMode
                      ? 'bg-white/5 border-white/10 hover:bg-white/10'
                      : 'bg-neutral-100 border-black/10 hover:bg-neutral-200'
                  }`}
                >
                  {copiedType === 'code' ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Code2 className="w-3 h-3" />
                  )}
                  {copiedType === 'code' ? 'Copied' : 'Copy Spec'}
                </button>
              </div>
            </div>
            <pre
              className={`text-[11px] font-mono whitespace-pre-wrap rounded-xl p-3 border leading-relaxed ${
                darkMode
                  ? 'bg-black/40 border-white/10 text-neutral-300'
                  : 'bg-neutral-50 border-black/8 text-neutral-700'
              }`}
            >
              {generatedPrompt}
            </pre>
            <div className="flex items-center gap-1.5 text-[11px] text-neutral-500">
              <Copy className="w-3 h-3" />
              Backed by workspace skill{' '}
              <code className="font-mono">.agents/skills/technical-line-illustration</code>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

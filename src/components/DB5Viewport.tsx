import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { classifyMesh, SubsystemId } from '../data/db5Catalog';
import { createBrowningGunRig, GunRig, updateBrowningGunRig } from './BrowningGunAssembly';
import {
  CabinSubPart,
  createQBranchCabinRig,
  QBranchCabinRig,
  QBranchGadgetStates,
  updateQBranchCabinRig,
} from './QBranchCabinAssembly';
import {
  BumperOverRiderExtractData,
  BumperOverRiderSlot,
  createQBranchGadgetsRig,
  ExhaustSmokeAnchor,
  PlateMountAnchors,
  QBranchGadgetsRig,
  updateQBranchGadgetsRig,
} from './QBranchGadgetsAssembly';

export interface DB5Part {
  id: string;
  meshName: string;
  materialName: string;
  label: string;
  subsystem: SubsystemId;
  materialLabel: string;
  isQBranch: boolean;
  qBranchNote?: string;
  triangleCount: number;
  worldCenter: THREE.Vector3;
}

interface InternalPart extends DB5Part {
  mesh: THREE.Mesh;
  basePosition: THREE.Vector3;
  explodeOffset: THREE.Vector3;
  originalMaterials: THREE.Material[];
}

export type FilmLookMode = 'original' | 'subtle' | 'technicolor';
export type IntroMode = 'explode' | 'hero' | 'xray';

interface DB5ViewportProps {
  explode: number;
  gunDeploy: number;
  isFiringGuns: boolean;
  qBranchState: QBranchGadgetStates;
  visibleSubsystems: Set<SubsystemId>;
  selectedPartId: string | null;
  hoveredPartId: string | null;
  isolatedPartId: string | null;
  qBranchHighlight: boolean;
  lightsOn?: boolean;
  filmLook?: FilmLookMode;
  introMode?: IntroMode;
  introActive?: boolean;
  preludeActive?: boolean;
  introReplayNonce?: number;
  cameraTargetRequest: { position: [number, number, number]; target: [number, number, number]; nonce: number } | null;
  onPartsLoaded: (parts: DB5Part[], loadError?: string) => void;
  onLoadProgress?: (percent: number) => void;
  onSelectPart: (partId: string | null) => void;
  onHoverPart: (partId: string | null, screenPos?: { x: number; y: number }) => void;
  onCabinAction: (action: NonNullable<CabinSubPart['action']>) => void;
}

/**
 * Builds a neutral, high-contrast automotive photography studio environment
 * with crisp overhead softbox strips and dark walls so Silver Birch paint
 * and chrome reflect cleanly without warm/orange color casts.
 */
function createAutomotiveStudioEnv(): THREE.Scene {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x090b0f);

  const mainCanopyMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const softStripMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  const sideBounceMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1 });
  const darkFloorMat = new THREE.MeshBasicMaterial({ color: 0x0d1016 });

  // Broad main automotive overhead softbox canopy (glides smoothly over Silver Birch curves)
  const canopy = new THREE.Mesh(new THREE.PlaneGeometry(16, 10), mainCanopyMat);
  canopy.position.set(0, 8.5, 0);
  canopy.rotation.x = Math.PI / 2;
  envScene.add(canopy);

  // Secondary front & rear overhead accent softboxes
  const stripFront = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.4), softStripMat);
  stripFront.position.set(0, 7.2, 6.2);
  stripFront.rotation.x = Math.PI / 2 + 0.25;
  envScene.add(stripFront);

  const stripRear = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), softStripMat);
  stripRear.position.set(0, 7.2, -6.2);
  stripRear.rotation.x = Math.PI / 2 - 0.25;
  envScene.add(stripRear);

  // Long side horizon bounce ribbons for crisp beltline & fender arch highlights
  const sideLeft = new THREE.Mesh(new THREE.PlaneGeometry(18, 1.8), sideBounceMat);
  sideLeft.position.set(-10, 2.4, 0);
  sideLeft.rotation.y = Math.PI / 2;
  envScene.add(sideLeft);

  const sideRight = new THREE.Mesh(new THREE.PlaneGeometry(18, 1.8), sideBounceMat);
  sideRight.position.set(10, 2.4, 0);
  sideRight.rotation.y = -Math.PI / 2;
  envScene.add(sideRight);

  // Matte dark studio floor bounce
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), darkFloorMat);
  floor.position.set(0, -4, 0);
  floor.rotation.x = -Math.PI / 2;
  envScene.add(floor);

  return envScene;
}

/**
 * Removes triangles from a front-wing body/trim mesh that fall inside the
 * circular gun-port bores behind the left and right front indicator lights.
 */
function carveGunPortHoles(
  mesh: THREE.Mesh,
  leftCenter: THREE.Vector3,
  rightCenter: THREE.Vector3,
  radius: number
): void {
  const geo = mesh.geometry;
  const posAttr = geo.attributes.position;
  if (!posAttr) return;

  mesh.updateMatrixWorld(true);
  const rSq = radius * radius;
  const zMin = Math.min(leftCenter.z, rightCenter.z) - 0.14;

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const centroid = new THREE.Vector3();

  const shouldRemoveTri = (ia: number, ib: number, ic: number): boolean => {
    va.fromBufferAttribute(posAttr, ia).applyMatrix4(mesh.matrixWorld);
    vb.fromBufferAttribute(posAttr, ib).applyMatrix4(mesh.matrixWorld);
    vc.fromBufferAttribute(posAttr, ic).applyMatrix4(mesh.matrixWorld);
    centroid.copy(va).add(vb).add(vc).multiplyScalar(1 / 3);
    if (centroid.z < zMin) return false;

    const dlSq =
      (centroid.x - leftCenter.x) ** 2 + (centroid.y - leftCenter.y) ** 2;
    const drSq =
      (centroid.x - rightCenter.x) ** 2 + (centroid.y - rightCenter.y) ** 2;
    return dlSq < rSq || drSq < rSq;
  };

  if (geo.index) {
    const oldIdx = geo.index.array;
    const kept: number[] = [];
    for (let i = 0; i < oldIdx.length; i += 3) {
      const ia = oldIdx[i];
      const ib = oldIdx[i + 1];
      const ic = oldIdx[i + 2];
      if (!shouldRemoveTri(ia, ib, ic)) {
        kept.push(ia, ib, ic);
      }
    }
    if (kept.length !== oldIdx.length) {
      geo.setIndex(kept);
      geo.computeBoundingSphere();
    }
  } else {
    // Convert non-indexed into indexed filtering or rebuild position/normal/uv
    const count = posAttr.count;
    const keptIndices: number[] = [];
    for (let i = 0; i < count; i += 3) {
      if (!shouldRemoveTri(i, i + 1, i + 2)) {
        keptIndices.push(i, i + 1, i + 2);
      }
    }
    if (keptIndices.length !== count) {
      geo.setIndex(keptIndices);
      geo.computeBoundingSphere();
    }
  }
}

/**
 * Locates the static factory gearshift (boot, shaft, knob, and shift-pattern cap)
 * inside SM_Body_101 meshes, removes its triangles cleanly without touching seats
 * or console trim, and returns its exact world-space base position and scale.
 */
function findAndCarveOriginalGearshift(
  bodyCabinMeshes: THREE.Mesh[]
): { basePos: THREE.Vector3; scale: number } {
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const centroid = new THREE.Vector3();

  // 1. Measure the factory gearshift cluster inside SM_Body_101 (dead center tunnel at x~0, z~0.31)
  let sumX = 0;
  let sumZ = 0;
  let count = 0;
  let bootMinY = Infinity;
  let knobMaxY = -Infinity;

  for (const mesh of bodyCabinMeshes) {
    const mName = (Array.isArray(mesh.material) ? mesh.material[0]?.name : mesh.material?.name || '').toLowerCase();
    if (!mName.includes('cabin1') && !mName.includes('cabin_leather_a1') && !mName.includes('cabin_a1')) {
      continue;
    }
    const posAttr = mesh.geometry.attributes.position;
    if (!posAttr) continue;
    mesh.updateMatrixWorld(true);
    for (let i = 0; i < posAttr.count; i++) {
      va.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      if (va.x > -0.065 && va.x < 0.065 && va.z > 0.25 && va.z < 0.38 && va.y > 0.455 && va.y < 0.720) {
        if (mName.includes('cabin1') || mName.includes('cabin_a1')) {
          sumX += va.x;
          sumZ += va.z;
          count++;
        }
        bootMinY = Math.min(bootMinY, va.y);
        knobMaxY = Math.max(knobMaxY, va.y);
      }
    }
  }

  const gearX = count > 0 ? sumX / count : 0.0;
  const gearZ = count > 0 ? sumZ / count : 0.311;
  const tunnelY = bootMinY < Infinity ? bootMinY : 0.460;
  const topY = knobMaxY > -Infinity ? knobMaxY : 0.708;

  // 2. Carve out ONLY triangles belonging to the factory gearshift (tight box around boot + knob)
  const carveMinX = gearX - 0.068;
  const carveMaxX = gearX + 0.068;
  const carveMinZ = gearZ - 0.068;
  const carveMaxZ = gearZ + 0.068;
  const carveMinY = tunnelY - 0.002;
  const carveMaxY = topY + 0.008;

  for (const mesh of bodyCabinMeshes) {
    const mName = (Array.isArray(mesh.material) ? mesh.material[0]?.name : mesh.material?.name || '').toLowerCase();
    if (!mName.includes('cabin1') && !mName.includes('cabin_leather_a1') && !mName.includes('cabin_a1')) {
      continue;
    }
    const geo = mesh.geometry;
    const posAttr = geo.attributes.position;
    if (!posAttr) continue;
    mesh.updateMatrixWorld(true);

    const shouldRemoveTri = (ia: number, ib: number, ic: number): boolean => {
      va.fromBufferAttribute(posAttr, ia).applyMatrix4(mesh.matrixWorld);
      vb.fromBufferAttribute(posAttr, ib).applyMatrix4(mesh.matrixWorld);
      vc.fromBufferAttribute(posAttr, ic).applyMatrix4(mesh.matrixWorld);
      centroid.copy(va).add(vb).add(vc).multiplyScalar(1 / 3);
      return (
        centroid.x >= carveMinX &&
        centroid.x <= carveMaxX &&
        centroid.z >= carveMinZ &&
        centroid.z <= carveMaxZ &&
        centroid.y >= carveMinY &&
        centroid.y <= carveMaxY
      );
    };

    if (geo.index) {
      const oldIdx = geo.index.array;
      const kept: number[] = [];
      for (let i = 0; i < oldIdx.length; i += 3) {
        if (!shouldRemoveTri(oldIdx[i], oldIdx[i + 1], oldIdx[i + 2])) {
          kept.push(oldIdx[i], oldIdx[i + 1], oldIdx[i + 2]);
        }
      }
      if (kept.length !== oldIdx.length) {
        geo.setIndex(kept);
        geo.computeBoundingSphere();
      }
    } else {
      const keptIndices: number[] = [];
      for (let i = 0; i < posAttr.count; i += 3) {
        if (!shouldRemoveTri(i, i + 1, i + 2)) {
          keptIndices.push(i, i + 1, i + 2);
        }
      }
      if (keptIndices.length !== posAttr.count) {
        geo.setIndex(keptIndices);
        geo.computeBoundingSphere();
      }
    }
  }

  const origHeight = Math.max(0.18, topY - tunnelY);
  // Nominal remodeled Q-Branch gearstick height from tunnelY to cap top is ~0.248m
  const scale = THREE.MathUtils.clamp(origHeight / 0.248, 0.88, 1.10);
  return {
    basePos: new THREE.Vector3(gearX, tunnelY, gearZ),
    scale,
  };
}

export const DB5Viewport: React.FC<DB5ViewportProps> = ({
  explode,
  gunDeploy,
  isFiringGuns,
  qBranchState,
  visibleSubsystems,
  selectedPartId,
  hoveredPartId,
  isolatedPartId,
  qBranchHighlight,
  lightsOn = false,
  filmLook = 'subtle',
  introMode = 'explode',
  introActive = false,
  preludeActive = false,
  introReplayNonce = 0,
  cameraTargetRequest,
  onPartsLoaded,
  onLoadProgress,
  onSelectPart,
  onHoverPart,
  onCabinAction,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  // Refs for animation loop access without re-creating scene
  const explodeRef = useRef(explode);
  const gunDeployRef = useRef(gunDeploy);
  const isFiringGunsRef = useRef(isFiringGuns);
  const qBranchStateRef = useRef(qBranchState);
  const onCabinActionRef = useRef(onCabinAction);
  const onLoadProgressRef = useRef(onLoadProgress);
  const visibleSubsystemsRef = useRef(visibleSubsystems);
  const selectedPartIdRef = useRef(selectedPartId);
  const hoveredPartIdRef = useRef(hoveredPartId);
  const isolatedPartIdRef = useRef(isolatedPartId);
  const qBranchHighlightRef = useRef(qBranchHighlight);
  const lightsOnRef = useRef(lightsOn);
  const filmLookRef = useRef<FilmLookMode>(filmLook);
  const introModeRef = useRef<IntroMode>(introMode);
  const introActiveRef = useRef(introActive);
  const preludeActiveRef = useRef(preludeActive);
  const introReplayNonceRef = useRef(introReplayNonce);

  explodeRef.current = explode;
  gunDeployRef.current = gunDeploy;
  isFiringGunsRef.current = isFiringGuns;
  qBranchStateRef.current = qBranchState;
  onCabinActionRef.current = onCabinAction;
  onLoadProgressRef.current = onLoadProgress;
  visibleSubsystemsRef.current = visibleSubsystems;
  selectedPartIdRef.current = selectedPartId;
  hoveredPartIdRef.current = hoveredPartId;
  isolatedPartIdRef.current = isolatedPartId;
  qBranchHighlightRef.current = qBranchHighlight;
  lightsOnRef.current = lightsOn;
  filmLookRef.current = filmLook;
  introModeRef.current = introMode;
  introActiveRef.current = introActive;
  preludeActiveRef.current = preludeActive;
  introReplayNonceRef.current = introReplayNonce;

  const partsRef = useRef<InternalPart[]>([]);
  const companionPartsRef = useRef<
    Array<{ mesh: THREE.Mesh; basePosition: THREE.Vector3; explodeOffset: THREE.Vector3 }>
  >([]);
  const pickableMeshesRef = useRef<THREE.Mesh[]>([]);
  const gunRigsRef = useRef<GunRig[]>([]);
  const cabinRigRef = useRef<QBranchCabinRig | null>(null);
  const gadgetsRigRef = useRef<QBranchGadgetsRig | null>(null);
  const leftDoorPivotRef = useRef<THREE.Group | null>(null);
  const rightDoorPivotRef = useRef<THREE.Group | null>(null);
  const leftDoorOpenRef = useRef(false);
  const rightDoorOpenRef = useRef(false);
  const hoodPivotRef = useRef<THREE.Group | null>(null);
  const hoodOpenRef = useRef(false);
  const trunkPivotRef = useRef<THREE.Group | null>(null);
  const trunkOpenRef = useRef(false);
  const trunkButtonHitTargetRef = useRef<THREE.Mesh | null>(null);
  const trunkButtonLocalPosRef = useRef<THREE.Vector3 | null>(null);
  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const shadowNeedsUpdateRef = useRef(true);

  // Trigger camera transition when requested
  useEffect(() => {
    if (!cameraTargetRequest) return;
    cameraGoalRef.current = {
      pos: new THREE.Vector3(...cameraTargetRequest.position),
      target: new THREE.Vector3(...cameraTargetRequest.target),
    };
  }, [cameraTargetRequest]);

  // Apply visual states (visibility, isolation, highlight) whenever relevant props change
  useEffect(() => {
    const parts = partsRef.current;
    if (!parts.length) return;

    const vis = visibleSubsystems;
    const sel = selectedPartId;
    const hov = hoveredPartId;
    const iso = isolatedPartId;
    const qMode = qBranchHighlight;
    const pickable: THREE.Mesh[] = [];

    if (gadgetsRigRef.current) {
      gadgetsRigRef.current.root.visible = vis.has('qbranch_gadgets');
    }
    if (cabinRigRef.current) {
      cabinRigRef.current.root.visible = vis.has('qbranch_cockpit');
    }
    for (const gr of gunRigsRef.current) {
      gr.root.visible = vis.has('qbranch_weapons');
    }

    for (const part of parts) {
      const subsystemVisible = vis.has(part.subsystem);
      if (part.mesh.visible !== subsystemVisible) {
        part.mesh.visible = subsystemVisible;
        shadowNeedsUpdateRef.current = true;
      }
      if (!subsystemVisible) continue;
      pickable.push(part.mesh);

      const isSelected = part.id === sel;
      const isHovered = part.id === hov;
      const isIsolated = part.id === iso;
      const dimmedByIsolation = iso !== null && !isIsolated;

      part.originalMaterials.forEach((mat) => {
        if (!(mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial)) {
          return;
        }

        // Store original opacity/transparent on userData once
        if (mat.userData.origOpacity === undefined) {
          mat.userData.origOpacity = mat.opacity;
          mat.userData.origTransparent = mat.transparent;
          mat.userData.origEmissive = mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000);
          mat.userData.origEmissiveIntensity = mat.emissiveIntensity ?? 1;
        }

        const prevTransparent = mat.transparent;
        if (dimmedByIsolation) {
          mat.transparent = true;
          mat.opacity = 0.08;
          mat.depthWrite = false;
        } else {
          mat.transparent = mat.userData.origTransparent;
          mat.opacity = mat.userData.origOpacity;
          mat.depthWrite = !mat.userData.origTransparent;
        }

        if (isSelected) {
          mat.emissive.set('#f59e0b');
          mat.emissiveIntensity = 0.16;
        } else if (isHovered) {
          mat.emissive.set('#38bdf8');
          mat.emissiveIntensity = 0.12;
        } else if (qMode && part.isQBranch && !dimmedByIsolation) {
          mat.emissive.set('#d97706');
          mat.emissiveIntensity = 0.14;
        } else if (!mat.userData.carLightActive) {
          mat.emissive.copy(mat.userData.origEmissive);
          mat.emissiveIntensity = mat.userData.origEmissiveIntensity;
        }
        if (mat.transparent !== prevTransparent) {
          mat.needsUpdate = true;
        }
      });
    }
    if (trunkButtonHitTargetRef.current && visibleSubsystems.has('hood_trunk')) {
      pickable.push(trunkButtonHitTargetRef.current);
    }
    pickableMeshesRef.current = pickable;
  }, [visibleSubsystems, selectedPartId, hoveredPartId, isolatedPartId, qBranchHighlight]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#121213');
    scene.fog = new THREE.FogExp2('#121213', 0.038);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 100);
    camera.position.set(4.2, 2.0, 4.6);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    container.appendChild(renderer.domElement);

    // Neutral Automotive Studio Environment Reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const studioEnv = createAutomotiveStudioEnv();
    scene.environment = pmremGenerator.fromScene(studioEnv, 0.04).texture;
    studioEnv.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });

    // Neutral Key & Rim Studio Lights
    const hemiLight = new THREE.HemisphereLight(0xf1f5f9, 0x0f172a, 0.55);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
    keyLight.position.set(5, 8, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 25;
    const d = 3.2;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe2e8f0, 0.85);
    rimLight.position.set(-6, 4, -5);
    scene.add(rimLight);

    // 1964 Goldfinger / Ted Moore & Ken Adam 3-Strip Technicolor Glamour Lights (animated by filmLook)
    const goldGlamourLight = new THREE.DirectionalLight(0xffb703, 0.0);
    goldGlamourLight.position.set(-4.8, 2.4, 5.2);
    scene.add(goldGlamourLight);

    const crimsonAccentLight = new THREE.DirectionalLight(0xd62828, 0.0);
    crimsonAccentLight.position.set(4.5, 1.6, -5.2);
    scene.add(crimsonAccentLight);

    // Dramatic Intro Specular Sweep Light (sweeps across Silver Birch metal during Hero intro, 0 at rest)
    const specularSweepLight = new THREE.DirectionalLight(0xffffff, 0.0);
    specularSweepLight.position.set(-7.5, 4.5, -2.5);
    specularSweepLight.castShadow = false;
    scene.add(specularSweepLight);

    // Interactive DB5 Headlights (SpotLights) & Rear Taillights (PointLights)
    const carHeadlights: THREE.SpotLight[] = [];
    for (const hx of [-0.635, 0.635]) {
      const spot = new THREE.SpotLight(0xffe8b8, 0.0, 14, 0.42, 0.75, 1.6);
      spot.position.set(hx, 0.725, 2.02);
      spot.target.position.set(hx, 0.0, 8.8);
      spot.castShadow = false;
      scene.add(spot);
      scene.add(spot.target);
      carHeadlights.push(spot);
    }
    const carTaillights: THREE.PointLight[] = [];
    for (const tx of [-0.635, 0.635]) {
      const pt = new THREE.PointLight(0xff2a2a, 0.0, 3.6, 2.0);
      pt.position.set(tx, 0.68, -2.24);
      scene.add(pt);
      carTaillights.push(pt);
    }
    const carLightMaterials: Array<{
      mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
      kind: 'headlight_bulb' | 'headlight_glass' | 'taillight' | 'plate_light';
    }> = [];

    const lookTargets: Record<
      FilmLookMode,
      {
        exposure: number;
        keyInt: number;
        keyCol: THREE.Color;
        rimInt: number;
        rimCol: THREE.Color;
        goldInt: number;
        crimsonInt: number;
        hemiInt: number;
        shadowOp: number;
        bgCol: THREE.Color;
      }
    > = {
      original: {
        exposure: 1.0,
        keyInt: 1.85,
        keyCol: new THREE.Color(0xffffff),
        rimInt: 0.85,
        rimCol: new THREE.Color(0xe2e8f0),
        goldInt: 0.0,
        crimsonInt: 0.0,
        hemiInt: 0.55,
        shadowOp: 0.55,
        bgCol: new THREE.Color('#121213'),
      },
      subtle: {
        exposure: 1.12,
        keyInt: 2.48,
        keyCol: new THREE.Color(0xfff2d0),
        rimInt: 1.18,
        rimCol: new THREE.Color(0x38bdf8),
        goldInt: 0.72,
        crimsonInt: 0.0,
        hemiInt: 0.32,
        shadowOp: 0.68,
        bgCol: new THREE.Color('#11100e'),
      },
      technicolor: {
        exposure: 1.18,
        keyInt: 2.75,
        keyCol: new THREE.Color(0xffe19c),
        rimInt: 1.55,
        rimCol: new THREE.Color(0x00b4d8),
        goldInt: 1.12,
        crimsonInt: 0.48,
        hemiInt: 0.28,
        shadowOp: 0.74,
        bgCol: new THREE.Color('#120f0c'),
      },
    };

    // Pro Automotive Cyclorama Studio Floor (Polished concrete with blurred real-time planar car reflections + contact AO)
    const studioFloor = new Reflector(new THREE.CircleGeometry(20, 72), {
      clipBias: 0.003,
      textureWidth: Math.min(512, Math.max(256, Math.round(width * 0.45))),
      textureHeight: Math.min(512, Math.max(256, Math.round(height * 0.45))),
      multisample: 0,
      color: 0x464644,
      shader: {
        name: 'PolishedConcreteReflector',
        uniforms: {
          color: { value: null },
          tDiffuse: { value: null },
          textureMatrix: { value: null },
          uPoolColor: { value: new THREE.Color('#464644') },
          uEdgeColor: { value: new THREE.Color('#101012') },
          uAoStrength: { value: 0.90 },
        },
        vertexShader: `
          uniform mat4 textureMatrix;
          varying vec4 vUv;
          varying vec3 vWorldPos;
          void main() {
            vUv = textureMatrix * vec4(position, 1.0);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform sampler2D tDiffuse;
          uniform vec3 uPoolColor;
          uniform vec3 uEdgeColor;
          uniform float uAoStrength;
          varying vec4 vUv;
          varying vec3 vWorldPos;

          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          float valueNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
          }

          float fbmConcrete(vec2 p) {
            float v = 0.0;
            float a = 0.5;
            for (int i = 0; i < 3; i++) {
              v += a * valueNoise(p);
              p = p * 2.04 + vec2(1.7, 9.2);
              a *= 0.5;
            }
            return v;
          }

          vec3 sampleFloorRefl(sampler2D tex, vec2 uv) {
            vec3 c = max(texture2D(tex, uv).rgb, vec3(0.0));
            float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
            // Soft-knee HDR highlight compression: preserves mid-tone car bodywork & wheel silhouette reflections
            // while squashing pinpoint light/specular glints so studio lights never reflect on the floor
            float maxLum = 0.30;
            float compressed = (lum * maxLum) / (lum + maxLum);
            c *= compressed / max(lum, 0.0001);
            float satMask = smoothstep(0.08, 0.22, lum);
            float gray = dot(c, vec3(0.2126, 0.7152, 0.0722));
            c = mix(c, vec3(gray), satMask * 0.88);
            return c;
          }

          void main() {
            vec2 p = vWorldPos.xz;

            // Broad elliptical overhead cyclorama light pool centered around the DB5
            float poolDist = length(vec2(p.x * 0.26, (p.y - 0.1) * 0.19));
            float lightPool = smoothstep(1.28, 0.0, poolDist);
            float softHalo = smoothstep(2.35, 0.15, poolDist) * 0.34;

            // Polished concrete trowel mottling, mineral aggregate, and micro-grain
            float trowel = fbmConcrete(p * 0.72 + vec2(valueNoise(p * 0.35) * 0.6));
            float aggregate = fbmConcrete(p * 3.6 + vec2(4.2, -1.8));
            float microSpec = valueNoise(p * 26.0);
            float pores = smoothstep(0.62, 0.88, valueNoise(p * 11.5));
            float concreteVar = mix(0.72, 1.24, trowel * 0.56 + aggregate * 0.30 + microSpec * 0.14);
            concreteVar *= mix(1.0, 0.86, pores * 0.45);

            // Subtle architectural concrete slab expansion joints (3.2m grid)
            vec2 gridDist = abs(fract((p + vec2(1.6)) / 3.2) - 0.5) * 3.2;
            float joint = 1.0 - smoothstep(0.002, 0.011, min(gridDist.x, gridDist.y));
            float jointDarken = 1.0 - joint * 0.22 * clamp(lightPool + softHalo, 0.0, 1.0);

            // Polished concrete grazing Fresnel sheen (no bright overhead light hotspot)
            vec3 viewDir = normalize(cameraPosition - vWorldPos);
            vec3 microN = normalize(vec3(
              (aggregate - 0.5) * 0.045,
              1.0,
              (trowel - 0.5) * 0.045
            ));
            float fresnel = pow(1.0 - max(dot(microN, viewDir), 0.0), 2.8);
            float polishMask = mix(0.55, 1.35, trowel);
            float sheen = fresnel * lightPool * 0.18 * polishMask;

            // Analytical soft under-chassis ambient occlusion
            vec2 chassisUv = vec2(p.x / 0.88, p.y / 2.08);
            float chassisBox = length(max(abs(chassisUv) - vec2(0.55, 0.68), 0.0));
            float chassisAO = smoothstep(0.0, 0.72, chassisBox);

            // 4 soft tire contact patches (Front +/-0.76, +1.42 | Rear +/-0.76, -1.02)
            float tireAO = 1.0;
            vec2 tires[4];
            tires[0] = vec2(0.76, 1.42);
            tires[1] = vec2(-0.76, 1.42);
            tires[2] = vec2(0.76, -1.02);
            tires[3] = vec2(-0.76, -1.02);
            for (int i = 0; i < 4; i++) {
              float td = length((p - tires[i]) * vec2(2.6, 1.5));
              tireAO *= mix(0.14, 1.0, smoothstep(0.14, 0.82, td));
            }
            float totalAO = mix(1.0 - uAoStrength, 1.0, chassisAO) * tireAO;

            // 5-tap sub-texel blurred planar reflection of the DB5 (no 3x3 dot-grid artifacts or light glints)
            vec2 projUv = vUv.xy / max(vUv.w, 0.0001);
            vec2 distOffset = vec2(aggregate - 0.5, trowel - 0.5) * 0.0045;
            float blurRad = 0.0015;
            vec3 refl = sampleFloorRefl(tDiffuse, projUv + distOffset) * 0.36;
            refl += sampleFloorRefl(tDiffuse, projUv + distOffset + vec2( blurRad, 0.0)) * 0.16;
            refl += sampleFloorRefl(tDiffuse, projUv + distOffset + vec2(-blurRad, 0.0)) * 0.16;
            refl += sampleFloorRefl(tDiffuse, projUv + distOffset + vec2(0.0,  blurRad)) * 0.16;
            refl += sampleFloorRefl(tDiffuse, projUv + distOffset + vec2(0.0, -blurRad)) * 0.16;

            vec3 litConcrete = uPoolColor * concreteVar * jointDarken;
            vec3 col = mix(uEdgeColor, litConcrete, clamp(lightPool * 0.86 + softHalo, 0.0, 1.0));
            col += (uPoolColor * 1.15 + vec3(0.015)) * sheen;
            col *= totalAO;

            // Blend subtle satin reflection on top of the concrete
            float reflMask = mix(0.06, 0.25, fresnel) * polishMask * clamp(lightPool + softHalo * 0.5, 0.0, 1.0) * mix(0.35, 1.0, totalAO);
            col = mix(col, refl, reflMask);

            // Seamless radial fade to studio background at outer edge
            float outerFade = smoothstep(18.5, 7.0, length(p));
            col = mix(uEdgeColor, col, outerFade);

            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      },
    });
    const studioFloorMat = studioFloor.material as THREE.ShaderMaterial;
    studioFloor.rotation.x = -Math.PI / 2;
    studioFloor.position.y = 0;
    scene.add(studioFloor);

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.ShadowMaterial({ opacity: 0.45 })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.001;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    // Optimize the Reflector pass & mute directional light hotspots during planar floor reflection rendering:
    // 1) Mutes colored directional lights (goldGlamourLight, crimsonAccentLight, rimLight) during the reflection pass
    //    so pinpoint yellow/blue light dots never reflect on the concrete floor while preserving the car silhouette reflection.
    // 2) Skips shadowPlane, enclosed cockpit switches, and occluded interior cabin meshes during the reflection pass (~50% fewer draw calls).
    const interiorReflectionSkipMeshes: THREE.Mesh[] = [];
    const savedVis: boolean[] = [];
    let activeExplodeAmount = 0;
    let forceFullReflectionWarmup = false;
    const origFloorBeforeRender = studioFloor.onBeforeRender;
    studioFloor.onBeforeRender = (
      rendererInst,
      sceneInst,
      cameraInst,
      geometryInst,
      materialInst,
      groupInst
    ) => {
      const savedKey = keyLight.intensity;
      const savedRim = rimLight.intensity;
      const savedGold = goldGlamourLight.intensity;
      const savedCrimson = crimsonAccentLight.intensity;
      const savedHemi = hemiLight.intensity;
      const savedShadowPlaneVis = shadowPlane.visible;
      const cabinRoot = cabinRigRef.current?.root;
      const savedCabinVis = cabinRoot ? cabinRoot.visible : false;

      keyLight.intensity = savedKey * 0.42;
      rimLight.intensity = savedRim * 0.22;
      goldGlamourLight.intensity = 0;
      crimsonAccentLight.intensity = 0;
      hemiLight.intensity = Math.max(savedHemi, 0.82);
      shadowPlane.visible = false;
      if (cabinRoot && !forceFullReflectionWarmup) cabinRoot.visible = false;

      const skipInterior =
        !forceFullReflectionWarmup &&
        activeExplodeAmount < 0.02 &&
        explodeRef.current < 0.02 &&
        !leftDoorOpenRef.current &&
        !rightDoorOpenRef.current &&
        !hoodOpenRef.current &&
        !trunkOpenRef.current;
      if (skipInterior) {
        for (let i = 0; i < interiorReflectionSkipMeshes.length; i++) {
          const m = interiorReflectionSkipMeshes[i];
          savedVis[i] = m.visible;
          m.visible = false;
        }
      }

      origFloorBeforeRender.call(
        studioFloor,
        rendererInst,
        sceneInst,
        cameraInst,
        geometryInst,
        materialInst,
        groupInst
      );

      keyLight.intensity = savedKey;
      rimLight.intensity = savedRim;
      goldGlamourLight.intensity = savedGold;
      crimsonAccentLight.intensity = savedCrimson;
      hemiLight.intensity = savedHemi;
      shadowPlane.visible = savedShadowPlaneVis;
      if (cabinRoot) cabinRoot.visible = savedCabinVis;
      if (skipInterior) {
        for (let i = 0; i < interiorReflectionSkipMeshes.length; i++) {
          interiorReflectionSkipMeshes[i].visible = savedVis[i];
        }
      }
    };

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 0.65, 0);
    controls.minDistance = 0.25;
    controls.maxDistance = 14;
    controls.maxPolarAngle = Math.PI / 2 + 0.15;
    controls.update();
    controlsRef.current = controls;

    controls.addEventListener('start', () => {
      cameraGoalRef.current = null;
    });

    // Load DB5 GLB
    const loader = new GLTFLoader();
    let disposed = false;
    const yieldFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    const computeFastMeshBox = (mesh: THREE.Mesh, outBox = new THREE.Box3()): THREE.Box3 => {
      if (!mesh.geometry.boundingBox) {
        mesh.geometry.computeBoundingBox();
      }
      return mesh.geometry.boundingBox
        ? outBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld)
        : outBox.setFromObject(mesh);
    };

    const computeFastWorldBox = (target: THREE.Object3D, outBox = new THREE.Box3()): THREE.Box3 => {
      outBox.makeEmpty();
      const tmpBox = new THREE.Box3();
      target.traverse((node) => {
        if (node instanceof THREE.Mesh && node.geometry) {
          outBox.union(computeFastMeshBox(node, tmpBox));
        }
      });
      return outBox;
    };

    const loadStartTimer = window.setTimeout(() => {
      if (disposed) return;
      loader.load(
        '/models/db5.glb',
      async (gltf) => {
        if (disposed) return;

        const root = gltf.scene;

        // Compute raw bounding box & normalize scale using 8-corner local AABB transforms
        root.updateMatrixWorld(true);
        const rawBox = computeFastWorldBox(root);
        const rawSize = new THREE.Vector3();
        rawBox.getSize(rawSize);
        const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z) || 1;
        const normScale = 4.6 / maxDim;
        root.scale.setScalar(normScale);
        root.updateMatrixWorld(true);

        // Align longest horizontal axis to Z
        if (rawSize.x > rawSize.z) {
          root.rotation.y = Math.PI / 2;
          root.updateMatrixWorld(true);
        }

        // Verify front/rear orientation using hood vs trunk Z (only measure hood & trunk meshes!)
        let hoodZ = 0;
        let trunkZ = 0;
        const orientTmpBox = new THREE.Box3();
        const orientTmpCenter = new THREE.Vector3();
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const name = obj.name.toLowerCase();
            const isHood = hoodZ === 0 && name.includes('hood');
            const isTrunk = trunkZ === 0 && name.includes('trunk');
            if (isHood || isTrunk) {
              computeFastMeshBox(obj, orientTmpBox).getCenter(orientTmpCenter);
              if (isHood) hoodZ = orientTmpCenter.z;
              if (isTrunk) trunkZ = orientTmpCenter.z;
            }
          }
        });
        if (hoodZ < trunkZ) {
          root.rotation.y += Math.PI;
          root.updateMatrixWorld(true);
        }

        // Center horizontally at (0,0) and sit tires flush on y = 0.0
        const alignedBox = computeFastWorldBox(root);
        const alignedCenter = new THREE.Vector3();
        alignedBox.getCenter(alignedCenter);
        root.position.x -= alignedCenter.x;
        root.position.z -= alignedCenter.z;
        root.position.y -= alignedBox.min.y;
        root.updateMatrixWorld(true);

        scene.add(root);

        // Final car center for radial fallback
        const carBox = computeFastWorldBox(root);
        const carCenter = new THREE.Vector3();
        carBox.getCenter(carCenter);

        // 1. Find exact world-space centers of the front indicator lights (SM_Roof_101_..._014 & 015)
        //    and hide the static indicator meshes so our hinged Lucas assemblies replace them cleanly.
        const leftIndBox = new THREE.Box3();
        const rightIndBox = new THREE.Box3();
        const wingBodyMeshes: THREE.Mesh[] = [];
        const vTemp = new THREE.Vector3();

        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const n = obj.name.toLowerCase();
          if (n.includes('sm_roof_101') && (n.includes('014_glass') || n.includes('015_db5'))) {
            obj.visible = false;
            obj.userData.replacedByGunPort = true;
            const posAttr = obj.geometry.attributes.position;
            if (posAttr) {
              obj.updateMatrixWorld(true);
              for (let vi = 0; vi < posAttr.count; vi++) {
                vTemp.fromBufferAttribute(posAttr, vi).applyMatrix4(obj.matrixWorld);
                if (vTemp.x < 0) leftIndBox.expandByPoint(vTemp);
                else rightIndBox.expandByPoint(vTemp);
              }
            }
          } else if (n.includes('sm_roof_101') && (n.includes('013_db5') || n.includes('011_db5'))) {
            wingBodyMeshes.push(obj);
          }
        });

        const leftIndCenter = new THREE.Vector3();
        const rightIndCenter = new THREE.Vector3();
        leftIndBox.getCenter(leftIndCenter);
        rightIndBox.getCenter(rightIndCenter);

        const portRadius = Math.max(
          0.025,
          ((leftIndBox.max.x - leftIndBox.min.x) + (rightIndBox.max.x - rightIndBox.min.x)) * 0.25
        );

        // Carve circular gun-port holes through the front wing bodywork behind both indicators
        for (const bodyMesh of wingBodyMeshes) {
          carveGunPortHoles(bodyMesh, leftIndCenter, rightIndCenter, portRadius * 0.94);
        }

        const internalParts: InternalPart[] = [];
        let idx = 0;

        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if (obj.userData.replacedByGunPort) return;

          const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
          const primaryMatName = rawMats[0]?.name || 'Default';
          const partName = obj.name || `Mesh_${idx}`;
          const classification = classifyMesh(partName, primaryMatName);

          // Skip shadow casting on enclosed interior cabin meshes to speed up shadow map passes
          obj.castShadow = classification.subsystem !== 'cabin' && classification.subsystem !== 'qbranch_cockpit';
          obj.receiveShadow = true;

          if (classification.subsystem === 'cabin' || classification.subsystem === 'powertrain') {
            interiorReflectionSkipMeshes.push(obj);
          }

          // Clone materials so each mesh has independent opacity/emissive state
          const clonedMats = rawMats.map((m) => {
            const matName = (m?.name || '').toLowerCase();
            // Convert factory dark-teal coachwork (MI_1330010001_004) to iconic Aston Martin Silver Birch metallic clearcoat
            if (matName.includes('1330010001') && m instanceof THREE.MeshStandardMaterial) {
              const silverBirch = new THREE.MeshPhysicalMaterial({
                name: m.name,
                color: new THREE.Color('#aeb6bc'),
                metalness: 0.82,
                roughness: 0.2,
                clearcoat: 1.0,
                clearcoatRoughness: 0.05,
                envMapIntensity: 1.25,
                normalMap: m.normalMap,
                normalScale: m.normalScale ? m.normalScale.clone() : new THREE.Vector2(1, 1),
                aoMap: m.aoMap,
                aoMapIntensity: m.aoMapIntensity,
                side: m.side,
              });
              return silverBirch;
            }
            return m.clone();
          });
          obj.material = Array.isArray(obj.material) ? clonedMats : clonedMats[0];

          // Compute mesh world center & local AABB for fast raycast rejection
          const meshBox = computeFastMeshBox(obj);
          const meshCenter = new THREE.Vector3();
          meshBox.getCenter(meshCenter);

          // Compute radial vector from car center
          const radial = meshCenter.clone().sub(carCenter);
          if (radial.lengthSq() < 0.0001) {
            radial.set(0, 0.2, 0);
          } else {
            radial.normalize();
          }

          // Combine semantic explosion direction + subtle radial separation (keep main body shell centered)
          // Convert world-space offset into the mesh parent's local space!
          const radialScale = classification.subsystem === 'body' && !partName.toLowerCase().includes('roof') ? 0.08 : 0.24;
          const worldExplodeVec = new THREE.Vector3(...classification.semanticDir)
            .multiplyScalar(1.15)
            .addScaledVector(radial, radialScale);
          // Prevent any exploded part from penetrating the studio floor (y = 0)
          if (meshBox.min.y + worldExplodeVec.y < 0.025) {
            worldExplodeVec.y = 0.025 - meshBox.min.y;
          }

          const parentWorldQuat = new THREE.Quaternion();
          const parentWorldScale = new THREE.Vector3();
          const parentWorldPos = new THREE.Vector3();
          if (obj.parent) {
            obj.parent.matrixWorld.decompose(parentWorldPos, parentWorldQuat, parentWorldScale);
          }
          const localExplodeVec = worldExplodeVec
            .clone()
            .applyQuaternion(parentWorldQuat.clone().invert())
            .divide(parentWorldScale);

          const geo = obj.geometry;
          const triCount = geo.index
            ? Math.round(geo.index.count / 3)
            : Math.round((geo.attributes.position?.count || 0) / 3);

          const id = `part-${idx++}`;
          obj.userData.partId = id;

          internalParts.push({
            id,
            meshName: partName,
            materialName: primaryMatName,
            label: classification.label,
            subsystem: classification.subsystem,
            materialLabel: classification.materialLabel,
            isQBranch: Boolean(classification.isQBranch),
            qBranchNote: classification.qBranchNote,
            triangleCount: triCount,
            worldCenter: meshCenter,
            mesh: obj,
            basePosition: obj.position.clone(),
            explodeOffset: localExplodeVec,
            originalMaterials: clonedMats,
          });
        });

        if (onLoadProgressRef.current) onLoadProgressRef.current(76);
        await yieldFrame();
        if (disposed) return;

        const leftRig = createBrowningGunRig('left', leftIndCenter, portRadius);
        const rightRig = createBrowningGunRig('right', rightIndCenter, portRadius);
        scene.add(leftRig.root);
        scene.add(rightRig.root);
        leftRig.root.updateMatrixWorld(true);
        rightRig.root.updateMatrixWorld(true);
        gunRigsRef.current = [leftRig, rightRig];

        for (const rig of gunRigsRef.current) {
          for (const sub of rig.subParts) {
            const rawMats = Array.isArray(sub.mesh.material) ? sub.mesh.material : [sub.mesh.material];
            const clonedMats = rawMats.map((m) => m.clone());
            sub.mesh.material = Array.isArray(sub.mesh.material) ? clonedMats : clonedMats[0];

            const meshBox = computeFastMeshBox(sub.mesh);
            const meshCenter = new THREE.Vector3();
            meshBox.getCenter(meshCenter);

            const worldExplodeVec = new THREE.Vector3(...sub.semanticDir).multiplyScalar(0.85);
            if (meshBox.min.y + worldExplodeVec.y < 0.025) {
              worldExplodeVec.y = 0.025 - meshBox.min.y;
            }
            const parentWorldQuat = new THREE.Quaternion();
            const parentWorldScale = new THREE.Vector3();
            const parentWorldPos = new THREE.Vector3();
            if (sub.mesh.parent) {
              sub.mesh.parent.matrixWorld.decompose(parentWorldPos, parentWorldQuat, parentWorldScale);
            }
            const localExplodeVec = worldExplodeVec
              .clone()
              .applyQuaternion(parentWorldQuat.clone().invert())
              .divide(parentWorldScale);

            const geo = sub.mesh.geometry;
            const triCount = geo.index
              ? Math.round(geo.index.count / 3)
              : Math.round((geo.attributes.position?.count || 0) / 3);

            const id = `part-${idx++}`;
            sub.mesh.userData.partId = id;

            internalParts.push({
              id,
              meshName: `${rig.root.name}:${sub.label}`,
              materialName: sub.materialLabel,
              label: sub.label,
              subsystem: 'qbranch_weapons',
              materialLabel: sub.materialLabel,
              isQBranch: true,
              qBranchNote: sub.qBranchNote,
              triangleCount: triCount,
              worldCenter: meshCenter,
              mesh: sub.mesh,
              basePosition: sub.mesh.position.clone(),
              explodeOffset: localExplodeVec,
              originalMaterials: clonedMats,
            });

            if (sub.companions) {
              for (const comp of sub.companions) {
                const cQuat = new THREE.Quaternion();
                const cScale = new THREE.Vector3();
                const cPos = new THREE.Vector3();
                if (comp.parent) {
                  comp.parent.matrixWorld.decompose(cPos, cQuat, cScale);
                }
                const compExplodeVec = worldExplodeVec
                  .clone()
                  .applyQuaternion(cQuat.clone().invert())
                  .divide(cScale);
                companionPartsRef.current.push({
                  mesh: comp,
                  basePosition: comp.position.clone(),
                  explodeOffset: compExplodeVec,
                });
              }
            }
          }
        }

        // 2. Q-Branch Cabin Controls: filter strictly to SM_Body_101 (never door meshes)
        const cabinMeshes: THREE.Mesh[] = [];
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if (!obj.name.toLowerCase().includes('sm_body_101')) return;
          const mName = (Array.isArray(obj.material) ? obj.material[0]?.name : obj.material?.name || '').toLowerCase();
          if (
            mName.includes('cabin_carpet') ||
            mName.includes('cabin_a1') ||
            mName.includes('cabin1') ||
            mName.includes('cabin_leather_a1') ||
            mName.includes('plastics')
          ) {
            cabinMeshes.push(obj);
          }
        });

        const { basePos: gearPos, scale: gearScale } = findAndCarveOriginalGearshift(cabinMeshes);

        const carpetMeshes = cabinMeshes.filter((m) => {
          const mn = (Array.isArray(m.material) ? m.material[0]?.name : m.material?.name || '').toLowerCase();
          return mn.includes('carpet');
        });
        const tunnelRay = new THREE.Raycaster();
        const downDir = new THREE.Vector3(0, -1, 0);
        const measureTunnelY = (x: number, z: number, fallbackY: number): number => {
          tunnelRay.set(new THREE.Vector3(x, 0.75, z), downDir);
          const hits = tunnelRay.intersectObjects(carpetMeshes.length ? carpetMeshes : cabinMeshes, false);
          return hits.length > 0 ? hits[0].point.y : fallbackY;
        };

        const armrestZ = -0.02;
        const armrestPos = new THREE.Vector3(0, measureTunnelY(0, armrestZ, 0.44), armrestZ);
        const cabinRig = createQBranchCabinRig(gearPos, armrestPos, gearScale);
        scene.add(cabinRig.root);
        cabinRig.root.updateMatrixWorld(true);
        cabinRigRef.current = cabinRig;

        const registerProceduralSubParts = (
          rootName: string,
          subsystem: SubsystemId,
          subs: Array<{
            mesh: THREE.Mesh;
            label: string;
            materialLabel: string;
            qBranchNote: string;
            semanticDir: [number, number, number];
            companions?: THREE.Mesh[];
            action?: CabinSubPart['action'];
          }>
        ) => {
          for (const sub of subs) {
            const rawMats = Array.isArray(sub.mesh.material) ? sub.mesh.material : [sub.mesh.material];
            const clonedMats = rawMats.map((m) => m.clone());
            sub.mesh.material = Array.isArray(sub.mesh.material) ? clonedMats : clonedMats[0];

            const meshBox = computeFastMeshBox(sub.mesh);
            const meshCenter = new THREE.Vector3();
            meshBox.getCenter(meshCenter);

            const worldExplodeVec = new THREE.Vector3(...sub.semanticDir).multiplyScalar(0.85);
            if (meshBox.min.y + worldExplodeVec.y < 0.025) {
              worldExplodeVec.y = 0.025 - meshBox.min.y;
            }
            const parentWorldQuat = new THREE.Quaternion();
            const parentWorldScale = new THREE.Vector3();
            const parentWorldPos = new THREE.Vector3();
            if (sub.mesh.parent) {
              sub.mesh.parent.matrixWorld.decompose(parentWorldPos, parentWorldQuat, parentWorldScale);
            }
            const localExplodeVec = worldExplodeVec
              .clone()
              .applyQuaternion(parentWorldQuat.clone().invert())
              .divide(parentWorldScale);

            const geo = sub.mesh.geometry;
            const triCount = geo.index
              ? Math.round(geo.index.count / 3)
              : Math.round((geo.attributes.position?.count || 0) / 3);

            const id = `part-${idx++}`;
            sub.mesh.userData.partId = id;
            if (sub.action) {
              sub.mesh.userData.cabinAction = sub.action;
            }

            internalParts.push({
              id,
              meshName: `${rootName}:${sub.label}`,
              materialName: sub.materialLabel,
              label: sub.label,
              subsystem,
              materialLabel: sub.materialLabel,
              isQBranch: true,
              qBranchNote: sub.qBranchNote,
              triangleCount: triCount,
              worldCenter: meshCenter,
              mesh: sub.mesh,
              basePosition: sub.mesh.position.clone(),
              explodeOffset: localExplodeVec,
              originalMaterials: clonedMats,
            });

            if (sub.companions) {
              for (const comp of sub.companions) {
                const cQuat = new THREE.Quaternion();
                const cScale = new THREE.Vector3();
                const cPos = new THREE.Vector3();
                if (comp.parent) {
                  comp.parent.matrixWorld.decompose(cPos, cQuat, cScale);
                }
                const compExplodeVec = worldExplodeVec
                  .clone()
                  .applyQuaternion(cQuat.clone().invert())
                  .divide(cScale);
                companionPartsRef.current.push({
                  mesh: comp,
                  basePosition: comp.position.clone(),
                  explodeOffset: compExplodeVec,
                });
              }
            }
          }
        };

        registerProceduralSubParts(cabinRig.root.name, 'qbranch_cockpit', cabinRig.subParts);

        if (onLoadProgressRef.current) onLoadProgressRef.current(83);
        await yieldFrame();
        if (disposed) return;

        // 3. Q-Branch Exterior Gadgets (sample exact SK_Trunk_101 contour, split articulated rear taillights,
        //    extract the jettisonable passenger roof panel + passenger ejector seat, and extract the rear wheel knock-off spinners)
        const trunkMeshes: THREE.Mesh[] = [];
        const frontBumperMeshes: THREE.Mesh[] = [];
        const rearBumperMeshes: THREE.Mesh[] = [];
        const bodyShellMeshes: THREE.Mesh[] = [];
        const rearLightMeshes: THREE.Mesh[] = [];
        const roofHatchSourceMeshes: THREE.Mesh[] = [];
        const passengerSeatSourceMeshes: THREE.Mesh[] = [];
        const rearRimMeshes: THREE.Mesh[] = [];
        const exhaustMeshes: THREE.Mesh[] = [];
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const n = obj.name.toLowerCase();
          if (n.includes('sk_trunk_101')) trunkMeshes.push(obj);
          if (n.includes('sm_bumper_f_101')) frontBumperMeshes.push(obj);
          if (n.includes('sm_bumper_b_101') && n.includes('exhaust')) rearBumperMeshes.push(obj);
          if (n.includes('sm_body_101') && n.includes('exhaust_006')) bodyShellMeshes.push(obj);
          if (n.includes('sm_light_b_101')) rearLightMeshes.push(obj);
          if (n.includes('sk_exhaust_101')) exhaustMeshes.push(obj);
          if (
            (n.includes('ani_wheel_bl44') || n.includes('ani_disc_scale_br6')) &&
            n.includes('rim1')
          ) {
            rearRimMeshes.push(obj);
          }
          if (
            (n.includes('sm_roof_101') && (n.includes('013_db5') || n.includes('011_db5'))) ||
            (n.includes('sm_body_101') &&
              (n.includes('006_db5') ||
                n.includes('cabin1_0') ||
                n.includes('cabin_glass1') ||
                n.includes('leather_c1') ||
                n.includes('leather_b1')))
          ) {
            roofHatchSourceMeshes.push(obj);
          }
          if (n.includes('sm_body_101') && n.includes('leather_a1')) {
            passengerSeatSourceMeshes.push(obj);
          }
        });
        const trunkShieldProfile: Array<{ x: number; y: number }> = [];
        const trunkRay = new THREE.Raycaster();
        const trunkDown = new THREE.Vector3(0, -1, 0);
        for (let i = 0; i <= 48; i++) {
          const x = -0.48 + (i / 48) * 0.96;
          trunkRay.set(new THREE.Vector3(x, 1.4, -1.71), trunkDown);
          const hits = trunkRay.intersectObjects(trunkMeshes, false);
          if (hits.length > 0) {
            trunkShieldProfile.push({ x, y: hits[0].point.y });
          }
        }

        /**
         * Exact triangle-level rounded-rectangle clipper: splits straddling triangles
         * along the smooth SDF boundary so both the roof cutout and extracted panel
         * have razor-clean edges and rounded corners with zero sawtooth jaggies.
         * Fast-paths all vertices outside the roof height (y < minY) to avoid redundant matrix math.
         */
        const clipMeshByRoundedRect = (
          srcMesh: THREE.Mesh,
          pivot: THREE.Vector3,
          minX: number,
          maxX: number,
          minZ: number,
          maxZ: number,
          cornerR: number,
          minY: number
        ): THREE.Mesh | null => {
          const geo = srcMesh.geometry;
          const posAttr = geo.attributes.position;
          const normAttr = geo.attributes.normal;
          const uvAttr = geo.attributes.uv;
          if (!posAttr) return null;

          srcMesh.updateMatrixWorld(true);
          const wm = srcMesh.matrixWorld;
          const me = wm.elements;
          const invWorld = wm.clone().invert();
          const normalMat = new THREE.Matrix3().getNormalMatrix(wm);
          const invNormalMat = normalMat.clone().invert();

          const cx = (minX + maxX) * 0.5;
          const cz = (minZ + maxZ) * 0.5;
          const hw = (maxX - minX) * 0.5;
          const hz = (maxZ - minZ) * 0.5;
          const r = Math.min(cornerR, hw * 0.8, hz * 0.8);

          const sdRect = (x: number, z: number): number => {
            const dx = Math.abs(x - cx) - (hw - r);
            const dz = Math.abs(z - cz) - (hz - r);
            return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0) - r;
          };

          interface ClipVert {
            pos: THREE.Vector3;
            norm: THREE.Vector3;
            uv: THREE.Vector2;
          }

          // Pre-compute world X, Y, Z for all vertices once so triangles outside the roof cutout bounds skip full readVert allocation
          const vCount = posAttr.count;
          const worldX = new Float32Array(vCount);
          const worldY = new Float32Array(vCount);
          const worldZ = new Float32Array(vCount);
          for (let vi = 0; vi < vCount; vi++) {
            const lx = posAttr.getX(vi);
            const ly = posAttr.getY(vi);
            const lz = posAttr.getZ(vi);
            worldX[vi] = me[0] * lx + me[4] * ly + me[8] * lz + me[12];
            worldY[vi] = me[1] * lx + me[5] * ly + me[9] * lz + me[13];
            worldZ[vi] = me[2] * lx + me[6] * ly + me[10] * lz + me[14];
          }

          const readVert = (vi: number): ClipVert => ({
            pos: new THREE.Vector3(worldX[vi], worldY[vi], worldZ[vi]),
            norm: normAttr
              ? new THREE.Vector3().fromBufferAttribute(normAttr, vi).applyMatrix3(normalMat).normalize()
              : new THREE.Vector3(0, 1, 0),
            uv: uvAttr
              ? new THREE.Vector2(uvAttr.getX(vi), uvAttr.getY(vi))
              : new THREE.Vector2(),
          });

          const intersectEdge = (a: ClipVert, da: number, b: ClipVert, db: number): ClipVert => {
            let lo = 0;
            let hi = 1;
            let t = THREE.MathUtils.clamp(da / (da - db), 0, 1);
            // 4 bisection steps refine exact intersection on curved corners
            for (let k = 0; k < 4; k++) {
              const px = THREE.MathUtils.lerp(a.pos.x, b.pos.x, t);
              const pz = THREE.MathUtils.lerp(a.pos.z, b.pos.z, t);
              const d = sdRect(px, pz);
              if (Math.abs(d) < 1e-5) break;
              if ((d < 0) === (da < 0)) {
                lo = t;
              } else {
                hi = t;
              }
              t = 0.5 * (lo + hi);
            }
            return {
              pos: a.pos.clone().lerp(b.pos, t),
              norm: a.norm.clone().lerp(b.norm, t).normalize(),
              uv: a.uv.clone().lerp(b.uv, t),
            };
          };

          const outerTris: Array<[ClipVert, ClipVert, ClipVert]> = [];
          const innerTris: Array<[ClipVert, ClipVert, ClipVert]> = [];
          const triCount = geo.index ? geo.index.count / 3 : posAttr.count / 3;

          const midVert = (a: ClipVert, b: ClipVert): ClipVert => ({
            pos: a.pos.clone().lerp(b.pos, 0.5),
            norm: a.norm.clone().lerp(b.norm, 0.5).normalize(),
            uv: a.uv.clone().lerp(b.uv, 0.5),
          });

          // Adaptive 1-to-4 subdivision near the SDF boundary so curved corners clip CNC-smooth
          const processTri = (v0: ClipVert, v1: ClipVert, v2: ClipVert, depth: number) => {
            const avgY = (v0.pos.y + v1.pos.y + v2.pos.y) / 3;
            if (avgY < minY) {
              outerTris.push([v0, v1, v2]);
              return;
            }

            const d0 = sdRect(v0.pos.x, v0.pos.z);
            const d1 = sdRect(v1.pos.x, v1.pos.z);
            const d2 = sdRect(v2.pos.x, v2.pos.z);

            const in0 = d0 < 0;
            const in1 = d1 < 0;
            const in2 = d2 < 0;
            const straddles = !(in0 && in1 && in2) && (in0 || in1 || in2);
            const nearBoundary = Math.min(Math.abs(d0), Math.abs(d1), Math.abs(d2)) < 0.09;

            if (depth > 0 && (straddles || nearBoundary)) {
              const m01 = midVert(v0, v1);
              const m12 = midVert(v1, v2);
              const m20 = midVert(v2, v0);
              processTri(v0, m01, m20, depth - 1);
              processTri(m01, v1, m12, depth - 1);
              processTri(m20, m12, v2, depth - 1);
              processTri(m01, m12, m20, depth - 1);
              return;
            }

            if (in0 && in1 && in2) {
              innerTris.push([v0, v1, v2]);
            } else if (!in0 && !in1 && !in2) {
              outerTris.push([v0, v1, v2]);
            } else {
              // Rotate vertices so vA is the lone vertex on its side of the boundary
              const verts: [ClipVert, ClipVert, ClipVert] = [v0, v1, v2];
              const dists: [number, number, number] = [d0, d1, d2];
              const ins: [boolean, boolean, boolean] = [in0, in1, in2];
              const inCount = (in0 ? 1 : 0) + (in1 ? 1 : 0) + (in2 ? 1 : 0);
              const loneIsIn = inCount === 1;
              let loneIdx = 0;
              for (let k = 0; k < 3; k++) {
                if (ins[k] === loneIsIn) {
                  loneIdx = k;
                  break;
                }
              }
              const vA = verts[loneIdx];
              const vB = verts[(loneIdx + 1) % 3];
              const vC = verts[(loneIdx + 2) % 3];
              const dA = dists[loneIdx];
              const dB = dists[(loneIdx + 1) % 3];
              const dC = dists[(loneIdx + 2) % 3];

              const pAB = intersectEdge(vA, dA, vB, dB);
              const pAC = intersectEdge(vA, dA, vC, dC);

              if (loneIsIn) {
                innerTris.push([vA, pAB, pAC]);
                outerTris.push([pAB, vB, vC]);
                outerTris.push([pAB, vC, pAC]);
              } else {
                outerTris.push([vA, pAB, pAC]);
                innerTris.push([pAB, vB, vC]);
                innerTris.push([pAB, vC, pAC]);
              }
            }
          };

          const passthroughOrigTris: Array<[number, number, number]> = [];
          const padXMin = minX - 0.11;
          const padXMax = maxX + 0.11;
          const padZMin = minZ - 0.11;
          const padZMax = maxZ + 0.11;
          for (let t = 0; t < triCount; t++) {
            const i0 = geo.index ? geo.index.getX(t * 3) : t * 3;
            const i1 = geo.index ? geo.index.getX(t * 3 + 1) : t * 3 + 1;
            const i2 = geo.index ? geo.index.getX(t * 3 + 2) : t * 3 + 2;
            if (
              (worldY[i0] + worldY[i1] + worldY[i2]) / 3 < minY ||
              (worldX[i0] < padXMin && worldX[i1] < padXMin && worldX[i2] < padXMin) ||
              (worldX[i0] > padXMax && worldX[i1] > padXMax && worldX[i2] > padXMax) ||
              (worldZ[i0] < padZMin && worldZ[i1] < padZMin && worldZ[i2] < padZMin) ||
              (worldZ[i0] > padZMax && worldZ[i1] > padZMax && worldZ[i2] > padZMax)
            ) {
              passthroughOrigTris.push([i0, i1, i2]);
              continue;
            }
            processTri(readVert(i0), readVert(i1), readVert(i2), 3);
          }

          if (innerTris.length === 0) return null;

          // Rebuild outer mesh in srcMesh local space (copying untouched passthrough vertices directly without matrix round-tripping)
          const totalOuterTris = passthroughOrigTris.length + outerTris.length;
          const outP = new Float32Array(totalOuterTris * 9);
          const outN = normAttr ? new Float32Array(totalOuterTris * 9) : null;
          const outU = uvAttr ? new Float32Array(totalOuterTris * 6) : null;
          const localP = new THREE.Vector3();
          const localN = new THREE.Vector3();
          let oi = 0;
          let ou = 0;
          for (const tri of passthroughOrigTris) {
            for (const vi of tri) {
              outP[oi] = posAttr.getX(vi);
              outP[oi + 1] = posAttr.getY(vi);
              outP[oi + 2] = posAttr.getZ(vi);
              if (outN && normAttr) {
                outN[oi] = normAttr.getX(vi);
                outN[oi + 1] = normAttr.getY(vi);
                outN[oi + 2] = normAttr.getZ(vi);
              }
              if (outU && uvAttr) {
                outU[ou] = uvAttr.getX(vi);
                outU[ou + 1] = uvAttr.getY(vi);
                ou += 2;
              }
              oi += 3;
            }
          }
          for (const tri of outerTris) {
            for (const cv of tri) {
              localP.copy(cv.pos).applyMatrix4(invWorld);
              outP[oi] = localP.x;
              outP[oi + 1] = localP.y;
              outP[oi + 2] = localP.z;
              if (outN) {
                localN.copy(cv.norm).applyMatrix3(invNormalMat).normalize();
                outN[oi] = localN.x;
                outN[oi + 1] = localN.y;
                outN[oi + 2] = localN.z;
              }
              if (outU) {
                outU[ou] = cv.uv.x;
                outU[ou + 1] = cv.uv.y;
                ou += 2;
              }
              oi += 3;
            }
          }
          const newOuterGeo = new THREE.BufferGeometry();
          newOuterGeo.setAttribute('position', new THREE.BufferAttribute(outP, 3));
          if (outN) newOuterGeo.setAttribute('normal', new THREE.BufferAttribute(outN, 3));
          if (outU) {
            newOuterGeo.setAttribute('uv', new THREE.BufferAttribute(outU, 2));
            newOuterGeo.setAttribute('uv2', new THREE.BufferAttribute(outU, 2));
          }
          newOuterGeo.computeBoundingSphere();
          srcMesh.geometry.dispose();
          srcMesh.geometry = newOuterGeo;

          // Build inner panel mesh centered at pivot
          // If srcMesh has a negative matrixWorld determinant (mirrored scale), flip triangle winding (1 <-> 2)
          // so world-space triangles keep their true outward front-face winding!
          const flipWinding = srcMesh.matrixWorld.determinant() < 0;
          const inP = new Float32Array(innerTris.length * 9);
          const inN = normAttr ? new Float32Array(innerTris.length * 9) : null;
          const inU = uvAttr ? new Float32Array(innerTris.length * 6) : null;
          let ii = 0;
          let iu = 0;
          for (const tri of innerTris) {
            const ordered: [ClipVert, ClipVert, ClipVert] = flipWinding
              ? [tri[0], tri[2], tri[1]]
              : tri;
            for (const cv of ordered) {
              inP[ii] = cv.pos.x - pivot.x;
              inP[ii + 1] = cv.pos.y - pivot.y;
              inP[ii + 2] = cv.pos.z - pivot.z;
              if (inN) {
                inN[ii] = cv.norm.x;
                inN[ii + 1] = cv.norm.y;
                inN[ii + 2] = cv.norm.z;
              }
              if (inU) {
                inU[iu] = cv.uv.x;
                inU[iu + 1] = cv.uv.y;
                iu += 2;
              }
              ii += 3;
            }
          }
          const innerGeo = new THREE.BufferGeometry();
          innerGeo.setAttribute('position', new THREE.BufferAttribute(inP, 3));
          if (inN) innerGeo.setAttribute('normal', new THREE.BufferAttribute(inN, 3));
          if (inU) {
            innerGeo.setAttribute('uv', new THREE.BufferAttribute(inU, 2));
            innerGeo.setAttribute('uv2', new THREE.BufferAttribute(inU, 2));
          }
          innerGeo.computeBoundingSphere();
          const mat = Array.isArray(srcMesh.material)
            ? srcMesh.material.map((m) => m.clone())
            : srcMesh.material.clone();
          return new THREE.Mesh(innerGeo, mat);
        };

        /**
         * Extracts whole connected mesh components belonging to the front passenger bucket seat
         * so no backrest or cushion triangles are ever jaggedly sliced.
         */
        const extractSeatByComponents = (
          srcMesh: THREE.Mesh,
          pivot: THREE.Vector3
        ): THREE.Mesh | null => {
          const geo = srcMesh.geometry;
          const posAttr = geo.attributes.position;
          const normAttr = geo.attributes.normal;
          const uvAttr = geo.attributes.uv;
          if (!posAttr) return null;

          srcMesh.updateMatrixWorld(true);
          const normalMat = new THREE.Matrix3().getNormalMatrix(srcMesh.matrixWorld);
          const triCount = geo.index ? geo.index.count / 3 : posAttr.count / 3;

          // Build vertex-to-vertex adjacency across triangles
          const vCount = posAttr.count;
          const adj: number[][] = Array.from({ length: vCount }, () => []);
          for (let t = 0; t < triCount; t++) {
            const a = geo.index ? geo.index.getX(t * 3) : t * 3;
            const b = geo.index ? geo.index.getX(t * 3 + 1) : t * 3 + 1;
            const c = geo.index ? geo.index.getX(t * 3 + 2) : t * 3 + 2;
            adj[a].push(b, c);
            adj[b].push(a, c);
            adj[c].push(a, b);
          }

          const compId = new Int32Array(vCount).fill(-1);
          const compIsPassengerSeat: boolean[] = [];
          const vTmp = new THREE.Vector3();
          let cIdx = 0;

          for (let i = 0; i < vCount; i++) {
            if (compId[i] !== -1) continue;
            const queue = [i];
            compId[i] = cIdx;
            let minX = Infinity, maxX = -Infinity;
            let minY = Infinity, maxY = -Infinity;
            let minZ = Infinity, maxZ = -Infinity;
            let head = 0;
            while (head < queue.length) {
              const u = queue[head++];
              vTmp.fromBufferAttribute(posAttr, u).applyMatrix4(srcMesh.matrixWorld);
              if (vTmp.x < minX) minX = vTmp.x;
              if (vTmp.x > maxX) maxX = vTmp.x;
              if (vTmp.y < minY) minY = vTmp.y;
              if (vTmp.y > maxY) maxY = vTmp.y;
              if (vTmp.z < minZ) minZ = vTmp.z;
              if (vTmp.z > maxZ) maxZ = vTmp.z;
              for (const w of adj[u]) {
                if (compId[w] === -1) {
                  compId[w] = cIdx;
                  queue.push(w);
                }
              }
            }
            const isSeat =
              minX > 0.04 &&
              maxX < 0.63 &&
              minY > 0.30 &&
              maxY < 0.96 &&
              minZ > -0.505 &&
              maxZ < 0.30;
            compIsPassengerSeat.push(isSeat);
            cIdx++;
          }

          const extractedTris: Array<[number, number, number]> = [];
          const keptIdx: number[] = [];
          for (let t = 0; t < triCount; t++) {
            const a = geo.index ? geo.index.getX(t * 3) : t * 3;
            const b = geo.index ? geo.index.getX(t * 3 + 1) : t * 3 + 1;
            const c = geo.index ? geo.index.getX(t * 3 + 2) : t * 3 + 2;
            if (compIsPassengerSeat[compId[a]]) {
              extractedTris.push([a, b, c]);
            } else {
              keptIdx.push(a, b, c);
            }
          }

          if (extractedTris.length === 0) return null;

          const flipSeatWinding = srcMesh.matrixWorld.determinant() < 0;
          const outPos = new Float32Array(extractedTris.length * 9);
          const outNorm = normAttr ? new Float32Array(extractedTris.length * 9) : null;
          const outUv = uvAttr ? new Float32Array(extractedTris.length * 6) : null;
          const nTmp2 = new THREE.Vector3();
          let pIdx = 0;
          let uIdx = 0;
          for (const tri of extractedTris) {
            const ordered: [number, number, number] = flipSeatWinding
              ? [tri[0], tri[2], tri[1]]
              : tri;
            for (const vi of ordered) {
              vTmp.fromBufferAttribute(posAttr, vi).applyMatrix4(srcMesh.matrixWorld).sub(pivot);
              outPos[pIdx] = vTmp.x;
              outPos[pIdx + 1] = vTmp.y;
              outPos[pIdx + 2] = vTmp.z;
              if (outNorm && normAttr) {
                nTmp2.fromBufferAttribute(normAttr, vi).applyMatrix3(normalMat).normalize();
                outNorm[pIdx] = nTmp2.x;
                outNorm[pIdx + 1] = nTmp2.y;
                outNorm[pIdx + 2] = nTmp2.z;
              }
              if (outUv && uvAttr) {
                outUv[uIdx] = uvAttr.getX(vi);
                outUv[uIdx + 1] = uvAttr.getY(vi);
                uIdx += 2;
              }
              pIdx += 3;
            }
          }

          geo.setIndex(keptIdx);
          geo.computeBoundingSphere();

          const newGeo = new THREE.BufferGeometry();
          newGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
          if (outNorm) newGeo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
          if (outUv) newGeo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
          newGeo.computeBoundingSphere();
          const mat = Array.isArray(srcMesh.material)
            ? srcMesh.material.map((m) => m.clone())
            : srcMesh.material.clone();
          return new THREE.Mesh(newGeo, mat);
        };

        // Build a compact ~570-triangle proxy mesh of ONLY the upper roof crown (y > 1.20) BEFORE carving the opening
        // so the 2,048 perimeter-ring raycasts complete in ~25ms instead of brute-forcing 34,029 full-body triangles (3,650ms)
        const roofOuterMeshes = roofHatchSourceMeshes.filter((m) =>
          m.name.toLowerCase().includes('sm_roof_101') && m.name.toLowerCase().includes('013_db5')
        );
        const crownPositions: number[] = [];
        const cV0 = new THREE.Vector3();
        const cV1 = new THREE.Vector3();
        const cV2 = new THREE.Vector3();
        for (const rm of roofOuterMeshes) {
          const rGeo = rm.geometry;
          const rPos = rGeo.attributes.position;
          if (!rPos) continue;
          rm.updateMatrixWorld(true);
          const rTriCount = rGeo.index ? rGeo.index.count / 3 : rPos.count / 3;
          for (let t = 0; t < rTriCount; t++) {
            const i0 = rGeo.index ? rGeo.index.getX(t * 3) : t * 3;
            const i1 = rGeo.index ? rGeo.index.getX(t * 3 + 1) : t * 3 + 1;
            const i2 = rGeo.index ? rGeo.index.getX(t * 3 + 2) : t * 3 + 2;
            cV0.fromBufferAttribute(rPos, i0).applyMatrix4(rm.matrixWorld);
            cV1.fromBufferAttribute(rPos, i1).applyMatrix4(rm.matrixWorld);
            cV2.fromBufferAttribute(rPos, i2).applyMatrix4(rm.matrixWorld);
            if (cV0.y > 1.18 || cV1.y > 1.18 || cV2.y > 1.18) {
              crownPositions.push(cV0.x, cV0.y, cV0.z, cV1.x, cV1.y, cV1.z, cV2.x, cV2.y, cV2.z);
            }
          }
        }
        const crownProxyGeo = new THREE.BufferGeometry();
        crownProxyGeo.setAttribute('position', new THREE.Float32BufferAttribute(crownPositions, 3));
        crownProxyGeo.computeBoundingSphere();
        const crownProxyMesh = new THREE.Mesh(
          crownProxyGeo,
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
        );
        const roofRaycastTargets = crownPositions.length > 0 ? [crownProxyMesh] : roofOuterMeshes;
        const roofYCache = new Map<string, number>();
        const roofSurfaceY = (x: number, z: number): number => {
          const key = `${Math.round(x * 10000)},${Math.round(z * 10000)}`;
          const cached = roofYCache.get(key);
          if (cached !== undefined) return cached;
          trunkRay.set(new THREE.Vector3(x, 1.65, z), trunkDown);
          const hits = trunkRay.intersectObjects(roofRaycastTargets, false);
          const yVal = hits.length > 0
            ? hits[0].point.y
            : 1.380 - 0.14 * x * x - 0.08 * (z + 0.18) * (z + 0.18);
          roofYCache.set(key, yVal);
          return yVal;
        };

        // Extract full passenger-side roof panel & inner headliner/trim layers using exact SDF triangle clipping
        // Aligned inboard of the left cant rail (x ∈ [0.005, 0.518]) and widened fore-aft to match the left door chrome window frame (z ∈ [-0.595, +0.215], r = 0.068)
        const roofPanelCenter = new THREE.Vector3(0.2615, roofSurfaceY(0.2615, -0.190), -0.190);
        const roofPanelMeshes: THREE.Mesh[] = [];
        for (const rMesh of roofHatchSourceMeshes) {
          const isOuterRoof = rMesh.name.toLowerCase().includes('sm_roof_101') && rMesh.name.toLowerCase().includes('013_db5');
          const extracted = clipMeshByRoundedRect(
            rMesh,
            roofPanelCenter,
            0.005,
            0.518,
            -0.595,
            0.215,
            0.068,
            1.16
          );
          // Carve all overlapping outer roof, chrome rail, inner frame, sun visor, and headliner/trim layers so the opening is 100% free of stray triangles,
          // and attach the outer Silver Birch roof panel (with corrected outward winding) to roofHatchGroup so closed roof is 100% flush & seamless
          if (extracted && isOuterRoof) roofPanelMeshes.push(extracted);
        }

        // Extract ONLY whole connected components of the front passenger Connolly leather bucket seat (zero jagged backrest cuts, no extra floor/door/rear trim)
        const passengerSeatCenter = new THREE.Vector3(0.33, 0.56, -0.14);
        const passengerSeatMeshes: THREE.Mesh[] = [];
        for (const sMesh of passengerSeatSourceMeshes) {
          const extracted = extractSeatByComponents(sMesh, passengerSeatCenter);
          if (extracted) passengerSeatMeshes.push(extracted);
        }

        const leftTopPivotPos = new THREE.Vector3(0.6325, 0.812, -2.172);
        const rightClusterPivotPos = new THREE.Vector3(-0.6325, 0.556, -2.172);
        const leftTopMeshes: THREE.Mesh[] = [];
        const rightClusterMeshes: THREE.Mesh[] = [];

        for (const lightMesh of rearLightMeshes) {
          const geo = lightMesh.geometry;
          const posAttr = geo.attributes.position;
          const normAttr = geo.attributes.normal;
          const uvAttr = geo.attributes.uv;
          if (!posAttr) continue;

          lightMesh.updateMatrixWorld(true);
          const normalMat = new THREE.Matrix3().getNormalMatrix(lightMesh.matrixWorld);
          const v0 = new THREE.Vector3();
          const nTmp = new THREE.Vector3();

          // Build spatial + topological connected components across vertices so each Lucas lens, reflector bowl,
          // chrome bezel, and lens screw stays 100% intact (never sliced by a raw Y threshold)
          const vCount = posAttr.count;
          const worldPts: THREE.Vector3[] = new Array(vCount);
          const weldMap = new Map<string, number[]>();
          for (let vi = 0; vi < vCount; vi++) {
            const p = new THREE.Vector3().fromBufferAttribute(posAttr, vi).applyMatrix4(lightMesh.matrixWorld);
            worldPts[vi] = p;
            const key = `${Math.round(p.x * 10000)},${Math.round(p.y * 10000)},${Math.round(p.z * 10000)}`;
            const bucket = weldMap.get(key);
            if (bucket) bucket.push(vi);
            else weldMap.set(key, [vi]);
          }

          const adj: number[][] = Array.from({ length: vCount }, () => []);
          for (const bucket of weldMap.values()) {
            for (let i = 1; i < bucket.length; i++) {
              adj[bucket[0]].push(bucket[i]);
              adj[bucket[i]].push(bucket[0]);
            }
          }

          const triCount = geo.index ? geo.index.count / 3 : posAttr.count / 3;
          for (let t = 0; t < triCount; t++) {
            const i0 = geo.index ? geo.index.getX(t * 3) : t * 3;
            const i1 = geo.index ? geo.index.getX(t * 3 + 1) : t * 3 + 1;
            const i2 = geo.index ? geo.index.getX(t * 3 + 2) : t * 3 + 2;
            adj[i0].push(i1, i2);
            adj[i1].push(i0, i2);
            adj[i2].push(i0, i1);
          }

          const compId = new Int32Array(vCount).fill(-1);
          const compCategory: Array<'leftTop' | 'rightCluster' | 'static'> = [];
          let cIdx = 0;
          for (let vi = 0; vi < vCount; vi++) {
            if (compId[vi] !== -1) continue;
            const queue = [vi];
            compId[vi] = cIdx;
            let minX = Infinity, maxX = -Infinity;
            let minY = Infinity, maxY = -Infinity;
            for (let h = 0; h < queue.length; h++) {
              const u = queue[h];
              const p = worldPts[u];
              if (p.x < minX) minX = p.x;
              if (p.x > maxX) maxX = p.x;
              if (p.y < minY) minY = p.y;
              if (p.y > maxY) maxY = p.y;
              for (const w of adj[u]) {
                if (compId[w] === -1) {
                  compId[w] = cIdx;
                  queue.push(w);
                }
              }
            }
            const midX = 0.5 * (minX + maxX);
            const midY = 0.5 * (minY + maxY);
            if (midX < 0) {
              compCategory.push('rightCluster');
            } else if (midY > 0.7265) {
              // Top amber lamp component sits in y ∈ [0.727, 0.812]; middle red brake lamp is y ∈ [0.641, 0.726]
              compCategory.push('leftTop');
            } else {
              compCategory.push('static');
            }
            cIdx++;
          }

          const flipLightWinding = lightMesh.matrixWorld.determinant() < 0;
          const buildExtractedMesh = (tris: Array<[number, number, number]>, pivot: THREE.Vector3): THREE.Mesh | null => {
            if (tris.length === 0) return null;
            const outPos = new Float32Array(tris.length * 9);
            const outNorm = normAttr ? new Float32Array(tris.length * 9) : null;
            const outUv = uvAttr ? new Float32Array(tris.length * 6) : null;
            let pIdx = 0;
            let uIdx = 0;
            for (const tri of tris) {
              const ordered: [number, number, number] = flipLightWinding
                ? [tri[0], tri[2], tri[1]]
                : tri;
              for (const vi of ordered) {
                v0.copy(worldPts[vi]).sub(pivot);
                outPos[pIdx] = v0.x;
                outPos[pIdx + 1] = v0.y;
                outPos[pIdx + 2] = v0.z;
                if (outNorm && normAttr) {
                  nTmp.fromBufferAttribute(normAttr, vi).applyMatrix3(normalMat).normalize();
                  outNorm[pIdx] = nTmp.x;
                  outNorm[pIdx + 1] = nTmp.y;
                  outNorm[pIdx + 2] = nTmp.z;
                }
                if (outUv && uvAttr) {
                  outUv[uIdx] = uvAttr.getX(vi);
                  outUv[uIdx + 1] = uvAttr.getY(vi);
                  uIdx += 2;
                }
                pIdx += 3;
              }
            }
            const newGeo = new THREE.BufferGeometry();
            newGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
            if (outNorm) newGeo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
            if (outUv) newGeo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
            newGeo.computeBoundingSphere();
            const mat = Array.isArray(lightMesh.material)
              ? lightMesh.material.map((m) => m.clone())
              : lightMesh.material.clone();
            return new THREE.Mesh(newGeo, mat);
          };

          const leftTopTris: Array<[number, number, number]> = [];
          const rightTris: Array<[number, number, number]> = [];
          const keptStaticIdx: number[] = [];

          for (let t = 0; t < triCount; t++) {
            const i0 = geo.index ? geo.index.getX(t * 3) : t * 3;
            const i1 = geo.index ? geo.index.getX(t * 3 + 1) : t * 3 + 1;
            const i2 = geo.index ? geo.index.getX(t * 3 + 2) : t * 3 + 2;
            const cat = compCategory[compId[i0]];
            if (cat === 'rightCluster') {
              rightTris.push([i0, i1, i2]);
            } else if (cat === 'leftTop') {
              leftTopTris.push([i0, i1, i2]);
            } else {
              keptStaticIdx.push(i0, i1, i2);
            }
          }

          const ltMesh = buildExtractedMesh(leftTopTris, leftTopPivotPos);
          if (ltMesh) leftTopMeshes.push(ltMesh);
          const rcMesh = buildExtractedMesh(rightTris, rightClusterPivotPos);
          if (rcMesh) rightClusterMeshes.push(rcMesh);

          geo.setIndex(keptStaticIdx);
          geo.computeBoundingSphere();
        }

        if (onLoadProgressRef.current) onLoadProgressRef.current(89);
        await yieldFrame();
        if (disposed) return;

        // Extract the original 3-eared Borrani knock-off spinners from the rear wire wheels (Ani_Wheel_BL44 & Ani_Disc_Scale_BR6)
        // while leaving the inner splined wheel hub barrel (Comp 63/64) and all 72 wire spokes attached to the wheel!
        // Measure wheel hub center dynamically from each rimMesh's live world bounding box so grounding adjustments never desync the spin axis.
        const leftSpinnerPivotPos = new THREE.Vector3(0.8175, 0.3382, -1.0177);
        const rightSpinnerPivotPos = new THREE.Vector3(-0.8177, 0.3385, -1.0181);
        const leftSpinnerMeshes: THREE.Mesh[] = [];
        const rightSpinnerMeshes: THREE.Mesh[] = [];

        for (const rimMesh of rearRimMeshes) {
          const geo = rimMesh.geometry;
          const posAttr = geo.attributes.position;
          const normAttr = geo.attributes.normal;
          const uvAttr = geo.attributes.uv;
          if (!posAttr) continue;

          rimMesh.updateMatrixWorld(true);
          const rimBox = computeFastMeshBox(rimMesh);
          const rimCenter = new THREE.Vector3();
          rimBox.getCenter(rimCenter);

          const isLeftWheel = rimMesh.name.toLowerCase().includes('bl44');
          const pivotPos = isLeftWheel ? leftSpinnerPivotPos : rightSpinnerPivotPos;
          pivotPos.set(isLeftWheel ? 0.8175 : -0.8177, rimCenter.y, rimCenter.z);

          const rme = rimMesh.matrixWorld.elements;
          const normalMat = new THREE.Matrix3().getNormalMatrix(rimMesh.matrixWorld);
          const vCount = posAttr.count;
          // Only vertices with |x| >= 0.8165 && r < 0.095 around the live wheel hub center can belong to the outer knock-off spinner component.
          // Pre-filter vertices in a flat typed array and only weld candidate vertices at |x| >= 0.8160 && r < 0.096 (~350 verts instead of 25,000)
          const vEligible = new Uint8Array(vCount);
          const candWx = new Float32Array(vCount);
          const candWy = new Float32Array(vCount);
          const candWz = new Float32Array(vCount);
          const weldMap = new Map<string, number[]>();
          for (let vi = 0; vi < vCount; vi++) {
            const lx = posAttr.getX(vi);
            const ly = posAttr.getY(vi);
            const lz = posAttr.getZ(vi);
            const wx = rme[0] * lx + rme[4] * ly + rme[8] * lz + rme[12];
            const absX = Math.abs(wx);
            if (absX < 0.8160) continue;
            const wy = rme[1] * lx + rme[5] * ly + rme[9] * lz + rme[13];
            const wz = rme[2] * lx + rme[6] * ly + rme[10] * lz + rme[14];
            const r = Math.hypot(wy - rimCenter.y, wz - rimCenter.z);
            if (r >= 0.096) continue;
            candWx[vi] = wx;
            candWy[vi] = wy;
            candWz[vi] = wz;
            vEligible[vi] = absX >= 0.8165 && r < 0.095 ? 1 : 2;
            const key = `${Math.round(wx * 10000)},${Math.round(wy * 10000)},${Math.round(wz * 10000)}`;
            const bucket = weldMap.get(key);
            if (bucket) bucket.push(vi);
            else weldMap.set(key, [vi]);
          }

          const adj = new Map<number, number[]>();
          const addEdge = (a: number, b: number) => {
            let listA = adj.get(a);
            if (!listA) {
              listA = [];
              adj.set(a, listA);
            }
            listA.push(b);
          };
          for (const bucket of weldMap.values()) {
            for (let i = 1; i < bucket.length; i++) {
              addEdge(bucket[0], bucket[i]);
              addEdge(bucket[i], bucket[0]);
            }
          }

          // Any candidate vertex connected by a triangle to a non-eligible vertex (vEligible !== 1) is disqualified
          const disqualified = new Uint8Array(vCount);
          const triCount = geo.index ? geo.index.count / 3 : posAttr.count / 3;
          for (let t = 0; t < triCount; t++) {
            const i0 = geo.index ? geo.index.getX(t * 3) : t * 3;
            const i1 = geo.index ? geo.index.getX(t * 3 + 1) : t * 3 + 1;
            const i2 = geo.index ? geo.index.getX(t * 3 + 2) : t * 3 + 2;
            const e0 = vEligible[i0] === 1;
            const e1 = vEligible[i1] === 1;
            const e2 = vEligible[i2] === 1;
            if (!e0 && !e1 && !e2) continue;
            if (e0 && e1 && e2) {
              addEdge(i0, i1);
              addEdge(i1, i0);
              addEdge(i1, i2);
              addEdge(i2, i1);
              addEdge(i2, i0);
              addEdge(i0, i2);
            } else {
              if (e0) disqualified[i0] = 1;
              if (e1) disqualified[i1] = 1;
              if (e2) disqualified[i2] = 1;
            }
          }
          for (let vi = 0; vi < vCount; vi++) {
            if (vEligible[vi] === 2) disqualified[vi] = 1;
          }
          // Flood-fill disqualification across welded/adjacent candidate vertices
          const dqQueue: number[] = [];
          for (const vi of adj.keys()) {
            if (disqualified[vi]) dqQueue.push(vi);
          }
          for (let h = 0; h < dqQueue.length; h++) {
            const u = dqQueue[h];
            const neighbors = adj.get(u);
            if (!neighbors) continue;
            for (const w of neighbors) {
              if (!disqualified[w]) {
                disqualified[w] = 1;
                dqQueue.push(w);
              }
            }
          }

          const spinnerTris: Array<[number, number, number]> = [];
          const keptRimIdx: number[] = [];

          for (let t = 0; t < triCount; t++) {
            const i0 = geo.index ? geo.index.getX(t * 3) : t * 3;
            const i1 = geo.index ? geo.index.getX(t * 3 + 1) : t * 3 + 1;
            const i2 = geo.index ? geo.index.getX(t * 3 + 2) : t * 3 + 2;
            if (vEligible[i0] === 1 && !disqualified[i0]) {
              spinnerTris.push([i0, i1, i2]);
            } else {
              keptRimIdx.push(i0, i1, i2);
            }
          }

          if (spinnerTris.length > 0) {
            const flipRimWinding = rimMesh.matrixWorld.determinant() < 0;
            const outPos = new Float32Array(spinnerTris.length * 9);
            const outNorm = normAttr ? new Float32Array(spinnerTris.length * 9) : null;
            const outUv = uvAttr ? new Float32Array(spinnerTris.length * 6) : null;
            const nTmp = new THREE.Vector3();
            let pIdx = 0;
            let uIdx = 0;
            for (const tri of spinnerTris) {
              const ordered: [number, number, number] = flipRimWinding
                ? [tri[0], tri[2], tri[1]]
                : tri;
              for (const vi of ordered) {
                outPos[pIdx] = candWx[vi] - pivotPos.x;
                outPos[pIdx + 1] = candWy[vi] - pivotPos.y;
                outPos[pIdx + 2] = candWz[vi] - pivotPos.z;
                if (outNorm && normAttr) {
                  nTmp.fromBufferAttribute(normAttr, vi).applyMatrix3(normalMat).normalize();
                  outNorm[pIdx] = nTmp.x;
                  outNorm[pIdx + 1] = nTmp.y;
                  outNorm[pIdx + 2] = nTmp.z;
                }
                if (outUv && uvAttr) {
                  outUv[uIdx] = uvAttr.getX(vi);
                  outUv[uIdx + 1] = uvAttr.getY(vi);
                  uIdx += 2;
                }
                pIdx += 3;
              }
            }
            const spinnerGeo = new THREE.BufferGeometry();
            spinnerGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
            if (outNorm) spinnerGeo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
            if (outUv) spinnerGeo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
            spinnerGeo.computeBoundingSphere();
            const mat = Array.isArray(rimMesh.material)
              ? rimMesh.material.map((m) => m.clone())
              : rimMesh.material.clone();
            const extractedSpinner = new THREE.Mesh(spinnerGeo, mat);
            if (isLeftWheel) leftSpinnerMeshes.push(extractedSpinner);
            else rightSpinnerMeshes.push(extractedSpinner);

            geo.setIndex(keptRimIdx);
            geo.computeBoundingSphere();
          }
        }

        // Measure exact live world-space coordinates of the twin rear exhaust tips (SK_Exhaust_101)
        let exTipMinZ = Infinity;
        const exTipVerts: THREE.Vector3[] = [];
        const exV = new THREE.Vector3();
        for (const exMesh of exhaustMeshes) {
          const posAttr = exMesh.geometry.attributes.position;
          if (!posAttr) continue;
          exMesh.updateMatrixWorld(true);
          for (let vi = 0; vi < posAttr.count; vi++) {
            exV.fromBufferAttribute(posAttr, vi).applyMatrix4(exMesh.matrixWorld);
            if (exV.z < -2.18) {
              if (exV.z < exTipMinZ) exTipMinZ = exV.z;
              exTipVerts.push(exV.clone());
            }
          }
        }
        const tipBandVerts = exTipVerts.filter((v) => v.z < exTipMinZ + 0.035);
        const clampBandVerts = exTipVerts.filter(
          (v) => v.z >= exTipMinZ + 0.095 && v.z <= exTipMinZ + 0.155
        );
        let exhaustAnchor: ExhaustSmokeAnchor | undefined;
        if (tipBandVerts.length > 0) {
          let sumX = 0;
          for (const v of tipBandVerts) sumX += v.x;
          const midX = sumX / tipBandVerts.length;
          const innerBox = new THREE.Box3();
          const outerBox = new THREE.Box3();
          for (const v of tipBandVerts) {
            if (v.x < midX) innerBox.expandByPoint(v);
            else outerBox.expandByPoint(v);
          }
          if (!innerBox.isEmpty() && !outerBox.isEmpty()) {
            const innerR = 0.5 * (innerBox.max.x - innerBox.min.x);
            const outerR = 0.5 * (outerBox.max.x - outerBox.min.x);
            const tipPipeY = 0.25 * (innerBox.min.y + innerBox.max.y + outerBox.min.y + outerBox.max.y);

            let clampPipeY = tipPipeY;
            let pipePitchX = 0;
            if (clampBandVerts.length > 0) {
              const clampBox = new THREE.Box3();
              const rearHalfBox = new THREE.Box3();
              const frontHalfBox = new THREE.Box3();
              const midClampZ = exTipMinZ + 0.068;
              for (const v of clampBandVerts) {
                clampBox.expandByPoint(v);
                if (v.z < midClampZ) rearHalfBox.expandByPoint(v);
                else frontHalfBox.expandByPoint(v);
              }
              clampPipeY = 0.5 * (clampBox.min.y + clampBox.max.y);
              if (!rearHalfBox.isEmpty() && !frontHalfBox.isEmpty()) {
                const yRear = 0.5 * (rearHalfBox.min.y + rearHalfBox.max.y);
                const yFront = 0.5 * (frontHalfBox.min.y + frontHalfBox.max.y);
                const zRear = 0.5 * (rearHalfBox.min.z + rearHalfBox.max.z);
                const zFront = 0.5 * (frontHalfBox.min.z + frontHalfBox.max.z);
                pipePitchX = Math.atan2(yRear - yFront, Math.max(0.005, zFront - zRear));
              }
            }

            exhaustAnchor = {
              innerPipeX: 0.5 * (innerBox.min.x + innerBox.max.x),
              outerPipeX: 0.5 * (outerBox.min.x + outerBox.max.x),
              pipeY: tipPipeY,
              clampPipeY,
              pipePitchX,
              pipeTipZ: exTipMinZ,
              pipeRadius: Math.max(0.024, 0.5 * (innerR + outerR)),
            };
          }
        }

        // Raycast exact live GLB surface anchors for Front & Rear Revolving Number Plates
        const plateRay = new THREE.Raycaster();
        const plateAnchors: PlateMountAnchors = {};
        if (trunkMeshes.length > 0) {
          plateRay.set(new THREE.Vector3(0, 0.61, -2.6), new THREE.Vector3(0, 0, 1));
          const rearBotHits = plateRay.intersectObjects(trunkMeshes, false);
          plateRay.set(new THREE.Vector3(0, 0.66, -2.6), new THREE.Vector3(0, 0, 1));
          const rearTopHits = plateRay.intersectObjects(trunkMeshes, false);
          if (rearBotHits.length > 0 && rearTopHits.length > 0) {
            const zBot = rearBotHits[0].point.z;
            const zTop = rearTopHits[0].point.z;
            const zMid = 0.5 * (zBot + zTop);
            const tiltX = Math.atan2(zTop - zBot, 0.05);
            plateAnchors.rear = { y: 0.635, z: zMid - 0.002, tiltX };
          }
        }
        if (frontBumperMeshes.length > 0) {
          plateRay.set(new THREE.Vector3(0, 0.20, 2.22), new THREE.Vector3(0, 1, 0));
          const bumperBotHits = plateRay.intersectObjects(frontBumperMeshes, false);
          plateRay.set(new THREE.Vector3(0, 0.42, 2.60), new THREE.Vector3(0, 0, -1));
          const bumperFrontHits = plateRay.intersectObjects(frontBumperMeshes, false);
          plateRay.set(new THREE.Vector3(0, 0.31, 2.60), new THREE.Vector3(0, 0, -1));
          const valanceHits =
            bodyShellMeshes.length > 0 ? plateRay.intersectObjects(bodyShellMeshes, false) : [];
          if (bumperBotHits.length > 0 && bumperFrontHits.length > 0) {
            const bumperBotY = bumperBotHits[0].point.y;
            const bumperFrontZ = bumperFrontHits[0].point.z;
            const valanceZ = valanceHits.length > 0 ? valanceHits[0].point.z : bumperFrontZ - 0.045;
            plateAnchors.front = {
              y: bumperBotY - 0.056,
              z: Math.min(bumperFrontZ - 0.030, valanceZ + 0.014),
              tiltX: -0.03,
            };
          }
        }

        // Extract original GLB chrome over-riders from SM_Bumper_F_101 and SM_Bumper_B_101
        // so the hydraulic battering rams animate the car's real factory over-riders with zero duplicates
        const extractBumperOverRiders = (
          meshes: THREE.Mesh[],
          isFront: boolean,
          minAbsX: number,
          maxAbsX: number
        ): { left?: BumperOverRiderSlot; right?: BumperOverRiderSlot } => {
          const leftMeshes: THREE.Mesh[] = [];
          const rightMeshes: THREE.Mesh[] = [];
          const leftBox = new THREE.Box3();
          const rightBox = new THREE.Box3();
          let barMinY = Infinity;
          let barMaxY = -Infinity;
          let barTipZ = isFront ? -Infinity : Infinity;

          const vTmp = new THREE.Vector3();
          for (const bm of meshes) {
            const posAttr = bm.geometry.attributes.position;
            if (!posAttr) continue;
            bm.updateMatrixWorld(true);
            for (let i = 0; i < posAttr.count; i++) {
              vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(bm.matrixWorld);
              const ax = Math.abs(vTmp.x);
              if (ax >= 0.14 && ax <= 0.34) {
                if (vTmp.y < barMinY) barMinY = vTmp.y;
                if (vTmp.y > barMaxY) barMaxY = vTmp.y;
                if (isFront ? vTmp.z > barTipZ : vTmp.z < barTipZ) barTipZ = vTmp.z;
              }
            }
          }
          if (!Number.isFinite(barMinY) || !Number.isFinite(barMaxY)) {
            return {};
          }

          // First pass: identify over-rider triangles and compute exact world bounding boxes
          interface TriSet {
            bm: THREE.Mesh;
            leftTris: Array<[number, number, number]>;
            rightTris: Array<[number, number, number]>;
            keptIdx: number[];
            wx: Float32Array;
            wy: Float32Array;
            wz: Float32Array;
          }
          const perMesh: TriSet[] = [];
          for (const bm of meshes) {
            const geo = bm.geometry;
            const posAttr = geo.attributes.position;
            if (!posAttr) continue;
            bm.updateMatrixWorld(true);
            const vCount = posAttr.count;
            const wx = new Float32Array(vCount);
            const wy = new Float32Array(vCount);
            const wz = new Float32Array(vCount);
            for (let i = 0; i < vCount; i++) {
              vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(bm.matrixWorld);
              wx[i] = vTmp.x;
              wy[i] = vTmp.y;
              wz[i] = vTmp.z;
            }
            const triCount = geo.index ? geo.index.count / 3 : vCount / 3;
            const leftTris: Array<[number, number, number]> = [];
            const rightTris: Array<[number, number, number]> = [];
            const keptIdx: number[] = [];
            for (let t = 0; t < triCount; t++) {
              const i0 = geo.index ? geo.index.getX(t * 3) : t * 3;
              const i1 = geo.index ? geo.index.getX(t * 3 + 1) : t * 3 + 1;
              const i2 = geo.index ? geo.index.getX(t * 3 + 2) : t * 3 + 2;
              const cx = (wx[i0] + wx[i1] + wx[i2]) / 3;
              const cy = (wy[i0] + wy[i1] + wy[i2]) / 3;
              const cz = (wz[i0] + wz[i1] + wz[i2]) / 3;
              const ax = Math.abs(cx);
              const isOverRiderHorn =
                ax >= minAbsX &&
                ax <= maxAbsX &&
                (cy > barMaxY + 0.004 ||
                  cy < barMinY - 0.004 ||
                  (isFront ? cz > barTipZ + 0.006 : cz < barTipZ - 0.006));
              if (isOverRiderHorn) {
                if (cx >= 0) {
                  leftTris.push([i0, i1, i2]);
                  for (const vi of [i0, i1, i2]) {
                    leftBox.expandByPoint(vTmp.set(wx[vi], wy[vi], wz[vi]));
                  }
                } else {
                  rightTris.push([i0, i1, i2]);
                  for (const vi of [i0, i1, i2]) {
                    rightBox.expandByPoint(vTmp.set(wx[vi], wy[vi], wz[vi]));
                  }
                }
              } else {
                keptIdx.push(i0, i1, i2);
              }
            }
            perMesh.push({ bm, leftTris, rightTris, keptIdx, wx, wy, wz });
          }

          const barMidY = 0.5 * (barMinY + barMaxY);
          const leftPivot = !leftBox.isEmpty()
            ? new THREE.Vector3(0.5 * (leftBox.min.x + leftBox.max.x), barMidY, barTipZ)
            : new THREE.Vector3(0.48, barMidY, barTipZ);
          const rightPivot = !rightBox.isEmpty()
            ? new THREE.Vector3(0.5 * (rightBox.min.x + rightBox.max.x), barMidY, barTipZ)
            : new THREE.Vector3(-0.48, barMidY, barTipZ);

          const buildExtracted = (
            bm: THREE.Mesh,
            tris: Array<[number, number, number]>,
            wx: Float32Array,
            wy: Float32Array,
            wz: Float32Array,
            pivot: THREE.Vector3
          ): THREE.Mesh => {
            const geo = bm.geometry;
            const normAttr = geo.attributes.normal;
            const uvAttr = geo.attributes.uv;
            const normalMat = new THREE.Matrix3().getNormalMatrix(bm.matrixWorld);
            const flipWinding = bm.matrixWorld.determinant() < 0;
            const outPos = new Float32Array(tris.length * 9);
            const outNorm = normAttr ? new Float32Array(tris.length * 9) : null;
            const outUv = uvAttr ? new Float32Array(tris.length * 6) : null;
            const nTmp = new THREE.Vector3();
            let pIdx = 0;
            let uIdx = 0;
            for (const tri of tris) {
              const ordered: [number, number, number] = flipWinding
                ? [tri[0], tri[2], tri[1]]
                : tri;
              for (const vi of ordered) {
                outPos[pIdx] = wx[vi] - pivot.x;
                outPos[pIdx + 1] = wy[vi] - pivot.y;
                outPos[pIdx + 2] = wz[vi] - pivot.z;
                if (outNorm && normAttr) {
                  nTmp.fromBufferAttribute(normAttr, vi).applyMatrix3(normalMat).normalize();
                  outNorm[pIdx] = nTmp.x;
                  outNorm[pIdx + 1] = nTmp.y;
                  outNorm[pIdx + 2] = nTmp.z;
                }
                if (outUv && uvAttr) {
                  outUv[uIdx] = uvAttr.getX(vi);
                  outUv[uIdx + 1] = uvAttr.getY(vi);
                  uIdx += 2;
                }
                pIdx += 3;
              }
            }
            const outGeo = new THREE.BufferGeometry();
            outGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
            if (outNorm) outGeo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
            if (outUv) outGeo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
            outGeo.computeBoundingSphere();
            const mat = Array.isArray(bm.material)
              ? bm.material.map((m) => m.clone())
              : bm.material.clone();
            return new THREE.Mesh(outGeo, mat);
          };

          for (const item of perMesh) {
            if (item.leftTris.length === 0 && item.rightTris.length === 0) continue;
            if (item.leftTris.length > 0) {
              leftMeshes.push(
                buildExtracted(item.bm, item.leftTris, item.wx, item.wy, item.wz, leftPivot)
              );
            }
            if (item.rightTris.length > 0) {
              rightMeshes.push(
                buildExtracted(item.bm, item.rightTris, item.wx, item.wy, item.wz, rightPivot)
              );
            }
            item.bm.geometry.setIndex(item.keptIdx);
            item.bm.geometry.computeBoundingSphere();
          }

          return {
            left: leftMeshes.length > 0 ? { meshes: leftMeshes, pivotPos: leftPivot } : undefined,
            right: rightMeshes.length > 0 ? { meshes: rightMeshes, pivotPos: rightPivot } : undefined,
          };
        };

        const frontOverRiders = extractBumperOverRiders(frontBumperMeshes, true, 0.435, 0.538);
        const rearOverRiders = extractBumperOverRiders(rearBumperMeshes, false, 0.430, 0.525);
        const bumperRamExtract: BumperOverRiderExtractData = {
          frontLeft: frontOverRiders.left,
          frontRight: frontOverRiders.right,
          rearLeft: rearOverRiders.left,
          rearRight: rearOverRiders.right,
        };

        const gadgetsRig = createQBranchGadgetsRig(
          trunkShieldProfile,
          {
            leftTopMeshes,
            leftTopPivotPos,
            rightClusterMeshes,
            rightClusterPivotPos,
          },
          {
            roofPanelMeshes,
            roofPanelCenter,
            passengerSeatMeshes,
            passengerSeatCenter,
            roofSurfaceY,
          },
          {
            leftSpinnerMeshes,
            leftSpinnerPivotPos,
            rightSpinnerMeshes,
            rightSpinnerPivotPos,
          },
          exhaustAnchor,
          plateAnchors,
          bumperRamExtract
        );
    scene.add(gadgetsRig.root);
    gadgetsRig.root.updateMatrixWorld(true);
    gadgetsRigRef.current = gadgetsRig;
    registerProceduralSubParts(gadgetsRig.root.name, 'qbranch_gadgets', gadgetsRig.subParts);

    crownProxyGeo.dispose();

    // Create A-pillar hinge pivots for left (+X) and right (-X) doors so clicking a door handle swings that door open/closed
    const leftDoorPivot = new THREE.Group();
    leftDoorPivot.name = 'LeftDoorHingePivot';
    leftDoorPivot.position.set(0.822, 0, 0.602);
    scene.add(leftDoorPivot);
    leftDoorPivot.updateMatrixWorld(true);
    leftDoorPivotRef.current = leftDoorPivot;

    const rightDoorPivot = new THREE.Group();
    rightDoorPivot.name = 'RightDoorHingePivot';
    rightDoorPivot.position.set(-0.822, 0, 0.602);
    scene.add(rightDoorPivot);
    rightDoorPivot.updateMatrixWorld(true);
    rightDoorPivotRef.current = rightDoorPivot;

    // Create hinge pivot for forward-hinged bonnet (hood)
    const hoodPivot = new THREE.Group();
    hoodPivot.name = 'HoodHingePivot';
    hoodPivot.position.set(0, 0.837, 2.133);
    scene.add(hoodPivot);
    hoodPivot.updateMatrixWorld(true);
    hoodPivotRef.current = hoodPivot;

    // Create hinge pivot for rear-opening boot lid (trunk) at its front/top edge
    const trunkBox = new THREE.Box3();
    for (const tm of trunkMeshes) {
      trunkBox.expandByObject(tm);
    }
    const trunkPivot = new THREE.Group();
    trunkPivot.name = 'TrunkHingePivot';
    if (!trunkBox.isEmpty()) {
      trunkPivot.position.set(0, trunkBox.max.y - 0.015, trunkBox.max.z - 0.025);
    } else {
      trunkPivot.position.set(0, 0.90, -1.58);
    }
    scene.add(trunkPivot);
    trunkPivot.updateMatrixWorld(true);
    trunkPivotRef.current = trunkPivot;

    // Attach the rear revolving number plate assembly to the trunk lid so it swings up with the boot
    trunkPivot.attach(gadgetsRig.rearPlateGroup);

    // Dedicated clickable hit-target over the small trunk press-button lock on the rear valance (SM_Roof_101_011)
    const btnBox = new THREE.Box3();
    const btnV = new THREE.Vector3();
    for (const wm of wingBodyMeshes) {
      if (!wm.name.toLowerCase().includes('011_db5')) continue;
      const posAttr = wm.geometry.attributes.position;
      if (!posAttr) continue;
      wm.updateMatrixWorld(true);
      for (let vi = 0; vi < posAttr.count; vi++) {
        btnV.fromBufferAttribute(posAttr, vi).applyMatrix4(wm.matrixWorld);
        if (Math.abs(btnV.x) < 0.045 && btnV.y > 0.42 && btnV.y < 0.50 && btnV.z < -2.14) {
          btnBox.expandByPoint(btnV);
        }
      }
    }
    const btnCenter = !btnBox.isEmpty()
      ? btnBox.getCenter(new THREE.Vector3())
      : new THREE.Vector3(0, 0.460, -2.178);
    const trunkButtonHitTarget = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.040, 16),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    trunkButtonHitTarget.rotation.x = Math.PI / 2;
    trunkButtonHitTarget.position.set(btnCenter.x, btnCenter.y, btnCenter.z - 0.012);
    trunkButtonHitTarget.userData.panelToggle = 'trunk';
    scene.add(trunkButtonHitTarget);
    trunkButtonHitTarget.updateMatrixWorld(true);
    trunkButtonHitTargetRef.current = trunkButtonHitTarget;
    trunkButtonLocalPosRef.current = btnCenter.clone();
    pickableMeshesRef.current.push(trunkButtonHitTarget);

    const seenCarLightMats = new Set<THREE.Material>();
    const registerCarLightMat = (
      mesh: THREE.Mesh,
      kind: 'headlight_bulb' | 'headlight_glass' | 'taillight' | 'plate_light'
    ) => {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (
          (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) &&
          !seenCarLightMats.has(m)
        ) {
          seenCarLightMats.add(m);
          carLightMaterials.push({ mat: m, kind });
        }
      }
    };

    const tmpDoorQuat = new THREE.Quaternion();
    const tmpDoorScale = new THREE.Vector3();
    const tmpDoorPos = new THREE.Vector3();
    for (const part of internalParts) {
      const lowerMeshName = part.meshName.toLowerCase();
      if (part.subsystem === 'doors' && (lowerMeshName.includes('door_fl') || lowerMeshName.includes('door_fr'))) {
        const isLeftDoor = lowerMeshName.includes('door_fl');
        const pivot = isLeftDoor ? leftDoorPivot : rightDoorPivot;
        if (part.mesh.parent) {
          part.mesh.parent.matrixWorld.decompose(tmpDoorPos, tmpDoorQuat, tmpDoorScale);
          part.explodeOffset.multiply(tmpDoorScale).applyQuaternion(tmpDoorQuat);
        }
        pivot.attach(part.mesh);
        part.basePosition.copy(part.mesh.position);
        part.mesh.userData.doorHandleSide = isLeftDoor ? 'left' : 'right';
      } else if (part.subsystem === 'hood_trunk' && lowerMeshName.includes('hood')) {
        if (part.mesh.parent) {
          part.mesh.parent.matrixWorld.decompose(tmpDoorPos, tmpDoorQuat, tmpDoorScale);
          part.explodeOffset.multiply(tmpDoorScale).applyQuaternion(tmpDoorQuat);
        }
        hoodPivot.attach(part.mesh);
        part.basePosition.copy(part.mesh.position);
        part.mesh.userData.panelToggle = 'hood';
      } else if (part.subsystem === 'hood_trunk' && lowerMeshName.includes('sk_trunk_101')) {
        if (part.mesh.parent) {
          part.mesh.parent.matrixWorld.decompose(tmpDoorPos, tmpDoorQuat, tmpDoorScale);
          part.explodeOffset.multiply(tmpDoorScale).applyQuaternion(tmpDoorQuat);
        }
        trunkPivot.attach(part.mesh);
        part.basePosition.copy(part.mesh.position);
        part.mesh.userData.panelToggle = 'trunk';
        if (lowerMeshName.includes('mi_exhaust_008') || lowerMeshName.includes('mi_light1')) {
          registerCarLightMat(part.mesh, 'plate_light');
        }
      } else if (lowerMeshName.includes('sm_light_f_101')) {
        if (lowerMeshName.includes('glass_l')) {
          registerCarLightMat(part.mesh, 'headlight_glass');
        } else if (lowerMeshName.includes('mi_light1') || lowerMeshName.includes('mi_light_003')) {
          registerCarLightMat(part.mesh, 'headlight_bulb');
        }
      } else if (
        lowerMeshName.includes('sm_light_b_101') ||
        lowerMeshName.includes('taillight')
      ) {
        if (lowerMeshName.includes('mi_light1') || lowerMeshName.includes('glass_l') || lowerMeshName.includes('taillight')) {
          registerCarLightMat(part.mesh, 'taillight');
        }
      }
      // Pre-initialize material userData so hover/selection/xray never lazy-clones during animation
      for (const mat of part.originalMaterials) {
        if (
          (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) &&
          mat.userData.origOpacity === undefined
        ) {
          mat.userData.origOpacity = mat.opacity;
          mat.userData.origTransparent = mat.transparent;
          mat.userData.origEmissive = mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000);
          mat.userData.origEmissiveIntensity = mat.emissiveIntensity ?? 1;
        }
      }
    }

    // Snap initial studio lighting & floor colors to active FilmLookMode before compiling/warming up
    const initLook = filmLookRef.current;
    const initTgt = lookTargets[initLook];
    renderer.toneMappingExposure = initTgt.exposure;
    keyLight.intensity = initTgt.keyInt;
    keyLight.color.copy(initTgt.keyCol);
    rimLight.intensity = initTgt.rimInt;
    rimLight.color.copy(initTgt.rimCol);
    goldGlamourLight.intensity = initTgt.goldInt;
    crimsonAccentLight.intensity = initTgt.crimsonInt;
    hemiLight.intensity = initTgt.hemiInt;
    (shadowPlane.material as THREE.ShadowMaterial).opacity = initTgt.shadowOp;
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(initTgt.bgCol);
    }
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(initTgt.bgCol);
    }
    studioFloorMat.uniforms.uPoolColor.value.copy(
      initLook === 'technicolor'
        ? floorPoolTech
        : initLook === 'subtle'
          ? floorPoolVintage
          : floorPoolNeutral
    );
    studioFloorMat.uniforms.uEdgeColor.value.copy(initTgt.bgCol);

    const applyInitialIntroCamera = () => {
      if (!introActiveRef.current) {
        camera.position.set(4.2, 2.0, 4.6);
        controls.target.set(0, 0.65, 0);
      } else if (introModeRef.current === 'explode') {
        camera.position.set(4.95, 0.76, 0);
        controls.target.set(0, 0.62, 0);
      } else if (introModeRef.current === 'hero') {
        camera.position.set(0, 0.62, 3.72);
        controls.target.set(0, 0.54, 0.65);
      } else if (introModeRef.current === 'xray') {
        camera.position.set(Math.sin(-2.35) * 5.25, 1.22, Math.cos(-2.35) * 5.25);
        controls.target.set(0, 0.65, 0);
      }
      controls.update();
    };

    partsRef.current = internalParts;
    pickableMeshesRef.current = trunkButtonHitTargetRef.current
      ? [...internalParts.map((p) => p.mesh), trunkButtonHitTargetRef.current]
      : internalParts.map((p) => p.mesh);

    if (onLoadProgressRef.current) {
      onLoadProgressRef.current(93);
    }
    await yieldFrame();
    if (disposed) return;

    // Stage 5A: Temporarily expose all initially-hidden & exploded-only meshes (gunCarriage, muzzleFlash, roof trim,
    // tyre slasher shafts, oil linkage arms, and interior reflection meshes) so renderer.compile + warmup frame 0
    // upload 100% of VBOs and shader programs before Intro A ever starts.
    const toggleHiddenMeshesForWarmup = (show: boolean) => {
      forceFullReflectionWarmup = show;
      for (const rig of gunRigsRef.current) {
        rig.gunCarriage.visible = show;
        rig.muzzleFlash.visible = show;
        rig.sparkPoints.visible = show;
        rig.smokePoints.visible = show;
      }
      gadgetsRig.outerBevelMesh.visible = show;
      gadgetsRig.innerFlangeMesh.visible = show;
      gadgetsRig.roofSealMesh.visible = show;
      gadgetsRig.panelSkirtMesh.visible = show;
      for (const unit of gadgetsRig.tyreSlasherUnits) {
        unit.stage1Sleeve.visible = show;
        unit.stage2Shaft.visible = show;
      }
      for (const arm of gadgetsRig.leftOilArms) {
        arm.visible = show;
      }
    };

    toggleHiddenMeshesForWarmup(true);
    camera.position.set(4.2, 2.0, 4.6);
    controls.target.set(0, 0.65, 0);
    controls.update();
    renderer.shadowMap.needsUpdate = true;
    renderer.compile(scene, camera);
    await yieldFrame();
    if (disposed) return;
    renderer.render(scene, camera);
    toggleHiddenMeshesForWarmup(false);

    // Pre-warm ghosted transparent shader state on exterior parts so Intro C (X-Ray) and Isolate Mode
    // never trigger a first-frame shader/pipeline stall.
    await yieldFrame();
    if (disposed) return;
    const isXrayExteriorShell = (part: (typeof internalParts)[number]) => {
      if (
        part.subsystem === 'powertrain' ||
        part.subsystem === 'cabin' ||
        part.subsystem === 'qbranch_weapons' ||
        part.subsystem === 'qbranch_cockpit'
      ) {
        return false;
      }
      if (part.subsystem === 'qbranch_gadgets') {
        const lower = `${part.label} ${part.meshName}`.toLowerCase();
        return (
          lower.includes('plate') ||
          lower.includes('overrider') ||
          lower.includes('roof') ||
          lower.includes('taillight') ||
          lower.includes('lamp') ||
          lower.includes('spinner')
        );
      }
      return true;
    };

    const warmedTransparentMats: THREE.Material[] = [];
    for (const part of internalParts) {
      if (!isXrayExteriorShell(part)) continue;
      for (const mat of part.originalMaterials) {
        if (
          (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) &&
          !mat.userData.origTransparent
        ) {
          mat.transparent = true;
          mat.opacity = 0.08;
          mat.depthWrite = false;
          warmedTransparentMats.push(mat);
        }
      }
    }
    if (warmedTransparentMats.length > 0) {
      renderer.render(scene, camera);
      for (const mat of warmedTransparentMats) {
        mat.transparent = mat.userData.origTransparent;
        mat.opacity = mat.userData.origOpacity;
        mat.depthWrite = !mat.userData.origTransparent;
      }
    }

    if (onLoadProgressRef.current) onLoadProgressRef.current(97);
    await yieldFrame();
    if (disposed) return;

    // Stage 5B: Render rear-3/4 and exact initial Intro pose with stowed visibility restored
    camera.position.set(-4.2, 1.8, -4.6);
    controls.target.set(0, 0.65, 0);
    controls.update();
    renderer.render(scene, camera);
    await yieldFrame();
    if (disposed) return;

    applyInitialIntroCamera();
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    if (onLoadProgressRef.current) onLoadProgressRef.current(100);
    await yieldFrame();
    if (disposed) return;

    onPartsLoaded(
      internalParts.map(({ mesh: _m, basePosition: _b, explodeOffset: _e, originalMaterials: _o, ...rest }) => rest)
    );
    // Start the live animation clock on the next frame AFTER React finishes committing onPartsLoaded
    requestAnimationFrame(() => {
      if (disposed) return;
      clock.start();
      introTimer = 0;
      introStartPerfMs = performance.now();
      prevIntroActive = introActiveRef.current;
      prevIntroNonce = introReplayNonceRef.current;
      animate();
    });
  },
    (xhr) => {
      if (disposed) return;
      if (xhr.total > 0 && onLoadProgressRef.current) {
        onLoadProgressRef.current(Math.min(68, Math.round((xhr.loaded / xhr.total) * 68)));
      }
    },
      (err) => {
        if (disposed) return;
        console.error('Failed to load DB5 GLB:', err);
        onPartsLoaded([], err instanceof Error ? err.message : 'Failed to load 3D model');
      }
      );
    }, 1850);

  // Raycasting for hover & click (throttled and skipped during intro/orbiting so 360k triangles aren't brute-forced every frame)
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };
  let isOrbitDragging = false;
  let hoverRafPending = false;
  let lastHoverRayTime = 0;
  let lastHoveredId: string | null = null;
  let latestHoverClientX = 0;
  let latestHoverClientY = 0;

  const getHit = (clientX: number, clientY: number): THREE.Intersection | null => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(pickableMeshesRef.current, false);
    return hits.length > 0 ? hits[0] : null;
  };

  const handlePointerDown = (e: PointerEvent) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
    isOrbitDragging = false;
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (introActiveRef.current) return;
    if (e.buttons !== 0) {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (Math.hypot(dx, dy) > 4) {
        isOrbitDragging = true;
        if (lastHoveredId !== null) {
          lastHoveredId = null;
          onHoverPart(null);
        }
        return;
      }
    }
    latestHoverClientX = e.clientX;
    latestHoverClientY = e.clientY;
    if (hoverRafPending) return;
    const now = performance.now();
    if (now - lastHoverRayTime < 48) return;
    hoverRafPending = true;
    requestAnimationFrame(() => {
      hoverRafPending = false;
      if (disposed || isOrbitDragging || introActiveRef.current) return;
      lastHoverRayTime = performance.now();
      const hitObj = getHit(latestHoverClientX, latestHoverClientY)?.object ?? null;
      const hitId = (hitObj?.userData.partId as string) || null;
      const hasInteractiveAction = Boolean(
        hitId || hitObj?.userData.panelToggle || hitObj?.userData.doorHandleSide
      );
      renderer.domElement.style.cursor = hasInteractiveAction ? 'pointer' : 'grab';
      if (hitId !== lastHoveredId || hitId !== null) {
        lastHoveredId = hitId;
        onHoverPart(hitId, hitId ? { x: latestHoverClientX, y: latestHoverClientY } : undefined);
      }
    });
  };

  const handlePointerUp = (e: PointerEvent) => {
    const wasDragging = isOrbitDragging;
    isOrbitDragging = false;
    const dx = e.clientX - pointerDownPos.x;
    const dy = e.clientY - pointerDownPos.y;
    if (wasDragging || Math.hypot(dx, dy) > 5) return; // Was an orbit drag, not a click

    const hit = getHit(e.clientX, e.clientY);
    const hitObj = hit?.object ?? null;
    const doorHandleSide = hitObj?.userData.doorHandleSide as 'left' | 'right' | undefined;
    if (doorHandleSide && hit) {
      if (doorHandleSide === 'left') {
        leftDoorOpenRef.current = !leftDoorOpenRef.current;
      } else {
        rightDoorOpenRef.current = !rightDoorOpenRef.current;
      }
      return;
    }
    const panelToggle = hitObj?.userData.panelToggle as 'hood' | 'trunk' | undefined;
    if (panelToggle === 'hood') {
      hoodOpenRef.current = !hoodOpenRef.current;
      return;
    }
    if (panelToggle === 'trunk') {
      trunkOpenRef.current = !trunkOpenRef.current;
      return;
    }
    if (
      hit &&
      hitObj &&
      trunkButtonLocalPosRef.current &&
      (hitObj.name.toLowerCase().includes('sm_roof_101') ||
        hitObj.name.toLowerCase().includes('sk_trunk_101')) &&
      !hitObj.name.toLowerCase().includes('mi_logo1') &&
      hit.point.distanceTo(trunkButtonLocalPosRef.current) < 0.06
    ) {
      trunkOpenRef.current = !trunkOpenRef.current;
      return;
    }
    const hitId = (hitObj?.userData.partId as string) || null;
    const cabinAction = hitObj?.userData.cabinAction as CabinSubPart['action'] | undefined;
    if (cabinAction) {
      onCabinActionRef.current(cabinAction);
    }
    onSelectPart(hitId);
  };

  renderer.domElement.addEventListener('pointerdown', handlePointerDown);
  renderer.domElement.addEventListener('pointermove', handlePointerMove);
  renderer.domElement.addEventListener('pointerup', handlePointerUp);

  // Resize handling
  const handleResize = () => {
    if (!container) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === 0 || h === 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    studioFloor
      .getRenderTarget()
      .setSize(
        Math.min(512, Math.max(256, Math.round(w * 0.45))),
        Math.min(512, Math.max(256, Math.round(h * 0.45)))
      );
  };

  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);

  // Animation loop
  let animId = 0;
  let frameCount = 0;
  let currentExplode = explodeRef.current;
  let prevExplodeWasZero = false;
  let currentGunDeploy = gunDeployRef.current;
  let currentLeftDoorOpen = 0;
  let currentRightDoorOpen = 0;
  let currentHoodOpen = 0;
  let currentTrunkOpen = 0;
  let currentLightsOn = 0;
  let prevIntroActive = false;
  let prevPreludeActive = preludeActiveRef.current;
  let preludeParkedFrameRendered = false;
  let prevIntroNonce = introReplayNonceRef.current;
  let introTimer = 0;
  let introStartPerfMs = performance.now();
  let xrayWasApplied = false;
  let currentXrayTime = -1.0;
  let lastAppliedXrayTime = -99.0;
  const xrayPartZNorm = new Map<string, number>();
  const xrayTmpBox = new THREE.Box3();
  const xrayTmpCenter = new THREE.Vector3();
  let prevGadgetMask = 0;
  let gadgetShadowHoldTimer = 0;
  const introCamPos = new THREE.Vector3();
  const introCamTarget = new THREE.Vector3();
  const floorPoolNeutral = new THREE.Color('#464644');
  const floorPoolVintage = new THREE.Color('#48433b');
  const floorPoolTech = new THREE.Color('#4b4134');
  const silhouetteDarkCol = new THREE.Color('#030304');
  const silhouetteFloorCol = new THREE.Color('#050506');
  const silhouetteRimCol = new THREE.Color('#f8fafc');
  const clock = new THREE.Clock();

  const animate = () => {
    animId = requestAnimationFrame(animate);
    frameCount += 1;

    // While the full-screen 1962 Dr. No optical-print prelude is active, park the DB5 cleanly at the exact
    // starting pose once and skip 3D rendering so 0% GPU/CPU is burned behind the opaque dot curtain.
    if (preludeActiveRef.current && partsRef.current.length > 0) {
      introTimer = 0;
      prevPreludeActive = true;
      if (!preludeParkedFrameRendered) {
        const mode = introModeRef.current;
        if (mode === 'explode') {
          camera.position.set(4.95, 0.76, 0);
          controls.target.set(0, 0.62, 0);
        } else if (mode === 'hero') {
          camera.position.set(0, 0.62, 3.72);
          controls.target.set(0, 0.54, 0.65);
        } else if (mode === 'xray') {
          camera.position.set(Math.sin(-2.35) * 5.25, 1.22, Math.cos(-2.35) * 5.25);
          controls.target.set(0, 0.65, 0);
        } else {
          camera.position.set(4.2, 2.0, 4.6);
          controls.target.set(0, 0.65, 0);
        }
        controls.update();
        currentExplode = 0;
        activeExplodeAmount = 0;
        prevExplodeWasZero = true;
        for (const part of partsRef.current) {
          if (
            part.subsystem !== 'qbranch_weapons' &&
            part.subsystem !== 'qbranch_cockpit' &&
            part.subsystem !== 'qbranch_gadgets'
          ) {
            part.mesh.position.copy(part.basePosition);
          }
        }
        for (const comp of companionPartsRef.current) {
          comp.mesh.position.copy(comp.basePosition);
        }
        for (const rig of gunRigsRef.current) {
          updateBrowningGunRig(rig, 0, false, 0, false);
        }
        renderer.shadowMap.needsUpdate = true;
        renderer.render(scene, camera);
        preludeParkedFrameRendered = true;
      }
      return;
    }

    if (prevPreludeActive && !preludeActiveRef.current) {
      prevPreludeActive = false;
      preludeParkedFrameRendered = false;
      clock.start();
      introTimer = 0;
      introStartPerfMs = performance.now();
      prevIntroActive = introActiveRef.current;
      prevIntroNonce = introReplayNonceRef.current;
    }

    const dt = clock.getDelta();
    const elapsed = clock.elapsedTime;

    // Smoothly transition 3D studio lighting across the 3 FilmLookMode presets ('original' | 'subtle' | 'technicolor')
    const activeLook = filmLookRef.current;
    const tgt = lookTargets[activeLook];
    const lerpAlpha = 0.08;
    renderer.toneMappingExposure = THREE.MathUtils.lerp(renderer.toneMappingExposure, tgt.exposure, lerpAlpha);
    keyLight.intensity = THREE.MathUtils.lerp(keyLight.intensity, tgt.keyInt, lerpAlpha);
    keyLight.color.lerp(tgt.keyCol, lerpAlpha);
    rimLight.intensity = THREE.MathUtils.lerp(rimLight.intensity, tgt.rimInt, lerpAlpha);
    rimLight.color.lerp(tgt.rimCol, lerpAlpha);
    goldGlamourLight.intensity = THREE.MathUtils.lerp(goldGlamourLight.intensity, tgt.goldInt, lerpAlpha);
    crimsonAccentLight.intensity = THREE.MathUtils.lerp(crimsonAccentLight.intensity, tgt.crimsonInt, lerpAlpha);
    hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, tgt.hemiInt, lerpAlpha);
    specularSweepLight.intensity = THREE.MathUtils.lerp(specularSweepLight.intensity, 0.0, lerpAlpha);
    // Smoothly return studio light positions to resting calibration when not in Hero intro sweep
    if (!introActiveRef.current || introModeRef.current !== 'hero') {
      if (Math.abs(keyLight.position.x - 5) > 0.02 || Math.abs(keyLight.position.y - 8) > 0.02 || Math.abs(keyLight.position.z - 6) > 0.02) {
        keyLight.position.set(
          THREE.MathUtils.lerp(keyLight.position.x, 5, 0.1),
          THREE.MathUtils.lerp(keyLight.position.y, 8, 0.1),
          THREE.MathUtils.lerp(keyLight.position.z, 6, 0.1)
        );
        shadowNeedsUpdateRef.current = true;
      } else {
        keyLight.position.set(5, 8, 6);
      }
      rimLight.position.set(
        THREE.MathUtils.lerp(rimLight.position.x, -6, 0.1),
        THREE.MathUtils.lerp(rimLight.position.y, 4, 0.1),
        THREE.MathUtils.lerp(rimLight.position.z, -5, 0.1)
      );
      goldGlamourLight.position.set(
        THREE.MathUtils.lerp(goldGlamourLight.position.x, -4.8, 0.1),
        THREE.MathUtils.lerp(goldGlamourLight.position.y, 2.4, 0.1),
        THREE.MathUtils.lerp(goldGlamourLight.position.z, 5.2, 0.1)
      );
    }
    const shMat = shadowPlane.material as THREE.ShadowMaterial;
    shMat.opacity = THREE.MathUtils.lerp(shMat.opacity, tgt.shadowOp, lerpAlpha);
    if (scene.background instanceof THREE.Color) {
      scene.background.lerp(tgt.bgCol, lerpAlpha);
    }
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.lerp(tgt.bgCol, lerpAlpha);
    }
    const targetPool =
      activeLook === 'technicolor'
        ? floorPoolTech
        : activeLook === 'subtle'
          ? floorPoolVintage
          : floorPoolNeutral;
    studioFloorMat.uniforms.uPoolColor.value.lerp(targetPool, lerpAlpha);
    studioFloorMat.uniforms.uEdgeColor.value.lerp(tgt.bgCol, lerpAlpha);

    // Live 3D Intro Choreography (Option A: 'explode', Option B: 'hero', Option C: 'xray')
    const isLive3DIntro =
      introActiveRef.current &&
      partsRef.current.length > 0;

    if (
      (introActiveRef.current && !prevIntroActive) ||
      introReplayNonceRef.current !== prevIntroNonce
    ) {
      introTimer = 0;
      introStartPerfMs = performance.now();
      lastAppliedXrayTime = -99.0;
    }
    prevIntroActive = introActiveRef.current;
    prevIntroNonce = introReplayNonceRef.current;

    let introExplodeOverride: number | null = null;
    let introXrayActiveTime: number | null = null;
    let introGunDeployOverride: number | null = null;
    let introIsFiringOverride: boolean | null = null;

    if (isLive3DIntro) {
      // Lock introTimer to wall-clock time so 3D choreography stays 100% synchronized with BondTitleSequence
      introTimer = Math.max(0, (performance.now() - introStartPerfMs) / 1000);
      const mode = introModeRef.current;
      const smootherstep = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

      if (mode === 'explode') {
        // Option A (5.4s): Continuous spherical orbit from Side Profile -> Front-3/4 Hero
        // with immediate initial camera glide and smooth Exploded View expansion, hold, and precision reassembly
        const rawT = THREE.MathUtils.clamp(introTimer / 5.4, 0, 1);
        const smoothCubic = rawT * rawT * (3 - 2 * rawT);
        const camP = THREE.MathUtils.lerp(smoothCubic, rawT, 0.24 * (1 - rawT));
        const azimuth = THREE.MathUtils.lerp(Math.PI / 2, 0.74, camP);
        // Subtle pull-back during peak explode so all separated assemblies stay comfortably framed
        const explodePullback = Math.sin(THREE.MathUtils.clamp((introTimer - 0.28) / 4.44, 0, 1) * Math.PI) * 0.55;
        const radius = THREE.MathUtils.lerp(4.95, 6.23, camP) + explodePullback;
        const camY = THREE.MathUtils.lerp(0.76, 2.0, camP);

        introCamPos.set(Math.sin(azimuth) * radius, camY, Math.cos(azimuth) * radius);
        introCamTarget.set(0, THREE.MathUtils.lerp(0.62, 0.65, camP), 0);

        if (introTimer < 0.28) {
          introExplodeOverride = 0;
        } else if (introTimer < 2.08) {
          introExplodeOverride = smootherstep((introTimer - 0.28) / 1.8) * 0.82;
        } else if (introTimer < 3.22) {
          introExplodeOverride = 0.82;
        } else if (introTimer < 4.72) {
          introExplodeOverride = (1.0 - smootherstep((introTimer - 3.22) / 1.5)) * 0.82;
        } else {
          introExplodeOverride = 0;
        }
      } else if (mode === 'hero') {
        // Option B (6.4s): Zoomed-out chiaroscuro silhouette -> Dramatic studio light swell -> Wing Guns Deploy & Fire -> Turntable
        if (introTimer < 2.2) {
          const p = smootherstep(THREE.MathUtils.clamp(introTimer / 2.2, 0, 1));
          const r = THREE.MathUtils.lerp(3.72, 3.92, p);
          introCamPos.set(0, THREE.MathUtils.lerp(0.62, 0.64, p), r);
          introCamTarget.set(0, 0.54, 0.65);
        } else {
          const p = smootherstep(THREE.MathUtils.clamp((introTimer - 2.2) / 3.0, 0, 1));
          const azimuth = THREE.MathUtils.lerp(0.0, 0.74, p);
          const radius = THREE.MathUtils.lerp(3.92, 6.23, p);
          introCamPos.set(
            Math.sin(azimuth) * radius,
            THREE.MathUtils.lerp(0.64, 2.0, p),
            Math.cos(azimuth) * radius
          );
          introCamTarget.set(
            0,
            THREE.MathUtils.lerp(0.54, 0.65, p),
            THREE.MathUtils.lerp(0.65, 0.0, p)
          );
        }

        // Chiaroscuro dark-to-current lighting reveal + dramatic moving specular sweep across Silver Birch metal:
        // 0.0s–0.85s: Pitch-black backdrop with sweeping rim & specular bar carving hood scoop, fenders, roof & mirrors
        // 0.85s–3.20s: Studio lights sweep across the bodywork and swell up smoothly to the active FilmLookMode
        const lightReveal = smootherstep(THREE.MathUtils.clamp((introTimer - 0.85) / 1.95, 0, 1));
        const sweepT = THREE.MathUtils.clamp(introTimer / 3.2, 0, 1);
        const sweepEase = smootherstep(sweepT);
        if (sweepT < 0.999) {
          // Primary high-contrast specular beam sweeping left-to-right across hood, fender crowns & chrome grille
          const sweepAngle = THREE.MathUtils.lerp(-Math.PI * 0.62, Math.PI * 0.42, sweepEase);
          specularSweepLight.position.set(
            Math.sin(sweepAngle) * 8.5,
            THREE.MathUtils.lerp(2.6, 6.2, Math.sin(sweepEase * Math.PI)),
            Math.cos(sweepAngle) * 6.5 - 1.0
          );
          const sweepEnv =
            smootherstep(THREE.MathUtils.clamp(introTimer / 0.35, 0, 1)) *
            (1.0 - smootherstep(THREE.MathUtils.clamp((introTimer - 2.15) / 1.05, 0, 1)));
          specularSweepLight.intensity = 3.8 * sweepEnv;

          // Counter-sweeping rim light gliding over the roof edge, A-pillars & mirrors
          const rimAngle = THREE.MathUtils.lerp(Math.PI * 0.72, -Math.PI * 0.25, sweepEase);
          rimLight.position.set(
            Math.sin(rimAngle) * 7.2,
            THREE.MathUtils.lerp(5.8, 3.6, sweepEase),
            Math.cos(rimAngle) * 5.8
          );

          // Key & glamour lights arc from grazing front-left into resting studio positions
          const keySweep = smootherstep(THREE.MathUtils.clamp((introTimer - 0.65) / 2.4, 0, 1));
          keyLight.position.set(
            THREE.MathUtils.lerp(-6.8, 5.0, keySweep),
            THREE.MathUtils.lerp(3.0, 8.0, keySweep),
            THREE.MathUtils.lerp(4.2, 6.0, keySweep)
          );
          goldGlamourLight.position.set(
            THREE.MathUtils.lerp(6.0, -4.8, keySweep),
            THREE.MathUtils.lerp(1.8, 2.4, keySweep),
            THREE.MathUtils.lerp(3.5, 5.2, keySweep)
          );
          shadowNeedsUpdateRef.current = true;
        } else {
          specularSweepLight.intensity = 0.0;
          keyLight.position.set(
            THREE.MathUtils.lerp(keyLight.position.x, 5, 0.12),
            THREE.MathUtils.lerp(keyLight.position.y, 8, 0.12),
            THREE.MathUtils.lerp(keyLight.position.z, 6, 0.12)
          );
          rimLight.position.set(
            THREE.MathUtils.lerp(rimLight.position.x, -6, 0.12),
            THREE.MathUtils.lerp(rimLight.position.y, 4, 0.12),
            THREE.MathUtils.lerp(rimLight.position.z, -5, 0.12)
          );
          goldGlamourLight.position.set(
            THREE.MathUtils.lerp(goldGlamourLight.position.x, -4.8, 0.12),
            THREE.MathUtils.lerp(goldGlamourLight.position.y, 2.4, 0.12),
            THREE.MathUtils.lerp(goldGlamourLight.position.z, 5.2, 0.12)
          );
        }

        if (lightReveal < 0.999) {
          scene.environmentIntensity = THREE.MathUtils.lerp(0.24, 1.0, lightReveal);
          renderer.toneMappingExposure = THREE.MathUtils.lerp(0.95, tgt.exposure, lightReveal);
          keyLight.intensity = THREE.MathUtils.lerp(0.05, tgt.keyInt, lightReveal);
          keyLight.color.copy(tgt.keyCol);
          rimLight.intensity = THREE.MathUtils.lerp(2.65, tgt.rimInt, lightReveal);
          rimLight.color.copy(silhouetteRimCol).lerp(tgt.rimCol, lightReveal);
          goldGlamourLight.intensity = THREE.MathUtils.lerp(0.0, tgt.goldInt, lightReveal);
          crimsonAccentLight.intensity = THREE.MathUtils.lerp(0.0, tgt.crimsonInt, lightReveal);
          hemiLight.intensity = THREE.MathUtils.lerp(0.03, tgt.hemiInt, lightReveal);
          shMat.opacity = THREE.MathUtils.lerp(0.15, tgt.shadowOp, lightReveal);
          if (scene.background instanceof THREE.Color) {
            scene.background.copy(silhouetteDarkCol).lerp(tgt.bgCol, lightReveal);
          }
          if (scene.fog instanceof THREE.FogExp2) {
            scene.fog.color.copy(silhouetteDarkCol).lerp(tgt.bgCol, lightReveal);
          }
          studioFloorMat.uniforms.uPoolColor.value.copy(silhouetteFloorCol).lerp(targetPool, lightReveal);
          studioFloorMat.uniforms.uEdgeColor.value.copy(silhouetteDarkCol).lerp(tgt.bgCol, lightReveal);
        } else {
          scene.environmentIntensity = 1.0;
        }

        // Guns deploy in front view (1.3s-2.2s), fire as camera rotation starts (2.2s-4.6s), and retract after rotation finishes (5.2s-6.1s)
        if (introTimer >= 1.3 && introTimer < 2.2) {
          introGunDeployOverride = smootherstep((introTimer - 1.3) / 0.9);
          introIsFiringOverride = false;
        } else if (introTimer >= 2.2 && introTimer < 4.6) {
          introGunDeployOverride = 1.0;
          introIsFiringOverride = true;
        } else if (introTimer >= 4.6 && introTimer < 5.2) {
          introGunDeployOverride = 1.0;
          introIsFiringOverride = false;
        } else if (introTimer >= 5.2 && introTimer < 6.1) {
          introGunDeployOverride = 1.0 - smootherstep((introTimer - 5.2) / 0.9);
          introIsFiringOverride = false;
        } else {
          introGunDeployOverride = 0.0;
          introIsFiringOverride = false;
        }
      } else if (mode === 'xray') {
        // Option C (5.4s): Real Isolate-Style Ghosted X-Ray -> Smooth Nose-to-Tail Wave Materialization (1.45s..4.55s) & 0.85s Hero Settle
        const camP = smootherstep(THREE.MathUtils.clamp(introTimer / 5.4, 0, 1));
        const azimuth = THREE.MathUtils.lerp(-2.35, 0.74, camP);
        const radius = THREE.MathUtils.lerp(5.15, 6.23, camP);
        introCamPos.set(
          Math.sin(azimuth) * radius,
          THREE.MathUtils.lerp(1.24, 2.0, camP),
          Math.cos(azimuth) * radius
        );
        introCamTarget.set(0, 0.65, 0);

        introXrayActiveTime = introTimer;
      }

      camera.position.copy(introCamPos);
      controls.target.copy(introCamTarget);
    } else if (scene.environmentIntensity !== 1.0) {
      scene.environmentIntensity = 1.0;
    }

    // Apply or restore Isolate-style Ghosted X-Ray with zero-pop depth lock & nose-to-tail spatial sweep
    const applyXrayMat = (mat: THREE.Material, p: number) => {
      if (!(mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial)) return;
      if (mat.userData.origOpacity === undefined) {
        mat.userData.origOpacity = mat.opacity;
        mat.userData.origTransparent = mat.transparent;
        mat.userData.origEmissive = mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000);
        mat.userData.origEmissiveIntensity = mat.emissiveIntensity ?? 1;
      }
      if (p >= 0.999) {
        mat.transparent = mat.userData.origTransparent;
        mat.opacity = mat.userData.origOpacity;
        mat.depthWrite = !mat.userData.origTransparent;
      } else {
        const easedAlpha = p * p * (3 - 2 * p);
        const targetAlpha = THREE.MathUtils.lerp(0.08, mat.userData.origOpacity, easedAlpha);
        mat.transparent = true;
        mat.opacity = targetAlpha;
        // Lock depthWrite at 0.90 so overlapping panels settle depth cleanly before transparent turns off at 0.999
        mat.depthWrite = p >= 0.90 && !mat.userData.origTransparent;
      }
      if (!mat.userData.carLightActive) {
        mat.emissive.copy(mat.userData.origEmissive);
        mat.emissiveIntensity = mat.userData.origEmissiveIntensity;
      }
    };

    const restoreXrayMat = (mat: THREE.Material) => {
      if (!(mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial)) return;
      if (mat.userData.origOpacity !== undefined) {
        mat.transparent = mat.userData.origTransparent;
        mat.opacity = mat.userData.origOpacity;
        mat.depthWrite = !mat.userData.origTransparent;
        if (!mat.userData.carLightActive) {
          mat.emissive.copy(mat.userData.origEmissive);
          mat.emissiveIntensity = mat.userData.origEmissiveIntensity;
        }
      }
    };

    const isExteriorShellForXray = (part: (typeof partsRef.current)[number]) => {
      if (
        part.subsystem === 'powertrain' ||
        part.subsystem === 'cabin' ||
        part.subsystem === 'qbranch_weapons' ||
        part.subsystem === 'qbranch_cockpit'
      ) {
        return false;
      }
      if (part.subsystem === 'qbranch_gadgets') {
        const lower = `${part.label} ${part.meshName}`.toLowerCase();
        return (
          lower.includes('plate') ||
          lower.includes('overrider') ||
          lower.includes('roof') ||
          lower.includes('taillight') ||
          lower.includes('lamp') ||
          lower.includes('spinner')
        );
      }
      return true;
    };

    if (introXrayActiveTime !== null) {
      currentXrayTime = introXrayActiveTime;
    } else if (xrayWasApplied && currentXrayTime < 4.6) {
      // Smoothly finish the wave if user skips or switches mode mid-X-Ray
      currentXrayTime = Math.min(4.6, Math.max(currentXrayTime, 1.45) + Math.max(dt, 0.016) * 6.5);
    }

    if (currentXrayTime >= 0 && currentXrayTime < 4.6) {
      xrayWasApplied = true;
      const shouldUpdate =
        lastAppliedXrayTime < 0 ||
        currentXrayTime >= 1.45 ||
        Math.abs(currentXrayTime - lastAppliedXrayTime) > 0.01;
      if (shouldUpdate) {
        lastAppliedXrayTime = currentXrayTime;
        const smootherstep = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
        for (const part of partsRef.current) {
          if (!isExteriorShellForXray(part)) continue;
          let zNorm = xrayPartZNorm.get(part.id);
          if (zNorm === undefined) {
            xrayTmpBox.setFromObject(part.mesh);
            if (!xrayTmpBox.isEmpty()) {
              xrayTmpBox.getCenter(xrayTmpCenter);
              zNorm = THREE.MathUtils.clamp((2.35 - xrayTmpCenter.z) / 4.7, 0, 1);
            } else {
              zNorm = 0.5;
            }
            xrayPartZNorm.set(part.id, zNorm);
          }
          // Front-to-rear spatial wave: nose starts at 1.45s, tail starts at 3.10s, each part fades over 1.45s
          const partStart = 1.45 + zNorm * 1.65;
          const localP = smootherstep(THREE.MathUtils.clamp((currentXrayTime - partStart) / 1.45, 0, 1));
          part.originalMaterials.forEach((mat) => applyXrayMat(mat, localP));
        }
      }
    } else if (xrayWasApplied) {
      xrayWasApplied = false;
      lastAppliedXrayTime = -99.0;
      for (const part of partsRef.current) {
        part.originalMaterials.forEach(restoreXrayMat);
      }
    }

    // Smoothly swing left & right doors, forward-hinged hood, and rear trunk open/closed around their hinges
    const targetLeftDoor = leftDoorOpenRef.current ? 1 : 0;
    const targetRightDoor = rightDoorOpenRef.current ? 1 : 0;
    const targetHood = hoodOpenRef.current ? 1 : 0;
    const targetTrunk = trunkOpenRef.current ? 1 : 0;
    const panelsMoving =
      Math.abs(targetLeftDoor - currentLeftDoorOpen) > 0.0001 ||
      Math.abs(targetRightDoor - currentRightDoorOpen) > 0.0001 ||
      Math.abs(targetHood - currentHoodOpen) > 0.0001 ||
      Math.abs(targetTrunk - currentTrunkOpen) > 0.0001;
    currentLeftDoorOpen += (targetLeftDoor - currentLeftDoorOpen) * 0.1;
    currentRightDoorOpen += (targetRightDoor - currentRightDoorOpen) * 0.1;
    currentHoodOpen += (targetHood - currentHoodOpen) * 0.1;
    currentTrunkOpen += (targetTrunk - currentTrunkOpen) * 0.1;
    if (Math.abs(targetLeftDoor - currentLeftDoorOpen) < 0.0005) {
      currentLeftDoorOpen = targetLeftDoor;
    }
    if (Math.abs(targetRightDoor - currentRightDoorOpen) < 0.0005) {
      currentRightDoorOpen = targetRightDoor;
    }
    if (Math.abs(targetHood - currentHoodOpen) < 0.0005) {
      currentHoodOpen = targetHood;
    }
    if (Math.abs(targetTrunk - currentTrunkOpen) < 0.0005) {
      currentTrunkOpen = targetTrunk;
    }
    if (leftDoorPivotRef.current) {
      leftDoorPivotRef.current.rotation.y = -currentLeftDoorOpen * (Math.PI * 0.36);
    }
    if (rightDoorPivotRef.current) {
      rightDoorPivotRef.current.rotation.y = currentRightDoorOpen * (Math.PI * 0.36);
    }
    if (hoodPivotRef.current) {
      hoodPivotRef.current.rotation.x = currentHoodOpen * (Math.PI * 0.25);
    }
    if (trunkPivotRef.current) {
      trunkPivotRef.current.rotation.x = currentTrunkOpen * (Math.PI * 0.28);
    }

    // Smoothly toggle DB5 headlights, taillights & plate lamp
    const targetLights = lightsOnRef.current ? 1 : 0;
    if (Math.abs(targetLights - currentLightsOn) > 0.0001) {
      currentLightsOn += (targetLights - currentLightsOn) * 0.16;
      if (Math.abs(targetLights - currentLightsOn) < 0.001) {
        currentLightsOn = targetLights;
      }
      for (const spot of carHeadlights) {
        spot.intensity = currentLightsOn * 14.0;
      }
      for (const pt of carTaillights) {
        pt.intensity = currentLightsOn * 2.8;
      }
      const lightsActive = currentLightsOn > 0.01;
      for (const item of carLightMaterials) {
        item.mat.userData.carLightActive = lightsActive;
        if (lightsActive) {
          if (item.kind === 'headlight_bulb') {
            item.mat.emissive.setHex(0xfff1d0);
            item.mat.emissiveIntensity = currentLightsOn * 2.4;
          } else if (item.kind === 'headlight_glass') {
            item.mat.emissive.setHex(0xffe8b8);
            item.mat.emissiveIntensity = currentLightsOn * 0.65;
          } else if (item.kind === 'taillight') {
            item.mat.emissive.setHex(0xef4444);
            item.mat.emissiveIntensity = currentLightsOn * 1.8;
          } else {
            item.mat.emissive.setHex(0xfde68a);
            item.mat.emissiveIntensity = currentLightsOn * 1.4;
          }
        } else if (item.mat.userData.origEmissive) {
          item.mat.emissive.copy(item.mat.userData.origEmissive);
          item.mat.emissiveIntensity = item.mat.userData.origEmissiveIntensity ?? 1;
        }
      }
    }

    // Smoothly lerp explode factor first so gunRigs and floor reflection culling see the exact same frame state
    const targetExplode = introExplodeOverride !== null ? introExplodeOverride : explodeRef.current;
    const explodeChanging = Math.abs(targetExplode - currentExplode) > 0.0001;
    currentExplode += (targetExplode - currentExplode) * (introExplodeOverride !== null ? 0.35 : 0.12);
    if (Math.abs(targetExplode - currentExplode) < 0.0005) {
      currentExplode = targetExplode;
    }
    activeExplodeAmount = currentExplode;

    // Smoothly lerp gun deployment & firing recoil (with optional Intro B gun reveal override)
    const targetGunDeploy = introGunDeployOverride !== null ? introGunDeployOverride : gunDeployRef.current;
    const effectiveFiring = introIsFiringOverride !== null ? introIsFiringOverride : isFiringGunsRef.current;
    const gunsMoving = Math.abs(targetGunDeploy - currentGunDeploy) > 0.0005 || effectiveFiring;
    currentGunDeploy += (targetGunDeploy - currentGunDeploy) * (introGunDeployOverride !== null ? 0.28 : 0.14);
    for (const rig of gunRigsRef.current) {
      updateBrowningGunRig(
        rig,
        currentGunDeploy,
        effectiveFiring,
        elapsed,
        currentExplode > 0.01,
        dt
      );
    }

    if (cabinRigRef.current) {
      updateQBranchCabinRig(cabinRigRef.current, qBranchStateRef.current);
    }

    const qs = qBranchStateRef.current;
    const gadgetMask =
      (qs.oilSlick ? 1 : 0) |
      (qs.caltrops ? 2 : 0) |
      (qs.smokeScreen ? 4 : 0) |
      (qs.frontRam ? 8 : 0) |
      (qs.rearRam ? 16 : 0) |
      (qs.tyreSlashers ? 32 : 0) |
      (qs.roofHatch ? 64 : 0) |
      (qs.seatEjected ? 128 : 0) |
      (qs.bulletShield ? 256 : 0);
    if (gadgetMask !== prevGadgetMask) {
      prevGadgetMask = gadgetMask;
      gadgetShadowHoldTimer = 1.8;
    }
    if (gadgetShadowHoldTimer > 0) {
      gadgetShadowHoldTimer = Math.max(0, gadgetShadowHoldTimer - dt);
    }

    if (gadgetsRigRef.current) {
      updateQBranchGadgetsRig(gadgetsRigRef.current, qs, dt);
    }

    if (currentExplode !== 0 || !prevExplodeWasZero) {
      for (const part of partsRef.current) {
        if (currentExplode === 0) {
          // Ensure non-animated GLB and procedural sub-parts snap back to their exact 0.0000mm basePosition
          // while letting animated Q-Branch rigs (guns, cabin switches, gadgets) own their dynamic transforms
          if (
            part.subsystem !== 'qbranch_weapons' &&
            part.subsystem !== 'qbranch_cockpit' &&
            part.subsystem !== 'qbranch_gadgets'
          ) {
            part.mesh.position.copy(part.basePosition);
          } else if (
            !part.mesh.parent ||
            part.mesh.parent.type === 'Group'
          ) {
            // Animated groups (roofHatchGroup, passengerSeatGroup, leftOilLampPivot) move the parent Group,
            // while their child meshes sit at basePosition (0,0,0) when currentExplode === 0
            if (
              part.mesh.name !== 'Left Taillight Oil Slick Nozzle' &&
              !part.label.includes('Oil Slick Nozzle')
            ) {
              part.mesh.position.copy(part.basePosition);
            }
          }
          continue;
        }
        part.mesh.position
          .copy(part.basePosition)
          .addScaledVector(part.explodeOffset, currentExplode);
      }

      for (const comp of companionPartsRef.current) {
        if (currentExplode === 0) {
          comp.mesh.position.copy(comp.basePosition);
        } else {
          comp.mesh.position
            .copy(comp.basePosition)
            .addScaledVector(comp.explodeOffset, currentExplode);
        }
      }
      prevExplodeWasZero = currentExplode === 0;
    }

    // Only update the directional shadow map when geometry actually moves (never during pure camera orbiting)
    if (
      shadowNeedsUpdateRef.current ||
      panelsMoving ||
      gunsMoving ||
      (explodeChanging && frameCount % 2 === 0) ||
      (gadgetMask !== 0 && frameCount % 2 === 0) ||
      gadgetShadowHoldTimer > 0
    ) {
      renderer.shadowMap.needsUpdate = true;
      shadowNeedsUpdateRef.current = false;
    }

    // Smoothly lerp camera if a preset/focus goal is active
    if (cameraGoalRef.current) {
      camera.position.lerp(cameraGoalRef.current.pos, 0.08);
      controls.target.lerp(cameraGoalRef.current.target, 0.08);
      if (
        camera.position.distanceTo(cameraGoalRef.current.pos) < 0.02 &&
        controls.target.distanceTo(cameraGoalRef.current.target) < 0.02
      ) {
        cameraGoalRef.current = null;
      }
    }

    controls.update();
    renderer.render(scene, camera);
  };

  return () => {
    disposed = true;
    window.clearTimeout(loadStartTimer);
    cancelAnimationFrame(animId);
    resizeObserver.disconnect();
    renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
    renderer.domElement.removeEventListener('pointermove', handlePointerMove);
    renderer.domElement.removeEventListener('pointerup', handlePointerUp);
    controls.dispose();
    studioFloor.dispose();
    pmremGenerator.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };
}, []);

return (
  <div
    ref={containerRef}
    className="w-full h-full relative select-none transition-[filter] duration-500"
    style={{
      filter:
        filmLook === 'technicolor'
          ? 'contrast(1.16) saturate(1.46) sepia(0.14) hue-rotate(-3deg) brightness(1.03)'
          : filmLook === 'subtle'
            ? 'contrast(1.08) saturate(1.22) sepia(0.06)'
            : 'none',
    }}
  />
);
};

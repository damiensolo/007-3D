import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { ConvertedReferenceScene } from '../utils/referenceToLineArt';

interface WebGLReferenceStageProps {
  reference: ConvertedReferenceScene;
  projection: 'isometric' | 'positioned-3d';
  motion: 'auto' | 'loop' | 'pipeline' | 'draw-in' | 'sweep';
  strokeWidth: number;
  showGrid: boolean;
  hoverParallax: boolean;
  autoRotate: boolean;
  darkMode: boolean;
  accentColor: string;
  accentMode: string;
  cameraRef: React.MutableRefObject<{
    yawOffset: number;
    pitchOffset: number;
    zoom: number;
    dragging: boolean;
    lastX: number;
    lastY: number;
  }>;
  onAdjustZoom: (delta: number) => void;
  className?: string;
}

export const WebGLReferenceStage: React.FC<WebGLReferenceStageProps> = ({
  reference,
  projection,
  motion,
  strokeWidth,
  showGrid,
  hoverParallax,
  autoRotate,
  darkMode,
  accentColor,
  accentMode,
  cameraRef,
  onAdjustZoom,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ nx: 0, ny: 0 });

  const propsRef = useRef({
    projection,
    motion,
    strokeWidth,
    showGrid,
    hoverParallax,
    autoRotate,
    darkMode,
    accentColor,
    accentMode,
  });
  propsRef.current = {
    projection,
    motion,
    strokeWidth,
    showGrid,
    hoverParallax,
    autoRotate,
    darkMode,
    accentColor,
    accentMode,
  };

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

    const scene = new THREE.Scene();

    const perspCam = new THREE.PerspectiveCamera(36, 1, 1, 4000);
    const orthoCam = new THREE.OrthographicCamera(-180, 180, 180, -180, -2000, 4000);

    // Califa 3-tone directional facet shader
    const facetMat = new THREE.ShaderMaterial({
      uniforms: {
        uWhite: { value: new THREE.Color('#FFFFFF') },
        uSoft: { value: new THREE.Color('#F4F4F5') },
        uShaded: { value: new THREE.Color('#E4E4E7') },
      },
      vertexShader: `
        varying vec3 vNormalW;
        void main() {
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uWhite;
        uniform vec3 uSoft;
        uniform vec3 uShaded;
        varying vec3 vNormalW;
        void main() {
          vec3 n = normalize(vNormalW);
          float ndl = dot(n, normalize(vec3(0.45, 0.82, 0.55)));
          vec3 col = ndl > 0.35 ? uWhite : (ndl > -0.1 ? uSoft : uShaded);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      polygonOffset: true,
      polygonOffsetFactor: 1.5,
      polygonOffsetUnits: 1.5,
      side: THREE.DoubleSide,
    });

    // Crisp pixel-width LineMaterial for EdgesGeometry
    const lineMat = new LineMaterial({
      color: 0x27272a,
      linewidth: propsRef.current.strokeWidth,
      resolution: new THREE.Vector2(800, 600),
      dashed: false,
    });

    // Subtle BackSide silhouette hull so smooth curves never lose outer contour
    const hullMat = new THREE.ShaderMaterial({
      uniforms: {
        uInk: { value: new THREE.Color('#27272A') },
        uOffset: { value: 0.75 },
      },
      vertexShader: `
        uniform float uOffset;
        void main() {
          vec3 displaced = position + normalize(normal) * uOffset;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uInk;
        void main() {
          gl_FragColor = vec4(uInk, 1.0);
        }
      `,
      side: THREE.BackSide,
    });

    // Build stylized group from reference
    const modelRoot = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];

    reference.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        const geom = obj.geometry;

        // 1. Shaded Califa faces
        const faceMesh = new THREE.Mesh(geom, facetMat);
        modelRoot.add(faceMesh);

        // 2. Silhouette hull
        const hullMesh = new THREE.Mesh(geom, hullMat);
        modelRoot.add(hullMesh);

        // 3. Continuous crease lines (EdgesGeometry -> LineSegments2)
        const edgesGeom = new THREE.EdgesGeometry(geom, 14);
        const ePos = edgesGeom.getAttribute('position');
        if (ePos && ePos.count > 0) {
          const lsGeom = new LineSegmentsGeometry();
          lsGeom.setPositions(ePos.array as Float32Array);
          const ls = new LineSegments2(lsGeom, lineMat);
          modelRoot.add(ls);
          disposables.push(lsGeom);
        }
        edgesGeom.dispose();
      }
    });

    scene.add(modelRoot);

    // Faint architectural floor grid
    const gridHelper = new THREE.GridHelper(360, 10, 0x000000, 0x000000);
    gridHelper.position.y = -96;
    const gridMats = Array.isArray(gridHelper.material)
      ? gridHelper.material
      : [gridHelper.material];
    for (const m of gridMats) {
      m.transparent = true;
      m.opacity = 0.07;
    }
    scene.add(gridHelper);

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(300, rect.width);
      const h = Math.max(260, rect.height);
      renderer.setSize(w, h, false);
      lineMat.resolution.set(w, h);

      perspCam.aspect = w / h;
      perspCam.updateProjectionMatrix();

      const aspect = w / h;
      const halfH = 145;
      orthoCam.left = -halfH * aspect;
      orthoCam.right = halfH * aspect;
      orthoCam.top = halfH;
      orthoCam.bottom = -halfH;
      orthoCam.updateProjectionMatrix();
    };
    syncSize();
    window.addEventListener('resize', syncSize);

    let rafId = 0;
    const start = performance.now();

    const animate = (now: number) => {
      const p = propsRef.current;
      const camState = cameraRef.current;
      const t = (now - start) / 1000;

      // Sync theme & stroke uniforms
      const inkHex = p.darkMode ? '#E4E4E7' : '#27272A';
      const activeInk =
        p.accentMode !== 'monochrome' ? p.accentColor : inkHex;

      facetMat.uniforms.uWhite.value.set(p.darkMode ? '#18181B' : '#FFFFFF');
      facetMat.uniforms.uSoft.value.set(p.darkMode ? '#222226' : '#F4F4F5');
      facetMat.uniforms.uShaded.value.set(p.darkMode ? '#2C2C32' : '#E4E4E7');

      lineMat.color.set(inkHex);
      lineMat.linewidth = p.strokeWidth;
      hullMat.uniforms.uInk.value.set(
        p.accentMode !== 'monochrome' ? activeInk : inkHex
      );
      hullMat.uniforms.uOffset.value = Math.max(0.35, p.strokeWidth * 0.48) / camState.zoom;

      gridHelper.visible = p.showGrid;
      for (const m of gridMats) {
        (m as THREE.LineBasicMaterial).color.set(p.darkMode ? 0xffffff : 0x000000);
      }

      // Model rotation & hover bob
      const rotY = !p.autoRotate
        ? 0
        : p.motion === 'sweep'
        ? Math.sin(t * 1.1) * 0.65
        : t * 0.45;
      modelRoot.rotation.y = rotY;
      modelRoot.position.y = p.autoRotate ? Math.sin(t * 1.5) * 5 : 0;

      // Camera orbit + zoom
      const tiltX = p.hoverParallax ? pointerRef.current.nx : 0;
      const tiltY = p.hoverParallax ? pointerRef.current.ny : 0;

      const baseYaw =
        p.projection === 'isometric'
          ? Math.PI / 4 + tiltX * 0.14
          : Math.PI / 5 + tiltX * 0.22;
      const basePitch =
        p.projection === 'isometric'
          ? 0.6154797 + tiltY * 0.12
          : 0.46 + tiltY * 0.18;

      const yaw = baseYaw + camState.yawOffset;
      const pitch = Math.max(-1.35, Math.min(1.35, basePitch + camState.pitchOffset));

      const dist = 520 / camState.zoom;
      const cx = dist * Math.cos(pitch) * Math.sin(yaw);
      const cy = dist * Math.sin(pitch);
      const cz = dist * Math.cos(pitch) * Math.cos(yaw);

      if (p.projection === 'isometric') {
        orthoCam.position.set(cx, cy, cz);
        orthoCam.zoom = camState.zoom;
        orthoCam.lookAt(0, 0, 0);
        orthoCam.updateProjectionMatrix();
        renderer.render(scene, orthoCam);
      } else {
        perspCam.position.set(cx, cy, cz);
        perspCam.lookAt(0, 0, 0);
        renderer.render(scene, perspCam);
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncSize);
      for (const d of disposables) d.dispose();
      facetMat.dispose();
      lineMat.dispose();
      hullMat.dispose();
      for (const m of gridMats) m.dispose();
      gridHelper.geometry.dispose();
      renderer.dispose();
    };
  }, [reference, cameraRef]);

  return (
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

        if (cameraRef.current.dragging) {
          const dx = e.clientX - cameraRef.current.lastX;
          const dy = e.clientY - cameraRef.current.lastY;
          cameraRef.current.lastX = e.clientX;
          cameraRef.current.lastY = e.clientY;
          cameraRef.current.yawOffset -= dx * 0.008;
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
        pointerRef.current = { nx: 0, ny: 0 };
      }}
      onWheel={(e) => {
        e.preventDefault();
        onAdjustZoom(e.deltaY > 0 ? -0.1 : 0.1);
      }}
      className={className}
    />
  );
};

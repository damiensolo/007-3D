import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface ConvertedReferenceScene {
  name: string;
  kind: 'svg' | 'glb';
  /** Normalized & centered Three.js Group (max dimension ~185 units) */
  group: THREE.Group;
  faceCount: number;
  edgeCount: number;
}

function normalizeAndCount(
  root: THREE.Object3D,
  name: string,
  kind: 'svg' | 'glb'
): ConvertedReferenceScene {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const targetScale = 185 / maxDim;

  const normalizedGroup = new THREE.Group();
  let faceCount = 0;
  let edgeCount = 0;

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry) {
      const geom = obj.geometry.clone() as THREE.BufferGeometry;
      geom.applyMatrix4(obj.matrixWorld);
      geom.translate(-center.x, -center.y, -center.z);
      geom.scale(targetScale, targetScale, targetScale);
      geom.computeVertexNormals();

      const pos = geom.getAttribute('position');
      if (pos) {
        const tris = Math.floor(
          geom.index ? geom.index.count / 3 : pos.count / 3
        );
        faceCount += tris;
      }

      const edges = new THREE.EdgesGeometry(geom, 14);
      const ePos = edges.getAttribute('position');
      if (ePos) {
        edgeCount += Math.floor(ePos.count / 2);
      }
      edges.dispose();

      const cloneMesh = new THREE.Mesh(geom);
      normalizedGroup.add(cloneMesh);
    }
  });

  return { name, kind, group: normalizedGroup, faceCount, edgeCount };
}

export function parseSvgReferenceToLineArt(
  svgMarkup: string,
  name = 'reference.svg'
): ConvertedReferenceScene {
  const loader = new SVGLoader();
  const parsed = loader.parse(svgMarkup);
  const group = new THREE.Group();

  const dummyMat = new THREE.MeshBasicMaterial();
  for (const path of parsed.paths) {
    const shapes = SVGLoader.createShapes(path);
    for (const shape of shapes) {
      const geom = new THREE.ExtrudeGeometry(shape, {
        depth: 18,
        bevelEnabled: false,
        curveSegments: 16,
      });
      const mesh = new THREE.Mesh(geom, dummyMat);
      group.add(mesh);
    }
  }
  group.scale.set(1, -1, 1);

  const result = normalizeAndCount(group, name, 'svg');

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.geometry.dispose();
  });
  dummyMat.dispose();

  return result;
}

export async function parseGlbReferenceToLineArt(
  buffer: ArrayBuffer,
  name = 'reference.glb'
): Promise<ConvertedReferenceScene> {
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(buffer, '', resolve, reject);
  });

  const result = normalizeAndCount(gltf.scene, name, 'glb');

  gltf.scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry?.dispose();
    }
  });

  return result;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Face3D {
  indices: number[];
  tint?: 'white' | 'soft' | 'shaded' | 'accent';
  dashed?: boolean;
  wireOnly?: boolean;
}

export interface Mesh3D {
  vertices: Vec3[];
  faces: Face3D[];
}

export interface Polyline3D {
  points: Vec3[];
  closed?: boolean;
  dashed?: boolean;
  accent?: boolean;
  fill?: 'white' | 'soft' | 'shaded' | 'accent';
}

export type PrimitiveShape =
  | 'cube'
  | 'diamond'
  | 'sphere'
  | 'cylinder'
  | 'disc'
  | 'cone'
  | 'pyramid'
  | 'card'
  | 'ring'
  | 'gate'
  | 'rocket'
  | 'cloud'
  | 'whale'
  | 'bicycle'
  | 'topography'
  | 'wave';

export type SpatialRelation =
  | 'orbit'
  | 'nested'
  | 'pipeline'
  | 'stack'
  | 'launch'
  | 'network'
  | 'sweep'
  | 'float';

export interface ParsedEntity {
  shape: PrimitiveShape;
  count: number;
  wireOnly: boolean;
  dashed: boolean;
  accent: boolean;
  scale: number;
}

export interface CompiledScene {
  entities: ParsedEntity[];
  relation: SpatialRelation;
  hasBeam: boolean;
  hasSpeedLines: boolean;
  hasAxis: boolean;
  summary: string;
}

const SHAPE_KEYWORDS: Array<{ words: string[]; shape: PrimitiveShape }> = [
  { words: ['whale', 'orca', 'dolphin', 'shark', 'fish'], shape: 'whale' },
  { words: ['bicycle', 'bike', 'cycle', 'bicycles'], shape: 'bicycle' },
  {
    words: [
      'topography',
      'topographic',
      'terrain',
      'contour',
      'contours',
      'map',
      'island',
      'elevation',
      'landscape',
    ],
    shape: 'topography',
  },
  { words: ['wave', 'waves', 'ocean', 'ripple', 'ripples', 'spline'], shape: 'wave' },
  { words: ['rocket', 'ship', 'shuttle', 'missile'], shape: 'rocket' },
  { words: ['cloud', 'clouds', 'puff', 'mist'], shape: 'cloud' },
  { words: ['diamond', 'octahedron', 'gem', 'crystal', 'prism'], shape: 'diamond' },
  { words: ['sphere', 'globe', 'orb', 'ball', 'icosahedron', 'planet'], shape: 'sphere' },
  { words: ['gate', 'portal', 'frame', 'arch', 'window', 'door'], shape: 'gate' },
  { words: ['ring', 'torus', 'halo', 'loop', 'circle'], shape: 'ring' },
  { words: ['card', 'page', 'sheet', 'panel', 'screen', 'monitor', 'plane', 'tile'], shape: 'card' },
  { words: ['disc', 'disk', 'coin', 'plate', 'pad', 'step', 'stepping'], shape: 'disc' },
  { words: ['cylinder', 'tower', 'pillar', 'lighthouse', 'column', 'beacon', 'can'], shape: 'cylinder' },
  { words: ['cone', 'funnel', 'spotlight'], shape: 'cone' },
  { words: ['pyramid', 'tetrahedron', 'tent', 'peak', 'mountain'], shape: 'pyramid' },
  { words: ['cube', 'box', 'block', 'brick', 'crate', 'node', 'module'], shape: 'cube' },
];

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  a: 1,
  an: 1,
  two: 2,
  twin: 2,
  pair: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  several: 4,
  multiple: 4,
  many: 5,
  cluster: 5,
};

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Parses any natural-language prompt into a live 3D architectural scene spec.
 */
export function compilePromptToScene(prompt: string): CompiledScene {
  const clean = prompt.toLowerCase().trim();
  const tokens = clean.split(/[^a-z0-9]+/).filter(Boolean);

  let relation: SpatialRelation = 'float';
  if (/(orbit|circl|revolv|around|satellite)/.test(clean)) relation = 'orbit';
  else if (/(inside|within|nested|enclos|cage|encapsul)/.test(clean)) relation = 'nested';
  else if (/(pass|through|pipeline|conveyor|flow|stream|transform)/.test(clean))
    relation = 'pipeline';
  else if (/(stack|layer|pile|peel|stair|ascend|step)/.test(clean)) relation = 'stack';
  else if (/(fly|launch|rocket|rise|rising|soar|speed)/.test(clean)) relation = 'launch';
  else if (/(connect|network|link|graph|between|mesh|constellation)/.test(clean))
    relation = 'network';
  else if (/(sweep|beam|lighthouse|compass|needle|dial|scan|radar)/.test(clean))
    relation = 'sweep';

  const hasBeam = /(beam|lighthouse|spotlight|cone|scan|radar)/.test(clean);
  const hasSpeedLines = /(fly|launch|rocket|speed|fast|zoom|streak)/.test(clean);
  const hasAxis = /(axis|pipeline|conveyor|flow|line|path|connect|network)/.test(clean);

  const entities: ParsedEntity[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const matched = SHAPE_KEYWORDS.find((entry) => entry.words.includes(tok));
    if (!matched) continue;

    const windowTokens = tokens.slice(Math.max(0, i - 3), i);
    const nextTokens = tokens.slice(i + 1, i + 3);
    const context = [...windowTokens, ...nextTokens];

    let count = 1;
    for (const w of windowTokens) {
      if (/^\d+$/.test(w)) {
        count = Math.min(6, Math.max(1, parseInt(w, 10)));
      } else if (NUMBER_WORDS[w]) {
        count = NUMBER_WORDS[w];
      }
    }
    if (
      count === 1 &&
      tok.endsWith('s') &&
      !['glass', 'compass', 'contours'].includes(tok)
    ) {
      count = 3;
    }

    // Complex hero objects default to 1 unless explicitly multiplied
    if (['whale', 'bicycle', 'topography'].includes(matched.shape) && count > 2) {
      count = 1;
    }

    const wireOnly = context.some((w) =>
      ['wireframe', 'wire', 'outline', 'hollow', 'cage', 'dashed', 'transparent'].includes(w)
    );
    const dashed = context.some((w) => ['dashed', 'dotted', 'construction', 'cage'].includes(w));
    const accent = context.some((w) =>
      ['accent', 'glow', 'glowing', 'blue', 'orange', 'gold', 'highlight', 'refined', 'polished', 'bright'].includes(w)
    );
    let scale = 1;
    if (context.some((w) => ['small', 'tiny', 'mini', 'little'].includes(w))) scale = 0.65;
    if (context.some((w) => ['large', 'big', 'giant', 'huge', 'tall'].includes(w))) scale = 1.35;

    if (!entities.some((e) => e.shape === matched.shape && e.wireOnly === wireOnly)) {
      entities.push({
        shape: matched.shape,
        count,
        wireOnly,
        dashed,
        accent,
        scale,
      });
    }
  }

  if (entities.length === 0) {
    const h = hashString(clean || 'default');
    const pool: PrimitiveShape[] = ['cube', 'diamond', 'sphere', 'ring', 'disc', 'pyramid'];
    const s1 = pool[h % pool.length];
    const s2 = pool[(h >> 3) % pool.length];
    entities.push({
      shape: s1,
      count: 1,
      wireOnly: false,
      dashed: false,
      accent: true,
      scale: 1,
    });
    entities.push({
      shape: s2,
      count: (h % 3) + 2,
      wireOnly: (h & 4) !== 0,
      dashed: (h & 8) !== 0,
      accent: false,
      scale: 0.72,
    });
    if (relation === 'float') {
      const rels: SpatialRelation[] = ['orbit', 'nested', 'network', 'stack'];
      relation = rels[(h >> 5) % rels.length];
    }
  }

  const summary = `${entities
    .map(
      (e) =>
        `${e.count > 1 ? `${e.count}× ` : ''}${e.shape}${
          e.dashed ? ' (dashed)' : e.wireOnly ? ' (wire)' : ''
        }`
    )
    .join(' + ')} · ${relation}`;

  return {
    entities,
    relation,
    hasBeam,
    hasSpeedLines,
    hasAxis,
    summary,
  };
}

// --- Standard 3D Primitive Mesh Generators ---
export function createBoxMesh(
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  opts?: { wireOnly?: boolean; dashed?: boolean; accent?: boolean }
): Mesh3D {
  const hw = w / 2;
  const hh = h / 2;
  const hd = d / 2;
  const vertices: Vec3[] = [
    { x: cx - hw, y: cy - hh, z: cz - hd },
    { x: cx + hw, y: cy - hh, z: cz - hd },
    { x: cx + hw, y: cy + hh, z: cz - hd },
    { x: cx - hw, y: cy + hh, z: cz - hd },
    { x: cx - hw, y: cy - hh, z: cz + hd },
    { x: cx + hw, y: cy - hh, z: cz + hd },
    { x: cx + hw, y: cy + hh, z: cz + hd },
    { x: cx - hw, y: cy + hh, z: cz + hd },
  ];
  const baseTint: Face3D['tint'] = opts?.accent ? 'accent' : 'white';
  const faces: Face3D[] = [
    { indices: [0, 1, 2, 3], tint: 'shaded', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [4, 5, 6, 7], tint: baseTint, wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [0, 1, 5, 4], tint: 'soft', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [2, 3, 7, 6], tint: baseTint, wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [1, 2, 6, 5], tint: 'soft', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [0, 3, 7, 4], tint: 'shaded', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
  ];
  return { vertices, faces };
}

export function createDiamondMesh(
  cx: number,
  cy: number,
  cz: number,
  r: number,
  opts?: { wireOnly?: boolean; dashed?: boolean; accent?: boolean }
): Mesh3D {
  const vertices: Vec3[] = [
    { x: cx, y: cy + r * 1.25, z: cz },
    { x: cx, y: cy - r * 1.25, z: cz },
    { x: cx + r, y: cy, z: cz },
    { x: cx - r, y: cy, z: cz },
    { x: cx, y: cy, z: cz + r },
    { x: cx, y: cy, z: cz - r },
  ];
  const t: Face3D['tint'] = opts?.accent ? 'accent' : 'white';
  const faces: Face3D[] = [
    { indices: [0, 4, 2], tint: t, wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [0, 2, 5], tint: 'soft', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [0, 5, 3], tint: 'shaded', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [0, 3, 4], tint: 'soft', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [1, 2, 4], tint: 'soft', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [1, 5, 2], tint: 'shaded', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [1, 3, 5], tint: 'shaded', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [1, 4, 3], tint: t, wireOnly: opts?.wireOnly, dashed: opts?.dashed },
  ];
  return { vertices, faces };
}

export function createCylinderMesh(
  cx: number,
  cy: number,
  cz: number,
  rTop: number,
  rBot: number,
  h: number,
  segs = 14,
  opts?: { wireOnly?: boolean; dashed?: boolean; accent?: boolean }
): Mesh3D {
  const vertices: Vec3[] = [];
  const hh = h / 2;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    vertices.push({ x: cx + Math.cos(a) * rTop, y: cy + hh, z: cz + Math.sin(a) * rTop });
  }
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    vertices.push({ x: cx + Math.cos(a) * rBot, y: cy - hh, z: cz + Math.sin(a) * rBot });
  }
  const faces: Face3D[] = [];
  const topIdx: number[] = [];
  const botIdx: number[] = [];
  for (let i = 0; i < segs; i++) {
    topIdx.push(i);
    botIdx.push(segs + i);
    const next = (i + 1) % segs;
    faces.push({
      indices: [i, next, segs + next, segs + i],
      tint: i < segs / 2 ? 'soft' : 'shaded',
      wireOnly: opts?.wireOnly,
      dashed: opts?.dashed,
    });
  }
  faces.push({
    indices: topIdx,
    tint: opts?.accent ? 'accent' : 'white',
    wireOnly: opts?.wireOnly,
    dashed: opts?.dashed,
  });
  faces.push({
    indices: botIdx.reverse(),
    tint: 'shaded',
    wireOnly: opts?.wireOnly,
    dashed: opts?.dashed,
  });
  return { vertices, faces };
}

export function createPyramidMesh(
  cx: number,
  cy: number,
  cz: number,
  r: number,
  h: number,
  opts?: { wireOnly?: boolean; dashed?: boolean; accent?: boolean }
): Mesh3D {
  const vertices: Vec3[] = [
    { x: cx, y: cy + h * 0.65, z: cz },
    { x: cx - r, y: cy - h * 0.35, z: cz - r },
    { x: cx + r, y: cy - h * 0.35, z: cz - r },
    { x: cx + r, y: cy - h * 0.35, z: cz + r },
    { x: cx - r, y: cy - h * 0.35, z: cz + r },
  ];
  const t: Face3D['tint'] = opts?.accent ? 'accent' : 'white';
  const faces: Face3D[] = [
    { indices: [0, 1, 2], tint: 'shaded', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [0, 2, 3], tint: 'soft', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [0, 3, 4], tint: t, wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [0, 4, 1], tint: 'soft', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
    { indices: [1, 2, 3, 4], tint: 'shaded', wireOnly: opts?.wireOnly, dashed: opts?.dashed },
  ];
  return { vertices, faces };
}

export function createSphereMesh(
  cx: number,
  cy: number,
  cz: number,
  r: number,
  opts?: { wireOnly?: boolean; dashed?: boolean; accent?: boolean }
): Mesh3D {
  const lat = 4;
  const lon = 8;
  const vertices: Vec3[] = [];
  for (let i = 0; i <= lat; i++) {
    const phi = (i / lat) * Math.PI;
    for (let j = 0; j < lon; j++) {
      const theta = (j / lon) * Math.PI * 2;
      vertices.push({
        x: cx + r * Math.sin(phi) * Math.cos(theta),
        y: cy + r * Math.cos(phi),
        z: cz + r * Math.sin(phi) * Math.sin(theta),
      });
    }
  }
  const faces: Face3D[] = [];
  for (let i = 0; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      const nextJ = (j + 1) % lon;
      const a = i * lon + j;
      const b = i * lon + nextJ;
      const c = (i + 1) * lon + nextJ;
      const d = (i + 1) * lon + j;
      faces.push({
        indices: [a, b, c, d],
        tint: opts?.accent && i === 1 ? 'accent' : i < 2 ? 'white' : 'shaded',
        wireOnly: opts?.wireOnly,
        dashed: opts?.dashed,
      });
    }
  }
  return { vertices, faces };
}

export function createRocketMesh(
  cx: number,
  cy: number,
  cz: number,
  s: number,
  opts?: { wireOnly?: boolean; dashed?: boolean; accent?: boolean }
): Mesh3D {
  const body = createCylinderMesh(cx, cy - 10 * s, cz, 14 * s, 16 * s, 54 * s, 10, opts);
  const nose = createPyramidMesh(cx, cy + 32 * s, cz, 14 * s, 32 * s, {
    ...opts,
    accent: true,
  });
  const offset = body.vertices.length;
  return {
    vertices: [...body.vertices, ...nose.vertices],
    faces: [
      ...body.faces,
      ...nose.faces.map((f) => ({
        ...f,
        indices: f.indices.map((idx) => idx + offset),
      })),
    ],
  };
}

// --- Advanced Procedural Assemblies (#2: Whale, Bicycle, Topography, Wave) ---

/**
 * Generates an articulated, faceted 3D Whale with swimming spine wave,
 * pectoral fins, and flexing tail fluke.
 */
export function buildWhaleAssembly(
  t: number,
  scale = 1,
  opts?: { wireOnly?: boolean; dashed?: boolean; accent?: boolean }
): { meshes: Mesh3D[]; polylines: Polyline3D[] } {
  // Spine stations from snout (+x) to tail (-x)
  const stations = [
    { x: 96, ry: 8, rz: 10 },
    { x: 74, ry: 26, rz: 24 },
    { x: 42, ry: 36, rz: 30 },
    { x: 6, ry: 32, rz: 26 },
    { x: -32, ry: 22, rz: 18 },
    { x: -68, ry: 12, rz: 10 },
    { x: -102, ry: 5, rz: 6 },
  ];

  const ringSegs = 8;
  const vertices: Vec3[] = [];
  for (let sIdx = 0; sIdx < stations.length; sIdx++) {
    const st = stations[sIdx];
    // Swimming flex increases toward tail
    const tailFactor = Math.pow(sIdx / (stations.length - 1), 1.6);
    const flexY = Math.sin(t * 2.4 - sIdx * 0.45) * 18 * tailFactor;
    for (let j = 0; j < ringSegs; j++) {
      const a = (j / ringSegs) * Math.PI * 2;
      vertices.push({
        x: st.x * scale,
        y: (Math.cos(a) * st.ry + flexY) * scale,
        z: Math.sin(a) * st.rz * scale,
      });
    }
  }

  const faces: Face3D[] = [];
  for (let sIdx = 0; sIdx < stations.length - 1; sIdx++) {
    for (let j = 0; j < ringSegs; j++) {
      const nextJ = (j + 1) % ringSegs;
      const a = sIdx * ringSegs + j;
      const b = sIdx * ringSegs + nextJ;
      const c = (sIdx + 1) * ringSegs + nextJ;
      const d = (sIdx + 1) * ringSegs + j;
      faces.push({
        indices: [a, b, c, d],
        tint: j < 3 || j > 5 ? (opts?.accent ? 'accent' : 'white') : 'shaded',
        wireOnly: opts?.wireOnly,
        dashed: opts?.dashed,
      });
    }
  }

  // Tail fluke (flexing at end)
  const tailY = Math.sin(t * 2.4 - 6 * 0.45) * 18;
  const flukeBase = vertices.length;
  vertices.push(
    { x: -102 * scale, y: tailY * scale, z: 0 },
    { x: -132 * scale, y: (tailY + 4) * scale, z: 42 * scale },
    { x: -116 * scale, y: (tailY + 2) * scale, z: 0 },
    { x: -132 * scale, y: (tailY + 4) * scale, z: -42 * scale }
  );
  faces.push(
    {
      indices: [flukeBase, flukeBase + 1, flukeBase + 2],
      tint: opts?.accent ? 'accent' : 'soft',
      wireOnly: opts?.wireOnly,
      dashed: opts?.dashed,
    },
    {
      indices: [flukeBase, flukeBase + 2, flukeBase + 3],
      tint: opts?.accent ? 'accent' : 'soft',
      wireOnly: opts?.wireOnly,
      dashed: opts?.dashed,
    }
  );

  // Pectoral fins
  const finBase = vertices.length;
  vertices.push(
    { x: 44 * scale, y: -12 * scale, z: 24 * scale },
    { x: 10 * scale, y: -26 * scale, z: 62 * scale },
    { x: 16 * scale, y: -14 * scale, z: 22 * scale },
    { x: 44 * scale, y: -12 * scale, z: -24 * scale },
    { x: 10 * scale, y: -26 * scale, z: -62 * scale },
    { x: 16 * scale, y: -14 * scale, z: -22 * scale }
  );
  faces.push(
    { indices: [finBase, finBase + 1, finBase + 2], tint: 'shaded', wireOnly: opts?.wireOnly },
    { indices: [finBase + 3, finBase + 4, finBase + 5], tint: 'shaded', wireOnly: opts?.wireOnly }
  );

  // Water surface ripple rings below/around whale
  const polylines: Polyline3D[] = [];
  for (let r = 0; r < 2; r++) {
    const phase = (t * 0.45 + r * 0.5) % 1;
    const rad = (55 + phase * 85) * scale;
    const pts: Vec3[] = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      pts.push({
        x: Math.cos(a) * rad,
        y: -52 * scale,
        z: Math.sin(a) * rad * 0.75,
      });
    }
    polylines.push({ points: pts, closed: true, dashed: true });
  }

  return { meshes: [{ vertices, faces }], polylines };
}

/**
 * Generates an articulated 3D Bicycle with spinning spoked wheels,
 * tubular diamond frame, handlebars, saddle, and crankset.
 */
export function buildBicycleAssembly(
  t: number,
  scale = 1,
  opts?: { accent?: boolean }
): { meshes: Mesh3D[]; polylines: Polyline3D[] } {
  const polylines: Polyline3D[] = [];
  const meshes: Mesh3D[] = [];

  const wheelR = 42 * scale;
  const rearX = -68 * scale;
  const frontX = 68 * scale;
  const wheelY = -22 * scale;
  const spin = -t * 2.2;

  // Helper for spoked wheel
  const addWheel = (cx: number) => {
    const rim: Vec3[] = [];
    const rimSegs = 28;
    for (let i = 0; i < rimSegs; i++) {
      const a = (i / rimSegs) * Math.PI * 2;
      rim.push({
        x: cx + Math.cos(a) * wheelR,
        y: wheelY + Math.sin(a) * wheelR,
        z: 0,
      });
    }
    polylines.push({ points: rim, closed: true, fill: 'white' });

    // Inner tire ring
    const innerRim: Vec3[] = [];
    for (let i = 0; i < rimSegs; i++) {
      const a = (i / rimSegs) * Math.PI * 2;
      innerRim.push({
        x: cx + Math.cos(a) * (wheelR * 0.88),
        y: wheelY + Math.sin(a) * (wheelR * 0.88),
        z: 0,
      });
    }
    polylines.push({ points: innerRim, closed: true });

    // Rotating spokes
    for (let s = 0; s < 8; s++) {
      const a = spin + (s / 8) * Math.PI * 2;
      polylines.push({
        points: [
          { x: cx, y: wheelY, z: 0 },
          {
            x: cx + Math.cos(a) * (wheelR * 0.88),
            y: wheelY + Math.sin(a) * (wheelR * 0.88),
            z: 0,
          },
        ],
        dashed: s % 2 === 1,
      });
    }
  };

  addWheel(rearX);
  addWheel(frontX);

  // Frame key joints
  const bb = { x: -10 * scale, y: wheelY, z: 0 }; // bottom bracket
  const seatCluster = { x: -28 * scale, y: 26 * scale, z: 0 };
  const headTop = { x: 42 * scale, y: 32 * scale, z: 0 };
  const headBot = { x: 48 * scale, y: 18 * scale, z: 0 };
  const rearHub = { x: rearX, y: wheelY, z: 0 };
  const frontHub = { x: frontX, y: wheelY, z: 0 };

  // Main triangle + rear triangle + fork
  polylines.push({
    points: [rearHub, bb, headBot, headTop, seatCluster, rearHub],
    accent: opts?.accent,
  });
  polylines.push({ points: [bb, seatCluster], accent: opts?.accent });
  polylines.push({ points: [headTop, headBot, frontHub], accent: opts?.accent });

  // Handlebars
  polylines.push({
    points: [
      headTop,
      { x: 38 * scale, y: 48 * scale, z: 0 },
      { x: 34 * scale, y: 48 * scale, z: -18 * scale },
    ],
  });
  polylines.push({
    points: [
      { x: 38 * scale, y: 48 * scale, z: 0 },
      { x: 34 * scale, y: 48 * scale, z: 18 * scale },
    ],
  });

  // Saddle
  meshes.push(
    createBoxMesh(-30 * scale, 36 * scale, 0, 22 * scale, 6 * scale, 10 * scale, {
      accent: opts?.accent,
    })
  );
  polylines.push({
    points: [seatCluster, { x: -30 * scale, y: 34 * scale, z: 0 }],
  });

  // Rotating pedal crank
  const crankA = spin * 1.3;
  polylines.push({
    points: [
      bb,
      {
        x: bb.x + Math.cos(crankA) * 16 * scale,
        y: bb.y + Math.sin(crankA) * 16 * scale,
        z: 6 * scale,
      },
    ],
  });

  // Ground rolling dashed track
  polylines.push({
    points: [
      { x: -135 * scale, y: wheelY - wheelR, z: 0 },
      { x: 135 * scale, y: wheelY - wheelR, z: 0 },
    ],
    dashed: true,
  });

  return { meshes, polylines };
}

/**
 * Generates a 3D Topography Contour Map using marching squares across
 * a multi-peak procedural elevation field, stacked in 3D layers.
 */
export function buildTopographyAssembly(
  t: number,
  scale = 1,
  opts?: { accent?: boolean }
): { meshes: Mesh3D[]; polylines: Polyline3D[] } {
  const polylines: Polyline3D[] = [];
  const meshes: Mesh3D[] = [];

  const gridN = 26;
  const span = 220 * scale;
  const half = span / 2;

  // Multi-peak elevation field with subtle breathing wave
  const heightAt = (nx: number, nz: number) => {
    const p1 = Math.exp(-((nx - 0.25) ** 2 + (nz + 0.15) ** 2) * 5.5) * 1.0;
    const p2 = Math.exp(-((nx + 0.35) ** 2 + (nz - 0.25) ** 2) * 7.0) * 0.72;
    const p3 = Math.exp(-((nx + 0.05) ** 2 + (nz + 0.4) ** 2) * 9.0) * 0.48;
    const pulse = 1 + Math.sin(t * 1.1) * 0.06;
    return (p1 + p2 + p3) * pulse;
  };

  const field: number[][] = [];
  for (let i = 0; i <= gridN; i++) {
    const row: number[] = [];
    const nx = (i / gridN) * 2 - 1;
    for (let j = 0; j <= gridN; j++) {
      const nz = (j / gridN) * 2 - 1;
      row.push(heightAt(nx, nz));
    }
    field.push(row);
  }

  // Marching squares segments for each elevation level
  const levels = [0.14, 0.28, 0.42, 0.56, 0.7, 0.84];
  levels.forEach((lvl, lvlIdx) => {
    const yElev = (-38 + lvlIdx * 16) * scale;
    const isPeak = lvlIdx >= levels.length - 2;

    for (let i = 0; i < gridN; i++) {
      for (let j = 0; j < gridN; j++) {
        const v00 = field[i][j];
        const v10 = field[i + 1][j];
        const v11 = field[i + 1][j + 1];
        const v01 = field[i][j + 1];

        const pts: Vec3[] = [];
        const interp = (va: number, vb: number, ax: number, az: number, bx: number, bz: number) => {
          const denom = vb - va;
          const f = Math.abs(denom) < 1e-5 ? 0.5 : (lvl - va) / denom;
          return {
            x: -half + ((ax + f * (bx - ax)) / gridN) * span,
            y: yElev,
            z: -half + ((az + f * (bz - az)) / gridN) * span,
          };
        };

        if ((v00 >= lvl) !== (v10 >= lvl)) pts.push(interp(v00, v10, i, j, i + 1, j));
        if ((v10 >= lvl) !== (v11 >= lvl)) pts.push(interp(v10, v11, i + 1, j, i + 1, j + 1));
        if ((v11 >= lvl) !== (v01 >= lvl)) pts.push(interp(v11, v01, i + 1, j + 1, i, j + 1));
        if ((v01 >= lvl) !== (v00 >= lvl)) pts.push(interp(v01, v00, i, j + 1, i, j));

        if (pts.length >= 2) {
          polylines.push({
            points: [pts[0], pts[1]],
            dashed: lvlIdx === 0,
            accent: opts?.accent && isPeak,
          });
        }
      }
    }
  });

  // Base bounding frame
  polylines.push({
    points: [
      { x: -half, y: -42 * scale, z: -half },
      { x: half, y: -42 * scale, z: -half },
      { x: half, y: -42 * scale, z: half },
      { x: -half, y: -42 * scale, z: half },
    ],
    closed: true,
    dashed: true,
  });

  // Summit marker diamond
  meshes.push(
    createDiamondMesh(0.25 * half, 58 * scale + Math.sin(t * 2) * 5, -0.15 * half, 10 * scale, {
      accent: true,
    })
  );

  return { meshes, polylines };
}

/**
 * Generates undulating 3D spline waves.
 */
export function buildWaveAssembly(
  t: number,
  scale = 1,
  opts?: { dashed?: boolean; accent?: boolean }
): { meshes: Mesh3D[]; polylines: Polyline3D[] } {
  const polylines: Polyline3D[] = [];
  for (let row = -3; row <= 3; row++) {
    const pts: Vec3[] = [];
    for (let i = 0; i <= 28; i++) {
      const x = (-140 + (i / 28) * 280) * scale;
      const z = row * 28 * scale;
      const y =
        (Math.sin(i * 0.35 - t * 2.2 + row * 0.6) * 20 +
          Math.cos(i * 0.2 + t * 1.4) * 10) *
        scale;
      pts.push({ x, y, z });
    }
    polylines.push({
      points: pts,
      dashed: opts?.dashed && row % 2 === 0,
      accent: opts?.accent && row === 0,
    });
  }
  return { meshes: [], polylines };
}

export function buildMeshForEntity(entity: ParsedEntity): Mesh3D {
  const s = entity.scale;
  const opts = {
    wireOnly: entity.wireOnly,
    dashed: entity.dashed,
    accent: entity.accent,
  };
  switch (entity.shape) {
    case 'cube':
      return createBoxMesh(0, 0, 0, 44 * s, 44 * s, 44 * s, opts);
    case 'diamond':
      return createDiamondMesh(0, 0, 0, 32 * s, opts);
    case 'sphere':
      return createSphereMesh(0, 0, 0, 34 * s, opts);
    case 'cylinder':
      return createCylinderMesh(0, 0, 0, 22 * s, 26 * s, 72 * s, 14, opts);
    case 'disc':
      return createCylinderMesh(0, 0, 0, 42 * s, 44 * s, 10 * s, 18, opts);
    case 'cone':
      return createCylinderMesh(0, 0, 0, 2 * s, 32 * s, 64 * s, 12, opts);
    case 'pyramid':
      return createPyramidMesh(0, 0, 0, 34 * s, 64 * s, opts);
    case 'card':
      return createBoxMesh(0, 0, 0, 74 * s, 4 * s, 52 * s, opts);
    case 'ring':
      return createCylinderMesh(0, 0, 0, 56 * s, 56 * s, 12 * s, 18, {
        ...opts,
        wireOnly: true,
      });
    case 'gate':
      return createBoxMesh(0, 0, 0, 10 * s, 88 * s, 88 * s, {
        ...opts,
        wireOnly: true,
      });
    case 'rocket':
      return createRocketMesh(0, 0, 0, s, opts);
    case 'cloud':
      return createSphereMesh(0, 0, 0, 24 * s, { ...opts, wireOnly: false });
    default:
      return createBoxMesh(0, 0, 0, 44 * s, 44 * s, 44 * s, opts);
  }
}

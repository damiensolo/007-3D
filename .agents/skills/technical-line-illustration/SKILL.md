---
name: technical-line-illustration
description: >-
  Generate monochrome architectural and technical animated line illustrations
  (Califa-style) from a base object or concept description, supporting both
  Isometric 3D (orthographic) and Positioned 3D (perspective) projections.
---

# Technical Line Illustration System (Califa Reference)

Use this skill whenever the user wants to design, prompt, or generate **animated architectural/technical line illustrations** inspired by `califa.co` (`product-principles`, `design-quality`, `research-programs`, `solutions/design`, `solutions/product`).

---

## 1. Visual Grammar (Strict Defaults)

- **Palette (Monochrome-First)**:
  - Primary Stroke: Charcoal ink `#27272A` / `#52525B` (`1px–1.5px` crisp hairline).
  - Secondary / Construction Stroke: Muted ink at `25%–35%` opacity, dashed `[4, 4]`.
  - Grid / Floor Guides: Faint ink at `6%–10%` opacity (`1px`).
  - Surface / Facet Fills: Crisp white `#FFFFFF` and soft off-white/gray tonal planes (`#FAFAFA`, `#F4F4F5`, `#E4E4E7`) for subtle directional facet shading without heavy drop shadows.
  - Optional Selective Accent (use sparingly on 1 hero element or guide):
    - *Ice Blue*: `#EBF4FF` fill / `#93C5FD` edge (polished output facets)
    - *Blueprint Blue*: `#0D99FF` (selection boxes, Bézier handles)
    - *Signal Orange*: `#FE3C01` (snap guides, active focal indicator)
- **Line & Surface Rules**:
  - Always use `lineJoin = 'round'` and `lineCap = 'round'` on `<canvas>` (or `vector-effect="non-scaling-stroke"` on `<svg>`).
  - Render **shaded opaque/translucent faces first (painter's order by depth)**, then crisp `1.25px–1.5px` ink edges on top so back-facing edges never clutter the silhouette unless explicitly marked `dashed` (like nested wireframe cages).

---

## 2. Two Core Projection Modes

### A. Isometric 3D (`isometric`)
- **Camera**: Orthographic projection rotated `yaw = 45°`, `pitch = 35.264°` (true isometric) with zero perspective foreshortening.
- **Staging**: Optional faint isometric diamond/rhombus floor grid (`[4, 4]` or `1px` at `8%` opacity).
- **Best For**: Pipelines, conveyor/transformation systems, stacked UI cards, architectural blocks, dials, and modular systems.

### B. Positioned 3D (`positioned-3d`)
- **Camera**: Perspective projection (`fov ≈ 36°–42°`) with elevated 3/4 camera angle (`pitch ≈ 20°–32°`, slight yaw) so parallel lines converge naturally.
- **Staging**: Subtle contact occlusion ring or perspective ground tick marks; optional pointer-driven parallax tilt (`±6°`).
- **Best For**: Hero objects, mechanical vignettes (compass, lighthouse, gauges, nested polyhedra, stepped discs, binoculars), and tactile spatial storytelling.

---

## 3. Animation Archetypes

1. **Procedural Loop (`loop`)**: Continuous smooth sinusoidal/rotational motion (e.g., nested wireframe counter-rotation, hovering/bobbing solids, sweeping needle/beam).
2. **Pipeline Flow (`pipeline`)**: Objects travel along a dashed 3D axis (`t ∈ [0, 1]`), passing through wireframe/extruded gates and transforming (e.g., rough polyhedron → polished prism).
3. **Blueprint Draw-In (`draw-in`)**: Progressive stroke reveal with dashed construction axes and corner tick marks animating before solid faces fade in.
4. **Pendulum / Sweep (`sweep`)**: Rhythmic back-and-forth harmonic oscillation (metronome, lighthouse beam, dial gauge, rocking anchor).

---

## 4. Prompt / Spec Template

When outputting a reusable prompt or component spec from a user's base concept:

```text
Subject: <base object/concept description>
Projection: <Isometric 3D (orthographic 45°/35.26°) | Positioned 3D (perspective fov 38°)>
Palette: Monochrome architectural line-art (#FFFFFF/#F4F4F5 faceted fills, #27272A 1.5px outlines, #71717A dashed [4,4] guides, optional <accent>)
Staging: <faint isometric floor grid | perspective contact shadow & horizon ticks>
Motion: <animation archetype + specific moving parts + easing/loop duration>
Interaction: <hover parallax tilt / speed boost / scroll progress>
Tech: HTML5 2D <canvas> with painter's-sorted 3D faces + crisp stroke overlay (no heavy WebGL shading, clean vector feel).
```

import * as THREE from "three";

/**
 * Small, mobile-first helpers for the Wishlist 3D universe.
 * They intentionally do not change the persisted Wish model.
 */
export interface UniverseMapItem {
  id: string;
  x: number;
  y: number;
  size: "hero" | "satellite" | "moon";
}

export type UniversePositionMap = Map<string, THREE.Vector3>;

function stableHash(value: string): number {
  let result = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

/**
 * Compress the old 0..100 map coordinates into a tighter 3D composition.
 * Z is deterministic, so positions never jump between renders.
 */
export function createUniversePositions(items: UniverseMapItem[]): UniversePositionMap {
  const positions: UniversePositionMap = new Map();

  items.forEach((item, index) => {
    const x = ((item.x - 50) / 50) * 3.35;
    const y = ((50 - item.y) / 50) * 3.65;
    const depth = ((stableHash(item.id) % 1000) / 1000 - 0.5) * 1.15;
    positions.set(item.id, new THREE.Vector3(x, y, depth + (index % 2) * 0.04));
  });

  return positions;
}

export function universePlanetRadius(size: UniverseMapItem["size"]): number {
  if (size === "hero") return 0.9;
  if (size === "satellite") return 0.68;
  return 0.48;
}

type Edge = { from: string; to: string; distance: number };

function ignoreRaycast(): void {
  /* Constellation threads are not selectable. */
}

/**
 * Builds a minimum-spanning constellation: every planet is connected,
 * without the visual clutter of connecting every planet to every other one.
 * A soft glow tube plus a thin core read as a constellation thread.
 * The arc bows away from the default camera so it tucks behind each sphere.
 */
export function createConstellationLinks(
  items: UniverseMapItem[],
  positions: UniversePositionMap,
  mobile = true,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "wishlist-constellation-links";
  group.raycast = ignoreRaycast;

  if (items.length < 2) return group;

  const edges: Edge[] = [];
  const connected = new Set<string>([items[0]!.id]);
  const remaining = new Set(items.slice(1).map((item) => item.id));

  while (remaining.size > 0) {
    let best: Edge | null = null;

    for (const from of connected) {
      const fromPosition = positions.get(from);
      if (!fromPosition) continue;

      for (const to of remaining) {
        const toPosition = positions.get(to);
        if (!toPosition) continue;
        const distance = fromPosition.distanceTo(toPosition);
        if (!best || distance < best.distance) best = { from, to, distance };
      }
    }

    if (!best) break;
    edges.push(best);
    connected.add(best.to);
    remaining.delete(best.to);
  }

  edges.forEach((edge, index) => {
    const fromItem = items.find((item) => item.id === edge.from);
    const toItem = items.find((item) => item.id === edge.to);
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!fromItem || !toItem || !from || !to) return;

    const direction = new THREE.Vector3().subVectors(to, from);
    const midpoint = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
    const perpendicular = new THREE.Vector3(-direction.y, direction.x, 0);
    if (perpendicular.lengthSq() < 1e-8) perpendicular.set(0, 1, 0);
    else perpendicular.normalize();
    const bend = Math.min(0.22, edge.distance * 0.055) * (index % 2 === 0 ? 1 : -1);
    const control = midpoint.add(perpendicular.multiplyScalar(bend));
    // Negative Z bows the thread behind the planets when the camera sits on +Z.
    control.z -= 0.28 + (index % 3) * 0.06;

    // Start and end inside the spheres so the thread disappears under the limb.
    const startDirection = new THREE.Vector3().subVectors(control, from).normalize();
    const endDirection = new THREE.Vector3().subVectors(control, to).normalize();
    const start = from.clone().add(startDirection.multiplyScalar(universePlanetRadius(fromItem.size) * 0.78));
    const end = to.clone().add(endDirection.multiplyScalar(universePlanetRadius(toItem.size) * 0.78));

    const curve = new THREE.QuadraticBezierCurve3(start, control, end);
    const tubularSegments = mobile ? 18 : 28;

    const glow = new THREE.Mesh(
      new THREE.TubeGeometry(curve, tubularSegments, 0.02, 5, false),
      new THREE.MeshBasicMaterial({
        color: "#9b79ff",
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    glow.renderOrder = 1;
    glow.raycast = ignoreRaycast;

    const core = new THREE.Mesh(
      new THREE.TubeGeometry(curve, tubularSegments, 0.006, 4, false),
      new THREE.MeshBasicMaterial({
        color: "#efe6ff",
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    core.renderOrder = 2;
    core.raycast = ignoreRaycast;

    group.add(glow, core);
  });

  return group;
}

/** Calculate a portrait-safe camera frame around the current planet positions. */
export function getUniverseCameraFrame(
  positions: UniversePositionMap,
  aspect: number,
  verticalFovDegrees = 42,
): { target: THREE.Vector3; distance: number } {
  if (positions.size === 0) {
    return { target: new THREE.Vector3(0, 0, 0), distance: 14 };
  }

  const bounds = new THREE.Box3();
  for (const position of positions.values()) bounds.expandByPoint(position);

  const target = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const halfHeight = Math.max(size.y / 2 + 1.2, 1.85);
  const halfWidth = Math.max(size.x / 2 + 1.2, 1.85);
  const halfFov = THREE.MathUtils.degToRad(verticalFovDegrees / 2);
  const safeAspect = Math.max(aspect, 0.34);

  const distanceForHeight = halfHeight / Math.tan(halfFov);
  const distanceForWidth = halfWidth / (Math.tan(halfFov) * safeAspect);

  return {
    target,
    distance: THREE.MathUtils.clamp(Math.max(distanceForHeight, distanceForWidth) * 1.14, 8.5, 36),
  };
}

/** Dispose only the generated link meshes; call before rebuilding the group. */
export function disposeConstellationLinks(group: THREE.Group): void {
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((material) => material.dispose());
  });
  group.clear();
}

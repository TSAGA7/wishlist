import * as THREE from "three";

export interface UniverseMapItem {
  id: string;
  x: number;
  y: number;
  size: "hero" | "satellite" | "moon";
}
export type UniversePositionMap = Map<string, THREE.Vector3>;

function stableHash(value: string): number {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

/** Preserve existing mapX/mapY positions and add deterministic, non-persisted depth. */
export function createUniversePositions(items: UniverseMapItem[]): UniversePositionMap {
  const positions: UniversePositionMap = new Map();
  items.forEach((item, index) => {
    const x = ((item.x - 50) / 50) * 3.35;
    const y = ((50 - item.y) / 50) * 3.65;
    const depth = ((stableHash(item.id) % 1000) / 1000 - 0.5) * 0.9;
    positions.set(item.id, new THREE.Vector3(x, y, depth + (index % 2) * 0.035));
  });
  return positions;
}

/** Smaller radii leave more breathing room in the iPhone overview. */
export function universePlanetRadius(size: UniverseMapItem["size"]): number {
  if (size === "hero") return 0.72;
  if (size === "satellite") return 0.54;
  return 0.39;
}

type Edge = { from: string; to: string; distance: number };
function ignoreRaycast(): void { /* Decorative geometry is not selectable. */ }

/** Minimum spanning tree with thin, curved constellation threads. */
export function createConstellationLinks(items: UniverseMapItem[], positions: UniversePositionMap, mobile = true): THREE.Group {
  const group = new THREE.Group();
  group.name = "wishlist-constellation-links";
  group.raycast = ignoreRaycast;
  if (items.length < 2) return group;

  const byId = new Map(items.map((item) => [item.id, item]));
  const connected = new Set<string>([items[0]!.id]);
  const remaining = new Set(items.slice(1).map((item) => item.id));
  const edges: Edge[] = [];

  while (remaining.size) {
    let best: Edge | null = null;
    for (const fromId of connected) {
      const from = positions.get(fromId);
      if (!from) continue;
      for (const toId of remaining) {
        const to = positions.get(toId);
        if (!to) continue;
        const distance = from.distanceTo(to);
        if (!best || distance < best.distance) best = { from: fromId, to: toId, distance };
      }
    }
    if (!best) break;
    edges.push(best);
    connected.add(best.to);
    remaining.delete(best.to);
  }

  edges.forEach((edge, index) => {
    const fromItem = byId.get(edge.from);
    const toItem = byId.get(edge.to);
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!fromItem || !toItem || !from || !to) return;

    const direction = new THREE.Vector3().subVectors(to, from);
    const midpoint = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
    const perpendicular = new THREE.Vector3(-direction.y, direction.x, 0);
    if (perpendicular.lengthSq() < 1e-8) perpendicular.set(0, 1, 0);
    else perpendicular.normalize();
    const control = midpoint.add(perpendicular.multiplyScalar(Math.min(0.18, edge.distance * 0.045) * (index % 2 ? -1 : 1)));
    control.z -= 0.32 + (index % 3) * 0.045;

    const startDirection = new THREE.Vector3().subVectors(control, from).normalize();
    const endDirection = new THREE.Vector3().subVectors(control, to).normalize();
    const start = from.clone().add(startDirection.multiplyScalar(universePlanetRadius(fromItem.size) * 0.94));
    const end = to.clone().add(endDirection.multiplyScalar(universePlanetRadius(toItem.size) * 0.94));
    const curve = new THREE.QuadraticBezierCurve3(start, control, end);
    const segments = mobile ? 20 : 32;

    const glow = new THREE.Mesh(
      new THREE.TubeGeometry(curve, segments, 0.012, 5, false),
      new THREE.MeshBasicMaterial({ color: "#9275e8", transparent: true, opacity: 0.19, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    const core = new THREE.Mesh(
      new THREE.TubeGeometry(curve, segments, 0.0035, 4, false),
      new THREE.MeshBasicMaterial({ color: "#d9caff", transparent: true, opacity: 0.66, depthWrite: false, toneMapped: false }),
    );
    glow.renderOrder = 1;
    core.renderOrder = 2;
    glow.raycast = ignoreRaycast;
    core.raycast = ignoreRaycast;
    group.add(glow, core);
  });
  return group;
}

/** Fit all visible planets into the portrait-safe viewport. */
export function getUniverseCameraFrame(positions: UniversePositionMap, aspect: number, verticalFovDegrees = 42): { target: THREE.Vector3; distance: number } {
  if (positions.size === 0) return { target: new THREE.Vector3(), distance: 14 };
  const bounds = new THREE.Box3();
  for (const position of positions.values()) bounds.expandByPoint(position);
  const target = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const halfHeight = Math.max(size.y / 2 + 1.15, 1.6);
  const halfWidth = Math.max(size.x / 2 + 1.15, 1.6);
  const halfFov = THREE.MathUtils.degToRad(verticalFovDegrees / 2);
  const safeAspect = Math.max(aspect, 0.34);
  const distanceForHeight = halfHeight / Math.tan(halfFov);
  const distanceForWidth = halfWidth / (Math.tan(halfFov) * safeAspect);
  return { target, distance: THREE.MathUtils.clamp(Math.max(distanceForHeight, distanceForWidth) * 1.16, 8.5, 36) };
}

export function disposeConstellationLinks(group: THREE.Group): void {
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((material) => material.dispose());
  });
  group.clear();
}

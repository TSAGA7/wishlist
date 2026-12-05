import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import {
  ArrowUpRight,
  CalendarDays,
  Compass,
  MapPin,
  Plane,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  UtensilsCrossed,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useWishImage } from "@/features/wishes/use-wish-image";
import type { WishKind } from "@/types/wishlist";
import { createPlanetPhotoPatch, loadPlanetPhotoTexture } from "@/features/cosmic/planet-photo";
import {
  createConstellationLinks,
  createUniversePositions,
  disposeConstellationLinks,
  getUniverseCameraFrame,
  universePlanetRadius,
} from "@/features/cosmic/universe-visuals";
import "./cosmic-universe-3d.css";

export type UniverseWish = {
  id: string;
  title: string;
  kind: WishKind;
  image?: string | null;
  price?: number | null;
  currency?: string;
  priority?: string;
  savedAmount?: number;
  targetAmount?: number | null;
  deadline?: string | null;
  savingsEnabled?: boolean;
  subtitle?: string;
  x: number;
  y: number;
  size: "hero" | "satellite" | "moon";
};

type Props = {
  wishes: UniverseWish[];
  onOpenWish: (wish: UniverseWish) => void;
  onAddWish: () => void;
  onWebglUnavailable?: () => void;
  subtitle?: string;
  className?: string;
  showAdd?: boolean;
};

type TextureMap = Record<string, string | null>;

type SceneApi = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  world: THREE.Group;
  raycaster: THREE.Raycaster;
  pointer: THREE.Vector2;
  meshes: Map<string, THREE.Mesh>;
  links: THREE.Group | null;
  frame: number;
  running: boolean;
  target: THREE.Vector3;
  look: THREE.Vector3;
  cameraTarget: THREE.Vector3;
  zoom: number;
  focusId: string | null;
  focusMeasured: boolean;
  userNavigated: boolean;
  framed: boolean;
  drag: { active: boolean; x: number; y: number; moved: boolean; pointerId: number | null };
  reducedMotion: boolean;
  rebuildMeshes: () => void;
  fitOverview: (snap?: boolean) => void;
  focusOn: (id: string) => void;
  syncPhotos: () => void;
  setDistance: (distance: number) => void;
  dispose: () => void;
};

const FILTERS = [
  { id: "all", label: "Все" },
  { id: "purchase", label: "Покупки" },
  { id: "trip", label: "Поездки" },
  { id: "venue", label: "Заведения" },
  { id: "place", label: "Места" },
  { id: "event", label: "События" },
] as const;

const FALLBACK_COLORS: Record<WishKind, string> = {
  purchase: "#8065d9",
  trip: "#d58bbf",
  venue: "#e4a36f",
  place: "#70a9d8",
  event: "#d7b85e",
};

const ATMOSPHERE_COLORS: Record<WishKind, string> = {
  purchase: "#b79cff",
  trip: "#e7a8cf",
  venue: "#f0b57a",
  place: "#8ebbe4",
  event: "#e4cb78",
};

const MIN_DISTANCE = 1.2;
const MAX_DISTANCE = 38;

function kindLabel(kind: WishKind): string {
  return ({
    purchase: "Покупка",
    trip: "Поездка",
    venue: "Заведение",
    place: "Место",
    event: "Событие",
  })[kind];
}

function KindIcon({ kind }: { kind: WishKind }) {
  if (kind === "trip") return <Plane />;
  if (kind === "venue") return <UtensilsCrossed />;
  if (kind === "place") return <MapPin />;
  if (kind === "event") return <CalendarDays />;
  return <ShoppingBag />;
}

function money(value?: number | null, currency = "RUB"): string {
  if (value == null || !Number.isFinite(value)) return "";
  const symbol = currency === "USD" ? "$" : currency === "EUR" ? "€" : "₽";
  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(value)} ${symbol}`;
}

function sizeRank(size: UniverseWish["size"]): number {
  if (size === "hero") return 3;
  if (size === "satellite") return 2;
  return 1;
}

function isMobileClient(): boolean {
  if (typeof window === "undefined") return false;
  const touch = navigator.maxTouchPoints > 0 || "ontouchstart" in window;
  const narrow = Math.min(window.innerWidth, window.innerHeight) <= 820;
  const appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  return appleMobile || (touch && narrow);
}

function canUseWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false })
        || canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false })
        || canvas.getContext("experimental-webgl"),
    );
  } catch {
    return false;
  }
}

function disposeMeshResources(object: THREE.Mesh): void {
  if (object.userData.resourcesReleased) return;
  object.userData.resourcesReleased = true;
  object.geometry?.dispose();
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  const seen = new Set<THREE.Texture>();
  for (const material of materials) {
    const typed = material as THREE.MeshStandardMaterial;
    const textures = [typed.map, typed.emissiveMap, typed.normalMap, typed.roughnessMap, typed.metalnessMap, typed.alphaMap];
    for (const texture of textures) {
      if (!texture || seen.has(texture)) continue;
      seen.add(texture);
      texture.dispose();
    }
    material.dispose();
  }
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) disposeMeshResources(object);
  });
}

function clearPhotoInset(mesh: THREE.Mesh): void {
  const patch = mesh.getObjectByName("wish-photo-inset");
  if (patch instanceof THREE.Mesh) {
    mesh.remove(patch);
    disposeMeshResources(patch);
  }
  delete mesh.userData.photoUrl;
}

/** Resolves existing remote and idb: image references using the app's current image hook. */
function TextureBridge({
  wish,
  onResolved,
}: {
  wish: UniverseWish;
  onResolved: (id: string, url: string | null) => void;
}) {
  const image = useWishImage(wish.image);
  useEffect(() => {
    onResolved(wish.id, image.url);
  }, [wish.id, image.url, onResolved]);
  return null;
}

export default function CosmicUniverse3D({
  wishes,
  onOpenWish,
  onAddWish,
  onWebglUnavailable,
  subtitle = "Моя вселенная",
  className = "",
  showAdd = true,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneApi = useRef<SceneApi | null>(null);
  const meshGeneration = useRef(0);
  const callbacks = useRef({ onOpenWish, onAddWish, onWebglUnavailable });
  callbacks.current = { onOpenWish, onAddWish, onWebglUnavailable };

  const mobile = useMemo(() => isMobileClient(), []);
  const maxTextures = mobile ? 10 : 24;
  const maxTextureSize = mobile ? 256 : 512;
  const sphereWidthSegments = mobile ? 24 : 40;
  const sphereHeightSegments = mobile ? 16 : 28;
  const atmosphereWidthSegments = mobile ? 20 : 28;
  const atmosphereHeightSegments = mobile ? 14 : 20;

  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [textureUrls, setTextureUrls] = useState<TextureMap>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const overviewKeyRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [webglFailed, setWebglFailed] = useState(false);

  const resolveTexture = useCallback((id: string, url: string | null) => {
    setTextureUrls((current) => (current[id] === url ? current : { ...current, [id]: url }));
  }, []);

  const visible = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("ru");
    return wishes.filter((wish) => {
      if (filter !== "all" && wish.kind !== filter) return false;
      return !query || `${wish.title} ${wish.subtitle ?? ""}`.toLocaleLowerCase("ru").includes(query);
    });
  }, [wishes, filter, search]);

  const texturedWishes = useMemo(() => {
    const ranked = [...visible].sort((left, right) => {
      const priorityBoost = (wish: UniverseWish) => (wish.priority === "critical" ? 4 : wish.priority === "high" ? 2 : 0);
      return sizeRank(right.size) + priorityBoost(right) - (sizeRank(left.size) + priorityBoost(left));
    });
    return ranked.filter((wish) => wish.image).slice(0, maxTextures);
  }, [visible, maxTextures]);

  const meshStateRef = useRef({
    visible,
    textureUrls,
    texturedWishes,
    sphereWidthSegments,
    sphereHeightSegments,
    atmosphereWidthSegments,
    atmosphereHeightSegments,
    maxTextureSize,
    mobile,
  });
  meshStateRef.current = {
    visible,
    textureUrls,
    texturedWishes,
    sphereWidthSegments,
    sphereHeightSegments,
    atmosphereWidthSegments,
    atmosphereHeightSegments,
    maxTextureSize,
    mobile,
  };

  const selected = visible.find((wish) => wish.id === selectedId) ?? null;
  const visibleKey = visible.map((wish) => `${wish.id}:${wish.x}:${wish.y}:${wish.size}`).join("|");

  useEffect(() => {
    if (selectedId && !visible.some((wish) => wish.id === selectedId)) {
      setSelectedId(null);
    }
  }, [selectedId, visible]);

  useEffect(() => {
    if (!webglFailed) return;
    callbacks.current.onWebglUnavailable?.();
  }, [webglFailed]);

  // Create the renderer once. All interaction and animation is contained in this module.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!canUseWebGL()) {
      setWebglFailed(true);
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !mobile,
        powerPreference: "low-power",
        stencil: false,
        depth: true,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    if (!renderer.getContext()) {
      renderer.dispose();
      setWebglFailed(true);
      return;
    }

    const pixelRatioCap = mobile ? 1.25 : 1.5;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.className = "wu-canvas";
    renderer.domElement.setAttribute("aria-label", "Интерактивная трёхмерная карта желаний");
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2("#07060f", 0.016);

    const camera = new THREE.PerspectiveCamera(42, host.clientWidth / Math.max(1, host.clientHeight), 0.1, 120);
    camera.position.set(0, 0, 14);

    const world = new THREE.Group();
    scene.add(world);
    scene.add(new THREE.HemisphereLight("#c9b8ff", "#120c1c", 0.46));

    const keyLight = new THREE.DirectionalLight("#fff6ee", 1.85);
    keyLight.position.set(-5.5, 6.4, 7.2);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight("#b79cff", 0.85);
    rimLight.position.set(5.2, 0.8, -7.4);
    scene.add(rimLight);
    const fillLight = new THREE.DirectionalLight("#7f97ff", 0.42);
    fillLight.position.set(4.5, -3.2, 5);
    scene.add(fillLight);

    const starLayers: THREE.Points[] = [];
    let seed = 19;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const starLayout = mobile
      ? [
          { count: 70, radius: 16, size: 0.055, opacity: 0.9, spin: 0.00004 },
          { count: 110, radius: 26, size: 0.034, opacity: 0.55, spin: 0.00009 },
          { count: 80, radius: 38, size: 0.02, opacity: 0.32, spin: 0.00014 },
        ]
      : [
          { count: 120, radius: 18, size: 0.05, opacity: 0.85, spin: 0.00004 },
          { count: 180, radius: 28, size: 0.03, opacity: 0.5, spin: 0.00008 },
          { count: 140, radius: 40, size: 0.018, opacity: 0.28, spin: 0.00012 },
        ];
    for (const layer of starLayout) {
      const geometry = new THREE.BufferGeometry();
      const positions = new Float32Array(layer.count * 3);
      for (let i = 0; i < layer.count; i += 1) {
        const theta = random() * Math.PI * 2;
        const phi = Math.acos(2 * random() - 1);
        const radius = layer.radius * (0.84 + random() * 0.16);
        positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta) * 0.78;
        positions[i * 3 + 2] = radius * Math.cos(phi);
      }
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const material = new THREE.PointsMaterial({
        color: "#d9d0ff",
        size: layer.size,
        transparent: true,
        opacity: layer.opacity,
        depthWrite: false,
      });
      const points = new THREE.Points(geometry, material);
      points.userData.spin = layer.spin;
      scene.add(points);
      starLayers.push(points);
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const meshes = new Map<string, THREE.Mesh>();
    const api: SceneApi = {
      scene,
      camera,
      renderer,
      world,
      raycaster,
      pointer,
      meshes,
      links: null,
      frame: 0,
      running: false,
      target: new THREE.Vector3(),
      look: new THREE.Vector3(),
      cameraTarget: new THREE.Vector3(0, 0, 14),
      zoom: 14,
      focusId: null,
      focusMeasured: false,
      userNavigated: false,
      framed: false,
      drag: { active: false, x: 0, y: 0, moved: false, pointerId: null },
      reducedMotion,
      rebuildMeshes: () => undefined,
      fitOverview: () => undefined,
      focusOn: () => undefined,
      syncPhotos: () => undefined,
      setDistance: () => undefined,
      dispose: () => undefined,
    };

    const chromeBand = () => {
      const height = Math.max(1, host.clientHeight);
      const root = host.closest(".cosmic-universe");
      if (!root) return { top: height * 0.2, bottom: height * 0.18, height };
      const hostTop = host.getBoundingClientRect().top;
      const topNode = root.querySelector(".wu-search") ?? root.querySelector(".wu-toolbar");
      let top = height * 0.2;
      if (topNode) {
        const measured = topNode.getBoundingClientRect().bottom - hostTop;
        if (measured > 24) top = measured;
      }
      const dock = document.querySelector(".shell-map .dock");
      let bottom = height * 0.18;
      if (dock && dock.getClientRects().length > 0) {
        const measured = hostTop + height - dock.getBoundingClientRect().top;
        if (measured > 24) bottom = measured;
      }
      return { top, bottom, height };
    };

    const placeCamera = (look: THREE.Vector3, distance: number, snap: boolean) => {
      api.target.copy(look);
      api.zoom = distance;
      api.cameraTarget.set(look.x, look.y, look.z + distance);
      if (snap || api.reducedMotion || !api.framed) {
        api.look.copy(look);
        camera.position.copy(api.cameraTarget);
        camera.lookAt(api.look);
        api.framed = true;
      }
    };

    api.setDistance = (distance: number) => {
      const next = THREE.MathUtils.clamp(distance, MIN_DISTANCE, MAX_DISTANCE);
      const direction = new THREE.Vector3().subVectors(api.cameraTarget, api.target);
      if (direction.lengthSq() < 1e-6) direction.set(0, 0, 1);
      direction.normalize();
      api.zoom = next;
      api.cameraTarget.copy(api.target).addScaledVector(direction, next);
    };

    const facePhotoTowardCamera = (mesh: THREE.Mesh, viewAxis: THREE.Vector3) => {
      const localAxis = viewAxis.clone().applyQuaternion(world.getWorldQuaternion(new THREE.Quaternion()).invert());
      if (localAxis.lengthSq() < 1e-8) return;
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), localAxis.normalize());
    };

    const focusDistance = (radius: number) => {
      const band = chromeBand();
      let bottom = band.bottom;
      const detail = host.closest(".cosmic-universe")?.querySelector(".wu-detail");
      if (detail && detail.getClientRects().length > 0) {
        const measured = host.getBoundingClientRect().top + band.height - detail.getBoundingClientRect().top;
        if (measured > bottom) bottom = measured;
      } else {
        bottom = Math.max(bottom, band.height * 0.3);
      }
      const usable = THREE.MathUtils.clamp(1 - band.top / band.height - bottom / band.height, 0.42, 0.78);
      const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
      const distance = radius / (0.6 * usable * Math.tan(halfFov));
      return THREE.MathUtils.clamp(distance, Math.max(MIN_DISTANCE, radius * 2.4), 18);
    };

    api.fitOverview = (snap = false) => {
      for (const mesh of meshes.values()) mesh.quaternion.identity();
      world.rotation.set(0, 0, 0);
      world.updateWorldMatrix(true, false);
      const positions = createUniversePositions(meshStateRef.current.visible);
      const frame = getUniverseCameraFrame(positions, Math.max(camera.aspect, 0.34), 42);
      const { top, bottom, height } = chromeBand();
      const usable = THREE.MathUtils.clamp(1 - top / height - bottom / height, 0.48, 0.84);
      const distance = THREE.MathUtils.clamp(frame.distance / usable, 8.5, MAX_DISTANCE);
      const freeMid = (top + (height - bottom)) / 2;
      const yShift = ((freeMid - height / 2) / height) * 2 * distance * Math.tan(THREE.MathUtils.degToRad(21));
      const look = frame.target.clone();
      look.y += yShift;
      world.localToWorld(look);
      api.focusId = null;
      api.focusMeasured = false;
      placeCamera(look, distance, snap);
    };

    api.focusOn = (id: string) => {
      const mesh = meshes.get(id);
      if (!mesh) return;
      world.updateMatrixWorld(true);
      const planet = new THREE.Vector3();
      mesh.getWorldPosition(planet);
      const radius = universePlanetRadius((mesh.userData.size as UniverseWish["size"]) ?? "moon");
      const distance = focusDistance(radius);
      const direction = new THREE.Vector3();
      if (api.focusId === id) direction.subVectors(api.cameraTarget, api.target);
      if (direction.lengthSq() < 1e-6) {
        camera.getWorldDirection(direction).negate();
        direction.y += 0.08;
      }
      if (direction.lengthSq() < 1e-6) direction.set(0, 0, 1);
      direction.normalize();
      facePhotoTowardCamera(mesh, direction);
      const detail = host.closest(".cosmic-universe")?.querySelector(".wu-detail");
      api.focusMeasured = Boolean(detail && detail.getClientRects().length > 0);
      api.focusId = id;
      api.target.copy(planet);
      api.zoom = distance;
      api.cameraTarget.copy(planet).addScaledVector(direction, distance);
    };

    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
      renderer.setSize(width, height, false);
      if (api.focusId || api.userNavigated) return;
      api.fitOverview(false);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const clearLinks = () => {
      if (!api.links) return;
      world.remove(api.links);
      disposeConstellationLinks(api.links);
      api.links = null;
    };

    api.rebuildMeshes = () => {
      const state = meshStateRef.current;
      meshGeneration.current += 1;
      const positions = createUniversePositions(state.visible);
      const focusOffset = new THREE.Vector3().subVectors(api.cameraTarget, api.target);
      const preservedFocus = api.focusId;

      for (const mesh of meshes.values()) {
        world.remove(mesh);
        disposeObjectTree(mesh);
      }
      meshes.clear();
      clearLinks();

      const links = createConstellationLinks(state.visible, positions, state.mobile);
      world.add(links);
      api.links = links;

      state.visible.forEach((wish) => {
        const radius = universePlanetRadius(wish.size);
        const position = positions.get(wish.id);
        if (!position) return;
        const geometry = new THREE.SphereGeometry(radius, state.sphereWidthSegments, state.sphereHeightSegments);
        const material = new THREE.MeshStandardMaterial({
          color: FALLBACK_COLORS[wish.kind],
          roughness: 0.46,
          metalness: 0.14,
          emissive: FALLBACK_COLORS[wish.kind],
          emissiveIntensity: 0.2,
        });
        material.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <opaque_fragment>",
            "float wuRim = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.4);\noutgoingLight += vec3(0.62, 0.48, 0.96) * wuRim * 0.42;\n#include <opaque_fragment>",
          );
        };

        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.copy(position);
        mesh.userData.wishId = wish.id;
        mesh.userData.size = wish.size;

        const atmosphere = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 1.045, state.atmosphereWidthSegments, state.atmosphereHeightSegments),
          new THREE.MeshBasicMaterial({
            color: ATMOSPHERE_COLORS[wish.kind],
            transparent: true,
            opacity: 0.16,
            side: THREE.BackSide,
            depthWrite: false,
          }),
        );
        atmosphere.name = "wish-atmosphere";
        atmosphere.raycast = () => undefined;
        mesh.add(atmosphere);

        world.add(mesh);
        meshes.set(wish.id, mesh);
      });

      if (preservedFocus && meshes.has(preservedFocus) && focusOffset.lengthSq() > 1e-6) {
        const focused = meshes.get(preservedFocus)!;
        world.updateMatrixWorld(true);
        const planet = new THREE.Vector3();
        focused.getWorldPosition(planet);
        api.target.copy(planet);
        api.cameraTarget.copy(planet).add(focusOffset);
        facePhotoTowardCamera(focused, focusOffset.normalize());
      }
    };

    api.syncPhotos = () => {
      const state = meshStateRef.current;
      const generation = meshGeneration.current;
      const urls = new Map<string, string>();
      for (const wish of state.texturedWishes) {
        const url = state.textureUrls[wish.id];
        if (url) urls.set(wish.id, url);
      }

      for (const [id, mesh] of meshes) {
        const url = urls.get(id) ?? null;
        if (!url) {
          clearPhotoInset(mesh);
          delete mesh.userData.photoToken;
          continue;
        }
        const token = `${generation}:${url}`;
        if (mesh.userData.photoToken === token) continue;
        if (mesh.userData.photoUrl === url && mesh.getObjectByName("wish-photo-inset")) continue;
        mesh.userData.photoToken = token;
        const radius = universePlanetRadius((mesh.userData.size as UniverseWish["size"]) ?? "moon");
        void loadPlanetPhotoTexture(url, state.maxTextureSize).then((texture) => {
          if (mesh.userData.photoToken !== token || meshes.get(id) !== mesh || generation !== meshGeneration.current) {
            texture?.dispose();
            return;
          }
          clearPhotoInset(mesh);
          if (!texture) return;
          mesh.add(createPlanetPhotoPatch(radius, texture));
          mesh.userData.photoUrl = url;
        });
      }
    };

    const activePointers = new Map<number, { x: number; y: number }>();
    let lastPinchDistance = 0;
    let gestureMoved = false;

    const onPointerDown = (event: PointerEvent) => {
      event.preventDefault();
      activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try {
        renderer.domElement.setPointerCapture(event.pointerId);
      } catch {
        /* iOS may reject a second capture */
      }
      if (activePointers.size === 1) {
        api.drag = { active: true, x: event.clientX, y: event.clientY, moved: false, pointerId: event.pointerId };
        gestureMoved = false;
      } else if (activePointers.size === 2) {
        const points = [...activePointers.values()];
        lastPinchDistance = Math.hypot(points[0]!.x - points[1]!.x, points[0]!.y - points[1]!.y);
        gestureMoved = true;
        api.userNavigated = true;
        api.drag.active = false;
        api.drag.moved = true;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!activePointers.has(event.pointerId)) return;
      activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (activePointers.size >= 2) {
        const points = [...activePointers.values()].slice(0, 2);
        const distance = Math.hypot(points[0]!.x - points[1]!.x, points[0]!.y - points[1]!.y);
        if (lastPinchDistance > 0) api.setDistance(api.zoom / (distance / lastPinchDistance));
        lastPinchDistance = distance;
        gestureMoved = true;
        api.userNavigated = true;
        return;
      }
      if (!api.drag.active || api.drag.pointerId !== event.pointerId) return;
      const dx = event.clientX - api.drag.x;
      const dy = event.clientY - api.drag.y;
      if (Math.hypot(dx, dy) > 6) api.drag.moved = true;
      api.drag.x = event.clientX;
      api.drag.y = event.clientY;
      if (api.drag.moved) {
        gestureMoved = true;
        api.userNavigated = true;
        world.rotation.y += dx * 0.0045;
        world.rotation.x = THREE.MathUtils.clamp(world.rotation.x + dy * 0.0035, -0.75, 0.75);
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!activePointers.has(event.pointerId)) return;
      const wasMultiTouch = activePointers.size > 1;
      activePointers.delete(event.pointerId);
      if (activePointers.size > 0) {
        const remaining = [...activePointers.entries()][0];
        if (remaining) {
          api.drag = { active: true, x: remaining[1].x, y: remaining[1].y, moved: true, pointerId: remaining[0] };
        }
        lastPinchDistance = 0;
        gestureMoved = true;
        return;
      }
      const moved = gestureMoved || wasMultiTouch || api.drag.moved;
      api.drag.active = false;
      api.drag.pointerId = null;
      lastPinchDistance = 0;
      gestureMoved = false;
      if (moved) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects([...meshes.values()], false)[0];
      const id = hit?.object.userData.wishId as string | undefined;
      if (id) {
        if (selectedIdRef.current !== id || api.focusId !== id) {
          api.userNavigated = false;
          api.focusOn(id);
          setSelectedId(id);
        }
        return;
      }
      api.userNavigated = false;
      api.focusId = null;
      setSelectedId(null);
      api.fitOverview(false);
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      api.userNavigated = true;
      api.setDistance(api.zoom + event.deltaY * 0.012);
    };

    const render = () => {
      if (!api.running) return;
      api.frame = requestAnimationFrame(render);
      if (!api.reducedMotion) {
        for (const layer of starLayers) layer.rotation.y += layer.userData.spin as number;
      }
      const damp = api.reducedMotion ? 1 : 0.085;
      camera.position.lerp(api.cameraTarget, damp);
      api.look.lerp(api.target, damp);
      camera.lookAt(api.look);
      renderer.render(scene, camera);
    };

    const startLoop = () => {
      if (api.running) return;
      api.running = true;
      api.frame = requestAnimationFrame(render);
    };

    const stopLoop = () => {
      api.running = false;
      cancelAnimationFrame(api.frame);
      api.frame = 0;
    };

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    renderer.domElement.style.touchAction = "none";
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("visibilitychange", onVisibility);
    window.visualViewport?.addEventListener("resize", resize);

    api.dispose = () => {
      stopLoop();
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      document.removeEventListener("visibilitychange", onVisibility);
      window.visualViewport?.removeEventListener("resize", resize);
      for (const mesh of meshes.values()) disposeObjectTree(mesh);
      meshes.clear();
      clearLinks();
      for (const layer of starLayers) {
        layer.geometry.dispose();
        const material = layer.material;
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material.dispose();
        scene.remove(layer);
      }
      try {
        renderer.forceContextLoss();
      } catch {
        /* The context may already be gone on a fast remount. */
      }
      renderer.dispose();
      renderer.domElement.remove();
    };

    sceneApi.current = api;
    let cancelled = false;
    resize();
    if (!document.hidden) startLoop();
    requestAnimationFrame(() => {
      if (cancelled) return;
      resize();
      if (!document.hidden) startLoop();
    });

    return () => {
      cancelled = true;
      api.dispose();
      sceneApi.current = null;
    };
  }, [mobile]);

  useEffect(() => {
    const api = sceneApi.current;
    if (!api) return;
    api.rebuildMeshes();
    api.syncPhotos();
  }, [visibleKey]);

  useEffect(() => {
    sceneApi.current?.syncPhotos();
  }, [textureUrls, texturedWishes]);

  useEffect(() => {
    const api = sceneApi.current;
    if (!api) return;
    const stillVisible = Boolean(selectedId && visible.some((wish) => wish.id === selectedId));
    if (stillVisible && selectedId && api.meshes.has(selectedId)) {
      if (api.focusId !== selectedId || (!api.userNavigated && !api.focusMeasured)) api.focusOn(selectedId);
      overviewKeyRef.current = visibleKey;
      return;
    }
    if (stillVisible) return;
    if (overviewKeyRef.current === visibleKey && !api.focusId && !selectedId) return;
    api.focusId = null;
    api.userNavigated = false;
    api.fitOverview(false);
    overviewKeyRef.current = visibleKey;
  }, [visibleKey, selectedId, visible]);

  useEffect(() => {
    const api = sceneApi.current;
    if (!api || api.userNavigated || api.focusId) return;
    api.fitOverview(false);
  }, [searchOpen]);

  const zoomBy = (factor: number) => {
    const api = sceneApi.current;
    if (!api) return;
    api.userNavigated = true;
    api.setDistance(api.zoom / factor);
  };

  const resetView = () => {
    const api = sceneApi.current;
    if (!api) return;
    api.userNavigated = false;
    api.focusId = null;
    setSelectedId(null);
    api.fitOverview(false);
  };

  const openSelected = () => {
    if (selected) callbacks.current.onOpenWish(selected);
  };

  return (
    <main className={`cosmic-universe ${selected ? "is-selected" : ""} ${className}`.trim()}>
      <div className="wu-backdrop" aria-hidden="true">
        <div className="wu-nebula wu-nebula--one" />
        <div className="wu-nebula wu-nebula--two" />
        <div className="wu-nebula wu-nebula--three" />
      </div>

      <header className="wu-header">
        <div className="wu-heading">
          <span className="wu-heading__spark">✦</span>
          <div>
            <strong>{subtitle}</strong>
            <small>
              {wishes.length
                ? `${wishes.length} ${wishes.length === 1 ? "желание" : "желаний"} во вселенной`
                : "Пространство твоих желаний"}
            </small>
          </div>
        </div>
        <button className="wu-icon-button" type="button" aria-label="Сбросить вид карты" onClick={resetView}>
          <SlidersHorizontal />
        </button>
      </header>

      <div className="wu-toolbar">
        <div className="wu-filters" role="group" aria-label="Фильтр желаний">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={filter === item.id ? "is-active" : ""}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          className={`wu-icon-button wu-search-toggle ${searchOpen ? "is-active" : ""}`}
          type="button"
          aria-label="Поиск"
          onClick={() => setSearchOpen((value) => !value)}
        >
          {searchOpen ? <X /> : <Search />}
        </button>
      </div>

      {searchOpen && (
        <label className="wu-search">
          <Search />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Найти желание..."
            autoFocus
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} aria-label="Очистить поиск">
              <X />
            </button>
          )}
        </label>
      )}

      <div className="wu-scene" ref={hostRef}>
        {webglFailed && (
          <div className="wu-fallback">
            <strong>3D-карта недоступна на этом устройстве</strong>
            <span>Переключаем на классическую карту желаний…</span>
            {onWebglUnavailable && (
              <button type="button" className="wu-fallback__button" onClick={onWebglUnavailable}>
                Открыть обычную карту
              </button>
            )}
          </div>
        )}
        {!wishes.length && !webglFailed && (
          <div className="wu-empty">
            <div className="wu-empty__core">
              <span>✦</span>
            </div>
            <strong>Твоя вселенная начинается здесь</strong>
            <p>Добавь первое желание — и оно станет новой планетой.</p>
            {showAdd && (
              <button type="button" onClick={onAddWish}>
                ＋ Добавить желание
              </button>
            )}
          </div>
        )}
        {!!wishes.length && !visible.length && !webglFailed && (
          <div className="wu-no-results">Ничего не найдено. Измени фильтр или поисковый запрос.</div>
        )}
        {texturedWishes.map((wish) => (
          <TextureBridge key={wish.id} wish={wish} onResolved={resolveTexture} />
        ))}
      </div>

      {!webglFailed && (
        <div className="wu-scene-tools">
          <button className="wu-round-control" type="button" aria-label="Уменьшить" onClick={() => zoomBy(0.88)}>
            <ZoomOut />
          </button>
          <button className="wu-round-control" type="button" aria-label="Увеличить" onClick={() => zoomBy(1.12)}>
            <ZoomIn />
          </button>
          <button className="wu-round-control" type="button" aria-label="Вернуться к обзору" onClick={resetView}>
            <Compass />
          </button>
        </div>
      )}

      {selected && !webglFailed && (
        <section className="wu-detail" aria-label={`Желание ${selected.title}`}>
          <div className="wu-detail__handle" />
          <button
            className="wu-detail__close"
            type="button"
            onClick={() => {
              setSelectedId(null);
              resetView();
            }}
            aria-label="Закрыть"
          >
            <X />
          </button>
          <div className="wu-detail__top">
            <span className="wu-detail__kind">
              <KindIcon kind={selected.kind} />
            </span>
            <div className="wu-detail__title">
              <strong>{selected.title}</strong>
              <small>
                {kindLabel(selected.kind)}
                {selected.subtitle ? ` · ${selected.subtitle}` : ""}
              </small>
            </div>
          </div>
          {selected.price != null && (
            <div className="wu-detail__budget">
              <span>Стоимость</span>
              <strong>{money(selected.price, selected.currency)}</strong>
            </div>
          )}
          {selected.savingsEnabled && selected.targetAmount && selected.targetAmount > 0 && (
            <div className="wu-detail__saving">
              <div>
                <span>Накоплено</span>
                <strong>
                  {Math.min(100, Math.round(((selected.savedAmount || 0) / selected.targetAmount) * 100))}%
                </strong>
              </div>
              <div className="wu-detail__progress">
                <i style={{ width: `${Math.min(100, ((selected.savedAmount || 0) / selected.targetAmount) * 100)}%` }} />
              </div>
              <small>
                {money(selected.savedAmount || 0, selected.currency)} из {money(selected.targetAmount, selected.currency)}
              </small>
            </div>
          )}
          {selected.deadline && (
            <div className="wu-detail__deadline">
              <CalendarDays />{" "}
              {new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" }).format(new Date(selected.deadline))}
            </div>
          )}
          <button className="wu-open-button" type="button" onClick={openSelected}>
            Открыть желание <ArrowUpRight />
          </button>
        </section>
      )}

      {showAdd && !webglFailed && (
        <button className="wu-add-button" type="button" onClick={onAddWish} aria-label="Добавить желание">
          ＋
        </button>
      )}
    </main>
  );
}

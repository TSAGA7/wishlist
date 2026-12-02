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
  frame: number;
  running: boolean;
  target: THREE.Vector3;
  cameraTarget: THREE.Vector3;
  zoom: number;
  drag: { active: boolean; x: number; y: number; moved: boolean; pointerId: number | null };
  reducedMotion: boolean;
  rebuildMeshes: () => void;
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

function hash(value: string): number {
  let result = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function positionFor(wish: UniverseWish, index: number): THREE.Vector3 {
  const x = ((wish.x - 50) / 50) * 5.5;
  const y = ((50 - wish.y) / 50) * 4.1;
  // Depth is deterministic and derived at render time; it is deliberately not persisted.
  const z = ((hash(wish.id) % 1000) / 1000 - 0.5) * 3.2 + (index % 3) * 0.12;
  return new THREE.Vector3(x, y, z);
}

function radiusFor(size: UniverseWish["size"]): number {
  if (size === "hero") return 0.92;
  if (size === "satellite") return 0.65;
  return 0.43;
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

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      const typed = material as THREE.MeshStandardMaterial;
      typed.map?.dispose();
      typed.emissiveMap?.dispose();
      typed.normalMap?.dispose();
      typed.roughnessMap?.dispose();
      typed.metalnessMap?.dispose();
      typed.alphaMap?.dispose();
      material.dispose();
    }
  });
}

function downscaleTextureSource(url: string, maxSize: number): Promise<HTMLCanvasElement | HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = "async";
    if (!url.startsWith("blob:") && !url.startsWith("data:")) {
      image.crossOrigin = "anonymous";
    }
    image.onload = () => {
      const longest = Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height);
      if (!longest || longest <= maxSize) {
        resolve(image);
        return;
      }
      const scale = maxSize / longest;
      const width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
      const height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) {
        resolve(image);
        return;
      }
      try {
        context.drawImage(image, 0, 0, width, height);
        resolve(canvas);
      } catch {
        resolve(image);
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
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
  const starCount = mobile ? 700 : 1400;

  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [textureUrls, setTextureUrls] = useState<TextureMap>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
    scene.fog = new THREE.FogExp2("#090817", 0.012);

    const camera = new THREE.PerspectiveCamera(42, host.clientWidth / Math.max(1, host.clientHeight), 0.1, 100);
    camera.position.set(0, 0, 15);

    const world = new THREE.Group();
    scene.add(world);
    scene.add(new THREE.AmbientLight("#a99bdc", 1.2));

    const keyLight = new THREE.PointLight("#d7b4ff", 95, 34, 1.8);
    keyLight.position.set(-5, 6, 9);
    scene.add(keyLight);
    const fillLight = new THREE.PointLight("#6b91ff", 54, 30, 2);
    fillLight.position.set(6, -4, 4);
    scene.add(fillLight);

    const starGeometry = new THREE.BufferGeometry();
    const starPositions = new Float32Array(starCount * 3);
    let seed = 19;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < starCount; i += 1) {
      starPositions[i * 3] = (random() - 0.5) * 55;
      starPositions[i * 3 + 1] = (random() - 0.5) * 38;
      starPositions[i * 3 + 2] = (random() - 0.5) * 35 - 4;
    }
    starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const starMaterial = new THREE.PointsMaterial({
      color: "#cfc3ff",
      size: mobile ? 0.04 : 0.045,
      transparent: true,
      opacity: 0.76,
    });
    const stars = new THREE.Points(starGeometry, starMaterial);
    scene.add(stars);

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
      frame: 0,
      running: false,
      target: new THREE.Vector3(),
      cameraTarget: new THREE.Vector3(0, 0, 15),
      zoom: 15,
      drag: { active: false, x: 0, y: 0, moved: false, pointerId: null },
      reducedMotion,
      rebuildMeshes: () => undefined,
      dispose: () => undefined,
    };

    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    api.rebuildMeshes = () => {
      const state = meshStateRef.current;
      const generation = ++meshGeneration.current;
      const texturedIds = new Set(state.texturedWishes.map((wish) => wish.id));

      for (const mesh of meshes.values()) {
        world.remove(mesh);
        disposeObjectTree(mesh);
      }
      meshes.clear();

      state.visible.forEach((wish, index) => {
        const radius = radiusFor(wish.size);
        const geometry = new THREE.SphereGeometry(radius, state.sphereWidthSegments, state.sphereHeightSegments);
        const imageUrl = texturedIds.has(wish.id) ? state.textureUrls[wish.id] : null;
        const material = new THREE.MeshStandardMaterial({
          color: imageUrl ? "#ffffff" : FALLBACK_COLORS[wish.kind],
          roughness: 0.78,
          metalness: 0.04,
        });

        if (imageUrl) {
          void downscaleTextureSource(imageUrl, state.maxTextureSize).then((source) => {
            if (generation !== meshGeneration.current) return;
            if (!meshes.has(wish.id)) return;
            if (!source) {
              material.color.set(FALLBACK_COLORS[wish.kind]);
              material.needsUpdate = true;
              return;
            }
            const texture = new THREE.Texture(source);
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.needsUpdate = true;
            texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
            if (state.mobile) {
              texture.minFilter = THREE.LinearFilter;
              texture.generateMipmaps = false;
            }
            if (generation !== meshGeneration.current || !meshes.has(wish.id)) {
              texture.dispose();
              return;
            }
            material.map?.dispose();
            material.map = texture;
            material.color.set("#ffffff");
            material.needsUpdate = true;
          });
        }

        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.copy(positionFor(wish, index));
        mesh.userData.wishId = wish.id;
        mesh.rotation.set((index % 5) * 0.12, (index % 7) * 0.18, 0);

        const atmosphere = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 1.09, state.atmosphereWidthSegments, state.atmosphereHeightSegments),
          new THREE.MeshBasicMaterial({
            color: wish.priority === "critical" ? "#ffb5df" : "#a98bff",
            transparent: true,
            opacity: wish.priority === "critical" ? 0.18 : 0.1,
            side: THREE.BackSide,
            depthWrite: false,
          }),
        );
        mesh.add(atmosphere);

        if (wish.priority === "high" || wish.priority === "critical") {
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(radius * 1.34, 0.018, state.mobile ? 6 : 8, state.mobile ? 64 : 96),
            new THREE.MeshBasicMaterial({
              color: wish.priority === "critical" ? "#ffd0e8" : "#bba2ff",
              transparent: true,
              opacity: 0.76,
            }),
          );
          ring.rotation.x = Math.PI * 0.43;
          ring.rotation.y = Math.PI * 0.12;
          mesh.add(ring);
        }

        world.add(mesh);
        meshes.set(wish.id, mesh);
      });
    };

    const activePointers = new Map<number, { x: number; y: number }>();
    let lastPinchDistance = 0;
    let gestureMoved = false;

    const onPointerDown = (event: PointerEvent) => {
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
        if (lastPinchDistance > 0) {
          const factor = distance / lastPinchDistance;
          api.zoom = THREE.MathUtils.clamp(api.zoom / factor, 7.5, 23);
          api.cameraTarget.set(api.target.x, api.target.y, api.zoom);
        }
        lastPinchDistance = distance;
        gestureMoved = true;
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
        const mesh = meshes.get(id);
        if (mesh) {
          api.target.copy(mesh.position);
          api.cameraTarget.set(mesh.position.x, mesh.position.y, mesh.position.z + 3.1);
          setSelectedId(id);
        }
      } else {
        setSelectedId(null);
        api.target.set(0, 0, 0);
        api.cameraTarget.set(0, 0, 15);
        api.zoom = 15;
      }
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      api.zoom = THREE.MathUtils.clamp(api.zoom + event.deltaY * 0.012, 7.5, 23);
      api.cameraTarget.z = api.zoom;
    };

    const render = () => {
      if (!api.running) return;
      api.frame = requestAnimationFrame(render);
      if (!api.reducedMotion) {
        world.rotation.y += 0.00028;
        world.rotation.z = Math.sin(performance.now() * 0.00008) * 0.018;
      }
      camera.position.lerp(api.cameraTarget, 0.035);
      camera.lookAt(api.target);
      if (api.cameraTarget.z > 8) camera.position.z += (api.zoom - camera.position.z) * 0.025;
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

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("visibilitychange", onVisibility);

    api.dispose = () => {
      stopLoop();
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const mesh of meshes.values()) disposeObjectTree(mesh);
      meshes.clear();
      starGeometry.dispose();
      starMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };

    sceneApi.current = api;
    let cancelled = false;
    resize();
    api.rebuildMeshes();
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
  }, [mobile, starCount]);

  // Rebuild planets when the filtered wish list or resolved image URLs change.
  useEffect(() => {
    sceneApi.current?.rebuildMeshes();
  }, [visible, textureUrls, texturedWishes]);

  const zoomBy = (factor: number) => {
    const api = sceneApi.current;
    if (!api) return;
    api.zoom = THREE.MathUtils.clamp(api.zoom / factor, 7.5, 23);
    api.cameraTarget.set(api.target.x, api.target.y, api.zoom);
    if (!selectedId) api.target.set(0, 0, 0);
  };

  const resetView = () => {
    const api = sceneApi.current;
    if (!api) return;
    setSelectedId(null);
    api.target.set(0, 0, 0);
    api.cameraTarget.set(0, 0, 15);
    api.zoom = 15;
    api.world.rotation.set(0, 0, 0);
  };

  const openSelected = () => {
    if (selected) callbacks.current.onOpenWish(selected);
  };

  return (
    <main className={`cosmic-universe ${className}`.trim()}>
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

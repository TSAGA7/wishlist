import { useMemo, useRef, useEffect, useState, type CSSProperties } from "react";
import { useWishImage } from "@/features/wishes/use-wish-image";
import {
  Compass,
  MapPin,
  Plane,
  Plus,
  Search,
  ShoppingBag,
  UtensilsCrossed,
  CalendarDays,
  X,
} from "lucide-react";
import { useMapViewport } from "@/features/cosmic/use-map-viewport";
import { mulberry32 } from "@/lib/prng";
import type { WishKind } from "@/types/wishlist";
import "./cosmic-wishlist.css";

export type CosmicWish = {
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

export type CosmicWishlistProps = {
  wishes: CosmicWish[];
  onOpenWish: (wish: CosmicWish) => void;
  onAddWish: () => void;
  onRetryImage?: (wish: CosmicWish) => void;
  subtitle?: string;
  className?: string;
  showAdd?: boolean;
};

type Filter = "all" | "purchases" | "trips" | "venues" | "places" | "events";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "purchases", label: "Покупки" },
  { id: "trips", label: "Поездки" },
  { id: "venues", label: "Заведения" },
  { id: "places", label: "Места" },
  { id: "events", label: "События" },
];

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

/** Nearby wishes only. A long line across the whole map reads as a web, not a constellation. */
function constellation(wishes: CosmicWish[]): Array<[string, string, number, number, number, number]> {
  if (wishes.length < 2) return [];
  const byId = new Map(wishes.map((wish) => [wish.id, wish]));
  const remaining = new Set(wishes.slice(1).map((wish) => wish.id));
  const connected = new Set<string>([wishes[0]!.id]);
  const lines: Array<[string, string, number, number, number, number]> = [];

  while (remaining.size) {
    let best: { from: string; to: string; distance: number } | null = null;
    for (const fromId of connected) {
      const from = byId.get(fromId);
      if (!from) continue;
      for (const toId of remaining) {
        const to = byId.get(toId);
        if (!to) continue;
        const distance = Math.hypot(from.x - to.x, (from.y - to.y) * 0.86);
        if (!best || distance < best.distance) best = { from: fromId, to: toId, distance };
      }
    }
    if (!best || best.distance > 34) {
      const next = remaining.values().next().value;
      if (!next) break;
      connected.add(next);
      remaining.delete(next);
      continue;
    }
    const from = byId.get(best.from)!;
    const to = byId.get(best.to)!;
    lines.push([best.from, best.to, from.x, from.y, to.x, to.y]);
    connected.add(best.to);
    remaining.delete(best.to);
  }
  return lines;
}

function Sky() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const parent = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !parent || !ctx) return;

    const draw = () => {
      const rect = parent.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const rnd = mulberry32(0xc05a1c);
      const count = Math.min(150, Math.round((width * height) / 11000));
      for (let index = 0; index < count; index += 1) {
        const x = rnd() * width;
        const y = rnd() * height;
        const rare = rnd() < 0.07;
        const radius = rare ? 1.15 + rnd() * 0.45 : 0.35 + rnd() * 0.55;
        ctx.fillStyle = `rgba(255,255,255,${rare ? 0.7 : 0.16 + rnd() * 0.38})`;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, []);

  return <canvas ref={ref} className="cw-sky" aria-hidden="true" />;
}

function WishNode({
  wish,
  index,
  onOpen,
  onRetry,
}: {
  wish: CosmicWish;
  index: number;
  onOpen: (wish: CosmicWish) => void;
  onRetry?: (wish: CosmicWish) => void;
}) {
  const source = wish.image?.trim() ? wish.image.trim() : "";
  const image = useWishImage(source || null);
  const price = money(wish.price, wish.currency);

  return (
    <div
      role="button"
      tabIndex={0}
      className={`cw-node cw-node--${wish.size}`}
      style={{ left: `${wish.x}%`, top: `${wish.y}%` }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => onOpen(wish)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(wish);
        }
      }}
      aria-label={`Открыть желание: ${wish.title}`}
    >
      <div className={`cw-node__photo ${image.url && image.phase !== "error" ? "" : "is-placeholder"}`}>
        {image.url && image.phase !== "error" ? (
          <img
            key={image.attempt}
            src={image.url}
            alt=""
            draggable={false}
            loading={index > 6 ? "lazy" : "eager"}
            onLoad={image.onLoad}
            onError={image.onError}
          />
        ) : (
          <span className="cw-placeholder">
            <KindIcon kind={wish.kind} />
          </span>
        )}
        {image.url && image.phase !== "error" ? (
          <span className="cw-node__badge" aria-hidden="true">
            <KindIcon kind={wish.kind} />
          </span>
        ) : null}
        {image.phase === "loading" ? <span className="cw-spinner" aria-hidden="true" /> : null}
        {image.phase === "error" ? (
          <button
            type="button"
            className="cw-retry"
            aria-label="Повторить загрузку изображения"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              image.retry();
              onRetry?.(wish);
            }}
          >
            ↻
          </button>
        ) : null}
      </div>
      <strong>{wish.title}</strong>
      {price ? <b>{price}</b> : null}
    </div>
  );
}

/** Flat map of wishes in a quiet universe. The app dock stays outside this component. */
export default function CosmicWishlist({
  wishes,
  onOpenWish,
  onAddWish,
  onRetryImage,
  subtitle = "Моя вселенная",
  className = "",
  showAdd = true,
}: CosmicWishlistProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);
  const { view, onPointerDown, onPointerMove, onPointerUp, zoomBy, resetView, wasDrag } = useMapViewport(stageRef);

  const visible = useMemo(() => {
    let list = wishes;
    if (filter === "purchases") list = list.filter((wish) => wish.kind === "purchase");
    if (filter === "trips") list = list.filter((wish) => wish.kind === "trip");
    if (filter === "venues") list = list.filter((wish) => wish.kind === "venue");
    if (filter === "places") list = list.filter((wish) => wish.kind === "place");
    if (filter === "events") list = list.filter((wish) => wish.kind === "event");
    const query = search.trim().toLocaleLowerCase("ru");
    return query ? list.filter((wish) => `${wish.title} ${wish.subtitle || ""}`.toLocaleLowerCase("ru").includes(query)) : list;
  }, [wishes, filter, search]);

  const links = useMemo(() => constellation(visible), [visible]);

  const worldStyle: CSSProperties = {
    transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
  };

  const count = visible.length;

  return (
    <main className={`cosmic-wishlist ${searchOpen ? "has-search" : ""} ${className}`.trim()}>
      <Sky />
      <header className="cw-header">
        <div className="cw-brand">
          <span className="cw-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32">
              <circle cx="16" cy="15" r="1.6" />
              <circle cx="23.5" cy="10" r="1" />
              <circle cx="9" cy="11.5" r="0.9" />
              <circle cx="20" cy="21.5" r="0.8" />
              <path d="M8 22.5c4.2-3.4 8.2-3.2 12.2.2" />
            </svg>
          </span>
          <span>
            <strong>{subtitle}</strong>
            <small>
              {count} {count === 1 ? "желание" : count < 5 ? "желания" : "желаний"}
            </small>
          </span>
        </div>
        <div className="cw-actions">
          <button type="button" aria-label="Поиск" aria-pressed={searchOpen} onClick={() => setSearchOpen((open) => !open)}>
            <Search />
          </button>
        </div>
      </header>
      <nav className="cw-filters" aria-label="Фильтры карты">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={filter === item.id ? "active" : ""}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      {searchOpen ? (
        <div className="cw-search">
          <Search />
          <input
            autoFocus
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Найти желание..."
            aria-label="Найти желание"
          />
          {search ? (
            <button type="button" aria-label="Очистить" onClick={() => setSearch("")}>
              <X />
            </button>
          ) : null}
        </div>
      ) : null}
      <div
        ref={stageRef}
        className="cw-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="cw-world" style={worldStyle}>
          <svg className="cw-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {links.map(([from, to, x1, y1, x2, y2]) => (
              <line key={`${from}-${to}`} x1={x1} y1={y1} x2={x2} y2={y2} />
            ))}
          </svg>
          {visible.map((wish, index) => (
            <WishNode
              key={wish.id}
              wish={wish}
              index={index}
              onOpen={(item) => {
                if (wasDrag()) return;
                onOpenWish(item);
              }}
              onRetry={onRetryImage}
            />
          ))}
        </div>
        {!visible.length ? (
          <div className="cw-empty">
            <strong>Здесь пока тихо</strong>
            <small>Добавь желание — и оно появится на карте</small>
          </div>
        ) : null}
      </div>
      <div className="cw-tools">
        <div className="cw-zoom">
          <button type="button" onClick={() => zoomBy(0.9)} aria-label="Уменьшить">
            −
          </button>
          <button type="button" onClick={() => zoomBy(1.1)} aria-label="Увеличить">
            +
          </button>
          <button type="button" onClick={resetView} aria-label="Сбросить масштаб">
            <Compass />
          </button>
        </div>
        {showAdd ? (
          <button type="button" className="cw-add" onClick={onAddWish} aria-label="Добавить желание">
            <Plus />
          </button>
        ) : null}
      </div>
    </main>
  );
}

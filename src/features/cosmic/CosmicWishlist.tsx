import { useMemo, useRef, useState, type CSSProperties } from "react";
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

function WishCard({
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

  return (
    <div
      role="button"
      tabIndex={0}
      className="cw-card"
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
      <div className={`cw-card__media ${image.url && image.phase !== "error" ? "" : "is-placeholder"}`}>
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
      <div className="cw-card__body">
        <strong>{wish.title}</strong>
        {wish.price != null ? <b>{money(wish.price, wish.currency)}</b> : null}
      </div>
    </div>
  );
}

/** Minimal map of wishes. The app dock stays outside this component. */
export default function CosmicWishlist({
  wishes,
  onOpenWish,
  onAddWish,
  onRetryImage,
  subtitle = "Моя карта",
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

  const worldStyle: CSSProperties = {
    transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
  };

  const count = visible.length;

  return (
    <main className={`cosmic-wishlist ${searchOpen ? "has-search" : ""} ${className}`.trim()}>
      <header className="cw-header">
        <div className="cw-brand">
          <span>
            <strong>{subtitle}</strong>
            <small>{count} {count === 1 ? "желание" : count < 5 ? "желания" : "желаний"}</small>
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
          {visible.map((wish, index) => (
            <WishCard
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

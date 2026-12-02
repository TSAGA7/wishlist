import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Bell, Bookmark, CheckSquare, ListChecks, Menu, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { useDismissable } from "@/hooks/use-dismissable";
import { CoverImage } from "@/components/cover-image";
import { WishCard } from "@/features/wishes/wish-card";
import { loadChecklists, saveChecklistHomeOrders } from "@/database/wishlist-db";
import { filterMatchesKind } from "@/lib/kinds";
import { formatMoney, type Currency } from "@/lib/money";
import type { Checklist, ChecklistItem, HomeFilter, Wish } from "@/types/wishlist";

export function HomeScreen({
  name,
  wishes,
  query,
  filter,
  selectMode,
  selectedIds,
  onQuery,
  onFilter,
  onOpen,
  onEdit,
  onComplete,
  onArchive,
  onDelete,
  onReorder,
  onOpenChecklist,
  onRename,
  onAdd,
  onSelectMode,
  onToggleSelect,
  onSelectAll,
  onClearSelection,
  onBulkComplete,
  onBulkArchive,
  onBulkDelete,
}: {
  name: string;
  wishes: Wish[];
  query: string;
  filter: HomeFilter;
  selectMode: boolean;
  selectedIds: Set<string>;
  onQuery: (value: string) => void;
  onFilter: (value: HomeFilter) => void;
  onOpen: (wish: Wish) => void;
  onEdit: (wish: Wish) => void;
  onComplete: (wish: Wish) => void;
  onArchive: (wish: Wish) => void;
  onDelete: (wish: Wish) => void;
  onReorder: (pairs: { id: string; order: number }[]) => void;
  onOpenChecklist: (id: string) => void;
  onRename: (name: string) => void;
  onAdd: () => void;
  onSelectMode: (value: boolean) => void;
  onToggleSelect: (wish: Wish) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onBulkComplete: () => void;
  onBulkArchive: () => void;
  onBulkDelete: () => void;
}) {
  const [bell, setBell] = useState(false);
  const [sortMode, setSortMode] = useState(false);
  const [lists, setLists] = useState<Checklist[]>([]);
  const [listItems, setListItems] = useState<ChecklistItem[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(name);
  useEffect(() => {
    void loadChecklists()
      .then((data) => {
        setLists(data.lists);
        setListItems(data.items);
      })
      .catch(() => undefined);
  }, []);

  const bellTrigger = useRef<HTMLButtonElement>(null);
  const bellRef = useDismissable(bell, () => setBell(false), bellTrigger);
  const needle = query.trim().toLowerCase();

  const active = wishes.filter((w) => !w.archived);
  const counts = useMemo(
    () => ({
      all: active.length,
      purchases: active.filter((w) => w.kind === "purchase").length,
      trips: active.filter((w) => w.kind === "trip").length,
      venues: active.filter((w) => w.kind === "venue").length,
      places: active.filter((w) => w.kind === "place").length,
      events: active.filter((w) => w.kind === "event").length,
    }),
    [active],
  );

  const homeItems = useMemo(() => {
    const pool = active.filter((wish) => filterMatchesKind(filter, wish.kind));
    const filtered = needle
      ? pool.filter((wish) => `${wish.title}\n${wish.note}\n${wish.url}\n${wish.location}`.toLowerCase().includes(needle))
      : pool;
    return [...filtered].sort((a, b) => a.order - b.order || b.createdAt - a.createdAt);
  }, [active, filter, needle]);

  const totals = useMemo(() => sumByCurrency(homeItems), [homeItems]);

  return (
    <>
      <header className="mobile-only topbar">
        {selectMode ? (
          <>
            <button type="button" className="text-sm font-semibold" onClick={() => onSelectMode(false)}>
              Отмена
            </button>
            <div className="brand-copy">
              <strong>Выбрано: {selectedIds.size}</strong>
            </div>
            <button type="button" className="text-sm" onClick={selectedIds.size ? onClearSelection : onSelectAll}>
              {selectedIds.size ? "Снять" : "Все"}
            </button>
          </>
        ) : (
          <>
            <span className="brand-mark" aria-hidden="true">
              <Bookmark className="size-5" />
            </span>
            <div className="brand-copy">
              <strong>Wishlist</strong>
            </div>
            <div className="relative">
              <button ref={bellTrigger} type="button" className="icon-btn" aria-label="Уведомления" aria-expanded={bell} onClick={() => setBell((open) => !open)}>
                <Bell className="size-5" />
              </button>
              {bell ? (
                <div ref={bellRef as React.RefObject<HTMLDivElement>} className="glass menu-pop">
                  <p className="px-3 py-3 text-sm text-muted">Пока без уведомлений</p>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              className={`icon-btn ${sortMode ? "is-on" : ""}`}
              aria-label="Настройка"
              aria-pressed={sortMode}
              onClick={() => {
                if (!sortMode) {
                  onFilter("all");
                  onQuery("");
                }
                setSortMode((on) => !on);
              }}
            >
              <SlidersHorizontal className="size-5" />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Множественный выбор"
              onClick={() => {
                setSortMode(false);
                onSelectMode(true);
              }}
            >
              <CheckSquare className="size-5" />
            </button>
          </>
        )}
      </header>

      <div className="desktop-toolbar">
        <h1>{name}</h1>
        <label className="search glass">
          <Search className="size-4 shrink-0 opacity-70" />
          <input value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Поиск по хотелкам..." aria-label="Поиск" />
          {query ? (
            <button type="button" className="field-clear static" aria-label="Очистить" onClick={() => onQuery("")}>
              <X className="size-4" />
            </button>
          ) : null}
        </label>
        <button type="button" className="add-desktop" onClick={onAdd}>
          <Plus className="size-4" /> Добавить
        </button>
      </div>

      {!selectMode ? (
        <section className="hero">
          {editingName ? (
            <input
              autoFocus
              value={nameDraft}
              maxLength={40}
              aria-label="Название списка"
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => {
                onRename(nameDraft);
                setEditingName(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  onRename(nameDraft);
                  setEditingName(false);
                }
              }}
              className="field"
            />
          ) : (
            <button
              type="button"
              className="text-left"
              onClick={() => {
                setNameDraft(name);
                setEditingName(true);
              }}
            >
              <p>{name}</p>
            </button>
          )}
          <div className="hero-sum">{totals[0] ? formatMoney(totals[0].sum, totals[0].currency) : formatMoney(0, "RUB")}</div>
          <div className="hero-meta">{homeItems.length} объектов</div>
          <div className="bars" data-idle={homeItems.every((w) => w.price == null) ? "true" : "false"} aria-hidden="true">
            {spark(homeItems).map((height, index) => (
              <span key={index} style={{ height: `${height}%` }} />
            ))}
          </div>
        </section>
      ) : null}

      <div className="pills-row">
        <div className="pills" role="tablist">
          <FilterPill pressed={filter === "all"} onClick={() => onFilter("all")} label={`Все ${counts.all}`} />
          <FilterPill pressed={filter === "purchases"} onClick={() => onFilter("purchases")} label={`Покупки ${counts.purchases}`} />
          <FilterPill pressed={filter === "trips"} onClick={() => onFilter("trips")} label={`Поездки ${counts.trips}`} />
          <FilterPill pressed={filter === "venues"} onClick={() => onFilter("venues")} label={`Заведения ${counts.venues}`} />
          <FilterPill pressed={filter === "places"} onClick={() => onFilter("places")} label={`Места ${counts.places}`} />
          <FilterPill pressed={filter === "events"} onClick={() => onFilter("events")} label={`События ${counts.events}`} />
        </div>
        {!selectMode ? (
          <button
            type="button"
            className="icon-btn pills-search"
            aria-label="Поиск"
            aria-pressed={searchOpen}
            onClick={() => setSearchOpen((open) => !open)}
          >
            <Search className="size-5" />
          </button>
        ) : null}
      </div>

      {searchOpen && !selectMode ? (
        <label className="search glass search-reveal">
          <Search className="size-4 shrink-0 opacity-70" />
          <input
            autoFocus
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Поиск по хотелкам..."
            aria-label="Поиск"
          />
          {query ? (
            <button type="button" className="field-clear static" aria-label="Очистить" onClick={() => onQuery("")}>
              <X className="size-4" />
            </button>
          ) : null}
        </label>
      ) : null}

      <HomeBoard
        wishes={sortMode ? active : homeItems}
        lists={filter === "all" || sortMode ? lists : []}
        listItems={listItems}
        query={sortMode ? "" : needle}
        sortMode={sortMode}
        selectMode={selectMode}
        selectedIds={selectedIds}
        onOpen={onOpen}
        onEdit={onEdit}
        onComplete={onComplete}
        onArchive={onArchive}
        onDelete={onDelete}
        onToggleSelect={onToggleSelect}
        onOpenChecklist={onOpenChecklist}
        onReorder={(rows) => {
          const wishPairs = rows.flatMap((row, index) => (row.kind === "wish" ? [{ id: row.wish.id, order: index }] : []));
          const listPairs = rows.flatMap((row, index) => (row.kind === "list" ? [{ id: row.list.id, homeOrder: index }] : []));
          onReorder(wishPairs);
          setLists((current) =>
            current.map((list) => {
              const found = listPairs.find((pair) => pair.id === list.id);
              return found ? { ...list, homeOrder: found.homeOrder } : list;
            }),
          );
          void saveChecklistHomeOrders(listPairs).catch(() => toast.error("Порядок не сохранился"));
        }}
      />

      {selectMode ? (
        <div className="bulk-bar glass">
          <button type="button" disabled={!selectedIds.size} onClick={onBulkComplete}>
            Исполнено
          </button>
          <button type="button" disabled={!selectedIds.size} onClick={onBulkArchive}>
            В архив
          </button>
          <button type="button" className="bulk-danger" disabled={!selectedIds.size} onClick={onBulkDelete}>
            Удалить
          </button>
        </div>
      ) : null}
    </>
  );
}

function FilterPill({ pressed, label, onClick }: { pressed: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className="pill" role="tab" aria-selected={pressed} aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );
}

function sumByCurrency(items: Wish[]) {
  const codes: Currency[] = ["RUB", "USD", "EUR"];
  return codes
    .map((code) => ({
      currency: code,
      sum: items.filter((wish) => wish.currency === code && wish.price != null).reduce((total, wish) => total + (wish.price ?? 0), 0),
      count: items.filter((wish) => wish.currency === code && wish.price != null).length,
    }))
    .filter((group) => group.count > 0)
    .sort((a, b) => b.count - a.count);
}

type HomeRow =
  | { kind: "wish"; id: string; order: number; wish: Wish }
  | { kind: "list"; id: string; order: number; list: Checklist; done: number; total: number };

function HomeBoard({
  wishes,
  lists,
  listItems,
  query,
  sortMode,
  selectMode,
  selectedIds,
  onOpen,
  onEdit,
  onComplete,
  onArchive,
  onDelete,
  onToggleSelect,
  onOpenChecklist,
  onReorder,
}: {
  wishes: Wish[];
  lists: Checklist[];
  listItems: ChecklistItem[];
  query: string;
  sortMode: boolean;
  selectMode: boolean;
  selectedIds: Set<string>;
  onOpen: (wish: Wish) => void;
  onEdit: (wish: Wish) => void;
  onComplete: (wish: Wish) => void;
  onArchive: (wish: Wish) => void;
  onDelete: (wish: Wish) => void;
  onToggleSelect: (wish: Wish) => void;
  onOpenChecklist: (id: string) => void;
  onReorder: (rows: HomeRow[]) => void;
}) {
  const rows = useMemo(() => {
    const wishRows: HomeRow[] = wishes.map((wish) => ({ kind: "wish", id: wish.id, order: wish.order, wish }));
    const listRows: HomeRow[] = lists
      .filter((list) => list.onHome)
      .filter((list) => !query || list.title.toLowerCase().includes(query))
      .map((list) => {
        const own = listItems.filter((item) => item.checklistId === list.id);
        return {
          kind: "list" as const,
          id: list.id,
          order: list.homeOrder ?? list.order,
          list,
          done: own.filter((item) => item.done).length,
          total: own.length,
        };
      });
    return [...wishRows, ...listRows].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  }, [wishes, lists, listItems, query]);

  const [view, setView] = useState(rows);
  const listRef = useRef<HTMLUListElement>(null);
  const viewRef = useRef(view);
  const dragging = useRef<string | null>(null);
  const [lifted, setLifted] = useState<string | null>(null);
  viewRef.current = view;

  useEffect(() => {
    if (!dragging.current) setView(rows);
  }, [rows]);

  function onGripDown(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (!sortMode || selectMode) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    dragging.current = id;
    setLifted(id);
    const move = (ev: PointerEvent) => {
      const container = listRef.current;
      if (!container) return;
      const next = moveRow(viewRef.current, id, ev.clientY, container);
      if (next === viewRef.current) return;
      viewRef.current = next;
      setView(next);
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      dragging.current = null;
      setLifted(null);
      onReorder(viewRef.current);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  if (!view.length) {
    return (
      <div className="empty-card glass">
        <span className="orb">
          <Bookmark className="size-6" />
        </span>
        <strong>{query ? "Ничего не нашли" : "Пока пусто"}</strong>
        <p>{query ? "Попробуйте другое слово" : "Добавьте покупку, поездку или место — и начните копить."}</p>
      </div>
    );
  }

  return (
    <ul ref={listRef} className="cards poster">
      {view.map((row) =>
        row.kind === "wish" ? (
          <li key={row.id} data-home-id={row.id}>
            <WishCard
              wish={row.wish}
              lifted={lifted === row.id}
              selectMode={selectMode}
              selected={selectedIds.has(row.id)}
              sortMode={sortMode}
              onOpen={() => onOpen(row.wish)}
              onEdit={() => onEdit(row.wish)}
              onComplete={() => onComplete(row.wish)}
              onArchive={() => onArchive(row.wish)}
              onDelete={() => onDelete(row.wish)}
              onToggleSelect={() => onToggleSelect(row.wish)}
              onGripDown={(event) => onGripDown(event, row.id)}
            />
          </li>
        ) : (
          <li key={row.id} data-home-id={row.id}>
            <article className={`wish glass ${lifted === row.id ? "lifted" : ""}`} onClick={() => onOpenChecklist(row.list.id)}>
              <span className="thumb thumb-fallback checklist-mark">
                {row.list.coverImage ? <CoverImage src={row.list.coverImage} /> : <ListChecks className="size-5" />}
              </span>
              <span className="wish-copy">
                <strong>{row.list.title}</strong>
                <span className="wish-price">
                  {row.done} из {row.total}
                  <span className="badge">Чек-лист</span>
                </span>
              </span>
              {sortMode ? (
                <button
                  type="button"
                  className="icon-btn touch-none"
                  aria-label="Переместить"
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    onGripDown(event, row.id);
                  }}
                  onClick={(event) => event.stopPropagation()}
                >
                  <Menu className="size-5" />
                </button>
              ) : null}
            </article>
          </li>
        ),
      )}
    </ul>
  );
}

function moveRow(list: HomeRow[], id: string, clientY: number, container: HTMLElement): HomeRow[] {
  const from = list.findIndex((row) => row.id === id);
  if (from < 0) return list;
  const cards = [...container.querySelectorAll<HTMLElement>("[data-home-id]")];
  let to = list.length - 1;
  for (let index = 0; index < cards.length; index += 1) {
    const box = cards[index]!.getBoundingClientRect();
    if (clientY < box.top + box.height / 2) {
      to = index;
      break;
    }
  }
  if (to === from) return list;
  const next = list.slice();
  const [item] = next.splice(from, 1);
  if (!item) return list;
  next.splice(to, 0, item);
  return next;
}

function spark(wishes: Wish[]): number[] {
  const values = wishes
    .map((wish) => wish.price ?? 0)
    .filter((value) => value > 0)
    .slice(0, 7);
  if (!values.length) return [28, 46, 34, 62, 40, 70, 52];
  const max = Math.max(...values);
  return values.map((value) => Math.max(18, Math.round((value / max) * 100)));
}


import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  Dumbbell,
  Folder,
  Gift,
  Heart,
  Home,
  ImagePlus,
  Layers,
  Link2,
  ListChecks,
  Plane,
  Plus,
  Shirt,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { countChecklists, getPhotoBlob, putPhoto, removePhoto } from "@/database/wishlist-db";
import { AnchoredPopover } from "@/components/anchored-popover";
import { canonicalUrl, emptyCollectionDraft } from "@/lib/draft";
import { formatMoney } from "@/lib/money";

function listsWord(count: number): string {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return "списков";
  if (last === 1) return "список";
  if (last >= 2 && last <= 4) return "списка";
  return "списков";
}

function objectsLabel(count: number): string {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return "объектов";
  if (last === 1) return "объект";
  if (last >= 2 && last <= 4) return "объекта";
  return "объектов";
}
import {
  COLLECTION_ICONS,
  type Collection,
  type CollectionDraft,
  type Wish,
} from "@/types/wishlist";
import { Thumb } from "@/features/wishes/thumb";

export function CollectionsScreen({
  collections,
  wishes,
  onBack,
  onSave,
  onDelete,
  onOpenWish,
  onOpenChecklists,
}: {
  collections: Collection[];
  wishes: Wish[];
  onBack: () => void;
  onSave: (collection: Collection) => Promise<boolean>;
  onDelete: (collection: Collection) => Promise<void>;
  onOpenWish: (wish: Wish) => void;
  onOpenChecklists: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<CollectionDraft | null>(null);
  const [checklistCount, setChecklistCount] = useState(0);
  const [coverMenu, setCoverMenu] = useState(false);
  const coverAnchor = useRef<HTMLButtonElement>(null);
  const detailFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void countChecklists().then(setChecklistCount).catch(() => undefined);
  }, []);

  useEffect(() => {
    setCoverMenu(false);
  }, [selectedId]);

  const selected = collections.find((c) => c.id === selectedId) ?? null;
  const selectedWishes = useMemo(
    () => wishes.filter((w) => !w.archived && w.collectionId === selectedId).sort((a, b) => a.order - b.order),
    [wishes, selectedId],
  );

  const totals = useMemo(() => {
    const byCurrency = new Map<string, number>();
    selectedWishes.forEach((w) => {
      if (w.price == null) return;
      byCurrency.set(w.currency, (byCurrency.get(w.currency) ?? 0) + w.price);
    });
    return [...byCurrency.entries()];
  }, [selectedWishes]);

  async function replaceSelectedCover(next: string | null) {
    if (!selected) return;
    const previous = selected.coverImage;
    const ok = await onSave({ ...selected, coverImage: next, updatedAt: Date.now() });
    if (ok && previous?.startsWith("idb:") && previous !== next) await removePhoto(previous);
  }

  async function submitDraft(draft: CollectionDraft) {
    const title = draft.title.trim();
    if (!title) return;
    const now = Date.now();
    const existing = draft.id ? collections.find((c) => c.id === draft.id) : undefined;
    const collection: Collection = {
      id: draft.id ?? crypto.randomUUID(),
      title: title.slice(0, 80),
      description: draft.description.trim().slice(0, 300),
      icon: draft.icon || "folder",
      color: draft.color || "#7c6af7",
      coverImage: draft.coverImage,
      order: existing?.order ?? collections.length,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const ok = await onSave(collection);
    if (ok) {
      setEditing(null);
      setSelectedId(collection.id);
    }
  }

  if (editing) {
    return (
      <CollectionEditor
        draft={editing}
        onClose={() => setEditing(null)}
        onSave={(d) => void submitDraft(d)}
      />
    );
  }

  if (selected) {
    return (
      <section>
        <div className="page-head mobile-only">
          <button type="button" className="icon-btn" aria-label="Назад" onClick={() => setSelectedId(null)}>
            <ChevronLeft className="size-5" />
          </button>
          <h1>{selected.title}</h1>
          <button
            type="button"
            className="icon-btn"
            aria-label="Редактировать"
            onClick={() =>
              setEditing({
                id: selected.id,
                title: selected.title,
                description: selected.description,
                icon: selected.icon,
                color: selected.color,
                coverImage: selected.coverImage,
              })
            }
          >
            <Folder className="size-5" />
          </button>
        </div>

        <div
          className="collection-hero glass"
          style={{
            background: selected.coverImage
              ? undefined
              : `linear-gradient(135deg, ${selected.color}88, rgba(20,24,36,0.7))`,
          }}
        >
          {selected.coverImage ? <CoverImage src={selected.coverImage} /> : null}
          <button
            ref={coverAnchor}
            type="button"
            className="cover-tile"
            aria-label={selected.coverImage ? "Обложка подборки" : "Добавить обложку"}
            aria-expanded={selected.coverImage ? coverMenu : undefined}
            onClick={() => {
              if (selected.coverImage) setCoverMenu((open) => !open);
              else detailFileRef.current?.click();
            }}
          >
            {selected.coverImage ? <CoverImage src={selected.coverImage} /> : <ImagePlus className="size-5" />}
          </button>
          <input
            ref={detailFileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file?.type.startsWith("image/")) return;
              void putPhoto(file).then((ref) => replaceSelectedCover(ref));
            }}
          />
          <AnchoredPopover anchor={coverAnchor} open={coverMenu} label="Обложка" onClose={() => setCoverMenu(false)}>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setCoverMenu(false);
                detailFileRef.current?.click();
              }}
            >
              <ImagePlus className="size-4" /> Заменить
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setCoverMenu(false);
                void replaceSelectedCover(null);
              }}
            >
              <Trash2 className="size-4" /> Удалить
            </button>
          </AnchoredPopover>
          <div className="collection-hero-copy">
            <h2>{selected.title}</h2>
            <p>
              {selectedWishes.length} {objectsLabel(selectedWishes.length)}
              {totals[0] ? ` · ~ ${formatMoney(totals[0][1], totals[0][0] as "RUB" | "USD" | "EUR")}` : ""}
            </p>
            {selected.description ? <p className="opacity-80">{selected.description}</p> : null}
          </div>
        </div>

        <div className="cards mt-3">
          {selectedWishes.length === 0 ? (
            <div className="empty-card glass">
              <strong>Пока пусто</strong>
              <p>Добавьте хотелки в эту подборку через редактор.</p>
            </div>
          ) : (
            selectedWishes.map((wish) => (
              <button key={wish.id} type="button" className="wish glass" onClick={() => onOpenWish(wish)}>
                <span className="thumb thumb-fallback">
                  <Thumb src={wish.image} kind={wish.kind} />
                </span>
                <span className="wish-copy">
                  <strong>{wish.title}</strong>
                  <span className="wish-price">
                    {wish.price == null ? "Без цены" : formatMoney(wish.price, wish.currency)}
                    <span className="badge">{wish.kind === "trip" ? "Поездка" : "Покупка"}</span>
                  </span>
                </span>
              </button>
            ))
          )}
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            className="save"
            onClick={() =>
              setEditing({
                id: selected.id,
                title: selected.title,
                description: selected.description,
                icon: selected.icon,
                color: selected.color,
                coverImage: selected.coverImage,
              })
            }
          >
            Редактировать
          </button>
          <button
            type="button"
            className="row glass justify-center text-[var(--danger)]"
            onClick={() => {
              if (confirm("Удалить подборку? Желания останутся без неё.")) {
                void onDelete(selected).then(() => setSelectedId(null));
              }
            }}
          >
            <Trash2 className="size-4" /> Удалить
          </button>
        </div>
      </section>
    );
  }

  return (
    <section>
      <div className="page-head mobile-only">
        <button type="button" className="icon-btn" aria-label="Назад" onClick={onBack}>
          <ChevronLeft className="size-5" />
        </button>
        <h1>Подборки</h1>
        <button
          type="button"
          className="icon-btn"
          aria-label="Создать"
          onClick={() => setEditing(emptyCollectionDraft())}
        >
          <Plus className="size-5" />
        </button>
      </div>

      <div className="desktop-toolbar">
        <h1>Подборки</h1>
        <button type="button" className="add-desktop" onClick={() => setEditing(emptyCollectionDraft())}>
          <Plus className="size-4" /> Создать
        </button>
      </div>

      <div className="cards">
        <button type="button" className="wish glass" onClick={onOpenChecklists}>
          <span className="thumb thumb-fallback checklist-mark">
            <ListChecks className="size-5" />
          </span>
          <span className="wish-copy">
            <strong>Чек-листы</strong>
            <span className="wish-price">
              {checklistCount} {listsWord(checklistCount)}
            </span>
          </span>
        </button>
        {collections.length === 0 ? (
          <div className="empty-card glass">
            <strong>Нет подборок</strong>
            <p>Сгруппируйте покупки и поездки по темам — Техника, Путешествия и другие.</p>
            <button type="button" className="save mt-3" onClick={() => setEditing(emptyCollectionDraft())}>
              Создать подборку
            </button>
          </div>
        ) : (
          collections.map((collection) => {
            const count = wishes.filter((w) => !w.archived && w.collectionId === collection.id).length;
            return (
              <button
                key={collection.id}
                type="button"
                className="wish glass"
                onClick={() => setSelectedId(collection.id)}
              >
                <span
                  className="thumb thumb-fallback"
                  style={{ background: `${collection.color}33`, color: collection.color }}
                >
                  {collection.coverImage ? (
                    <CoverImage src={collection.coverImage} className="thumb" />
                  ) : (
                    <Folder className="size-5" />
                  )}
                </span>
                <span className="wish-copy">
                  <strong>{collection.title}</strong>
                  <span className="wish-price">
                    {count} {objectsLabel(count)}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}

const COVER_COLORS: { value: string; label: string }[] = [
  { value: "#7c6af7", label: "Фиолетовый" },
  { value: "#f0b09a", label: "Персиковый" },
  { value: "#6d82b4", label: "Синий" },
  { value: "#5ecf9a", label: "Зелёный" },
  { value: "#f5c542", label: "Жёлтый" },
  { value: "#ff7a9a", label: "Розовый" },
  { value: "#4ecdc4", label: "Бирюзовый" },
  { value: "#c9a0b4", label: "Пыльный" },
];

const COVER_ICONS: { id: (typeof COLLECTION_ICONS)[number]; label: string; icon: typeof Layers }[] = [
  { id: "folder", label: "Подборка", icon: Layers },
  { id: "sparkles", label: "Вдохновение", icon: Sparkles },
  { id: "plane", label: "Поездка", icon: Plane },
  { id: "shirt", label: "Одежда", icon: Shirt },
  { id: "home", label: "Дом", icon: Home },
  { id: "dumbbell", label: "Спорт", icon: Dumbbell },
  { id: "gift", label: "Подарки", icon: Gift },
  { id: "heart", label: "Избранное", icon: Heart },
];

function CollectionEditor({
  draft,
  onClose,
  onSave,
}: {
  draft: CollectionDraft;
  onClose: () => void;
  onSave: (draft: CollectionDraft) => void;
}) {
  const [form, setForm] = useState(draft);
  const [linkOpen, setLinkOpen] = useState(false);
  const [tileMenu, setTileMenu] = useState(false);
  const tileRef = useRef<HTMLButtonElement>(null);
  const [link, setLink] = useState("");
  const [coverNote, setCoverNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const creating = !form.id;

  async function replaceCover(next: string | null) {
    const previous = form.coverImage;
    setForm((current) => ({ ...current, coverImage: next }));
    if (previous?.startsWith("idb:") && previous !== next) await removePhoto(previous);
  }

  async function onGallery(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setCoverNote("Нужна фотография");
      return;
    }
    setCoverNote(null);
    const ref = await putPhoto(file);
    await replaceCover(ref);
    setLinkOpen(false);
  }

  async function applyLink() {
    const url = canonicalUrl(link);
    if (!url) {
      setCoverNote("Некорректная ссылка");
      return;
    }
    setCoverNote(null);
    await replaceCover(url);
    setLinkOpen(false);
  }

  return (
    <div className="sheet-root">
      <button type="button" className="backdrop" aria-label="Закрыть" onClick={onClose} />
      <div className="sheet rise collection-sheet" role="dialog" aria-modal="true" aria-labelledby="collection-editor-title">
        <div className="collection-sheet__head">
          <h2 id="collection-editor-title">{creating ? "Создать подборку" : "Редактировать подборку"}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <X className="size-5" />
          </button>
        </div>
        <form
          className="collection-form"
          onSubmit={(event) => {
            event.preventDefault();
            onSave(form);
          }}
        >
          <div className="collection-head">
            <button
              ref={tileRef}
              type="button"
              className="collection-cover"
              style={{ background: `${form.color}55` }}
              aria-label={form.coverImage ? "Обложка" : "Добавить обложку"}
              aria-expanded={form.coverImage ? tileMenu : undefined}
              onClick={() => {
                if (form.coverImage) setTileMenu((open) => !open);
                else fileRef.current?.click();
              }}
            >
              {form.coverImage ? (
                <CoverImage src={form.coverImage} className="collection-cover__img" />
              ) : (
                <ImagePlus className="size-5" />
              )}
            </button>
            <AnchoredPopover anchor={tileRef} open={tileMenu} label="Обложка" onClose={() => setTileMenu(false)}>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setTileMenu(false);
                  fileRef.current?.click();
                }}
              >
                <ImagePlus className="size-4" /> Заменить
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setTileMenu(false);
                  void replaceCover(null);
                }}
              >
                <Trash2 className="size-4" /> Удалить
              </button>
            </AnchoredPopover>
            <div className="collection-head__fields">
              <label className="block">
                <span className="label">Название</span>
                <input
                  required
                  className="field"
                  maxLength={80}
                  placeholder="Например, Путешествия"
                  value={form.title}
                  onChange={(event) => setForm({ ...form, title: event.target.value })}
                />
              </label>
              <label className="block">
                <span className="label">Описание</span>
                <textarea
                  className="field"
                  rows={2}
                  maxLength={300}
                  placeholder="Короткое описание (необязательно)"
                  value={form.description}
                  onChange={(event) => setForm({ ...form, description: event.target.value })}
                />
              </label>
            </div>
          </div>

          <div>
            <span className="label">Обложка</span>
            <div className="cover-actions">
              <button type="button" className="cover-action" onClick={() => fileRef.current?.click()}>
                <ImagePlus className="size-4" /> Из галереи
              </button>
              <button
                type="button"
                className="cover-action"
                aria-expanded={linkOpen}
                onClick={() => {
                  setCoverNote(null);
                  setLinkOpen((open) => !open);
                }}
              >
                <Link2 className="size-4" /> По ссылке
              </button>
              <button
                type="button"
                className="cover-action"
                disabled={!form.coverImage}
                onClick={() => {
                  setCoverNote(null);
                  void replaceCover(null);
                }}
              >
                <Trash2 className="size-4" /> Удалить
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void onGallery(file);
              }}
            />
            {linkOpen ? (
              <div className="cover-link">
                <input
                  className="field"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="https://"
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                />
                <button type="button" className="find-btn" onClick={() => void applyLink()}>
                  Готово
                </button>
              </div>
            ) : null}
            {coverNote ? <p className="url-error">{coverNote}</p> : null}
          </div>

          <div>
            <span className="label">Цвет подборки</span>
            <div className="color-row" role="radiogroup" aria-label="Цвет подборки">
              {COVER_COLORS.map((color) => (
                <button
                  key={color.value}
                  type="button"
                  role="radio"
                  aria-checked={form.color === color.value}
                  className={`color-dot ${form.color === color.value ? "active" : ""}`}
                  style={{ background: color.value }}
                  aria-label={color.label}
                  onClick={() => setForm({ ...form, color: color.value })}
                />
              ))}
            </div>
          </div>

          <div>
            <span className="label">Иконка</span>
            <div className="icon-pick" role="radiogroup" aria-label="Иконка подборки">
              {COVER_ICONS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={form.icon === item.id}
                    aria-pressed={form.icon === item.id}
                    onClick={() => setForm({ ...form, icon: item.id })}
                  >
                    <Icon className="size-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <button type="submit" className="save">
            {creating ? "Создать подборку" : "Сохранить"}
          </button>
        </form>
      </div>
    </div>
  );
}

function CoverImage({ src, className }: { src: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(src.startsWith("idb:") ? null : src);

  useEffect(() => {
    if (!src.startsWith("idb:")) {
      setUrl(src);
      return;
    }
    let alive = true;
    let objectUrl = "";
    void getPhotoBlob(src).then((blob) => {
      if (!alive || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (!url) return null;
  return <img src={url} alt="" className={className} />;
}

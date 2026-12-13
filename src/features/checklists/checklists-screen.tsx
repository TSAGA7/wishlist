import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ClipboardPaste, Home, ImagePlus, Link2, ListChecks, MoreHorizontal, Pencil, Plus, Search, Share, StickyNote, Trash2, UsersRound, X } from "lucide-react";
import { toast } from "sonner";
import { AnchoredPopover } from "@/components/anchored-popover";
import { CoverImage } from "@/components/cover-image";
import {
  addChecklistItem,
  createChecklist,
  getPhotoBlob,
  loadChecklists,
  putPhoto,
  removeChecklist,
  removeChecklistItem,
  replaceChecklistContents,
  setChecklistOnHome,
  removePhoto,
  renameChecklistItem,
  saveChecklistItemNote,
  toggleChecklistItem,
  updateChecklist,
} from "@/database/wishlist-db";
import { ShareAccessSheet } from "@/features/share/share-sheet";
import { insertClipboardText, parseChecklistLines } from "@/lib/checklist-import";
import { shareChecklistPdf } from "@/lib/checklist-pdf";
import { checklistSharePayload, isSharedChecklist, remoteImageUrl } from "@/lib/share-payload";
import { canonicalUrl } from "@/lib/draft";
import type { Checklist, ChecklistItem } from "@/types/wishlist";

export function ChecklistsScreen({ onBack, initialId = null }: { onBack: () => void; initialId?: string | null }) {
  const [lists, setLists] = useState<Checklist[]>([]);
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(initialId);

  useEffect(() => {
    setOpenId(initialId);
  }, [initialId]);

  async function reload() {
    const data = await loadChecklists();
    setLists(data.lists);
    setItems(data.items);
  }

  useEffect(() => {
    void reload();
  }, []);

  const open = lists.find((list) => list.id === openId) ?? null;

  if (creating) {
    return (
      <CreateChecklist
        onBack={() => setCreating(false)}
        onCreated={async (id) => {
          await reload();
          setCreating(false);
          setOpenId(id);
        }}
      />
    );
  }

  if (open) {
    return (
        <ChecklistDetail
          list={open}
          items={items.filter((item) => item.checklistId === open.id).sort((a, b) => a.order - b.order)}
          onBack={() => {
            if (initialId && open.id === initialId) onBack();
            else setOpenId(null);
          }}
          onChange={reload}
        />
    );
  }

  const visible = lists.filter((list) => list.title.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <section>
      <div className="page-head mobile-only">
        <button type="button" className="icon-btn" aria-label="Назад" onClick={onBack}>
          <ChevronLeft className="size-5" />
        </button>
        <h1>Чек-листы</h1>
        <button type="button" className="icon-btn" aria-label="Создать чек-лист" onClick={() => setCreating(true)}>
          <Plus className="size-5" />
        </button>
      </div>
      <div className="desktop-toolbar">
        <h1>Чек-листы</h1>
        <button type="button" className="add-desktop" onClick={() => setCreating(true)}>
          <Plus className="size-4" /> Создать чек-лист
        </button>
      </div>

      {lists.length > 0 ? (
        <label className="check-search">
          <Search className="size-4" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск списков" />
        </label>
      ) : null}

      {lists.length === 0 ? (
        <div className="check-empty glass">
          <span className="check-empty__icon" aria-hidden="true">
            <ListChecks className="size-6" />
          </span>
          <strong>Чек-листы</strong>
          <p>Создавайте списки мест, дел, покупок, ресторанов и всего, что хочется отметить.</p>
          <ul>
            <li>
              <Check className="size-4" /> Быстрое добавление
            </li>
            <li>
              <Check className="size-4" /> Импорт списка из текста
            </li>
            <li>
              <Check className="size-4" /> Отметки и заметки
            </li>
            <li>
              <Check className="size-4" /> Прогресс выполнения
            </li>
          </ul>
          <button type="button" className="save" onClick={() => setCreating(true)}>
            Создать чек-лист
          </button>
        </div>
      ) : (
        <ul className="cards">
          {visible.map((list) => {
            const own = items.filter((item) => item.checklistId === list.id);
            const done = own.filter((item) => item.done).length;
            return (
              <li key={list.id}>
                <button type="button" className="wish glass" onClick={() => setOpenId(list.id)}>
                  <span className="thumb thumb-fallback checklist-mark">
                    <ListChecks className="size-5" />
                  </span>
                  <span className="wish-copy">
                    <strong>{list.title}</strong>
                    <span className="wish-price">
                      {done} из {own.length}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {visible.length === 0 ? <li className="empty-card glass">Ничего не нашлось</li> : null}
        </ul>
      )}
    </section>
  );
}

function itemsWord(count: number): string {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return "пунктов";
  if (last === 1) return "пункт";
  if (last >= 2 && last <= 4) return "пункта";
  return "пунктов";
}

function CreateChecklist({ onBack, onCreated }: { onBack: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState("");
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [cover, setCover] = useState<string | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const lines = useMemo(() => parseChecklistLines(raw), [raw]);

  async function pasteFromClipboard() {
    setPasteNote(null);
    if (!navigator.clipboard?.readText) {
      setPasteNote("Не удалось прочитать буфер. Нажмите и удерживайте поле, чтобы вставить текст вручную.");
      return;
    }
    setPasting(true);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setPasteNote("Буфер обмена пуст");
        return;
      }
      const area = areaRef.current;
      const start = area?.selectionStart ?? raw.length;
      const end = area?.selectionEnd ?? raw.length;
      setRaw(insertClipboardText(raw, start, end, text));
      setError(null);
    } catch {
      setPasteNote("Не удалось прочитать буфер. Нажмите и удерживайте поле, чтобы вставить текст вручную.");
    } finally {
      setPasting(false);
    }
  }

  async function submit() {
    const name = title.trim();
    if (!name) {
      setError("Добавьте название списка");
      return;
    }
    if (raw.trim() && lines.length === 0) {
      setError("В тексте не осталось пунктов. Можно создать список и добавить их позже.");
      return;
    }
    const id = await createChecklist(name, raw, cover);
    onCreated(id);
  }

  function leave() {
    if (cover?.startsWith("idb:")) void removePhoto(cover);
    onBack();
  }

  return (
    <section>
      <div className="page-head check-create-head mobile-only">
        <button type="button" className="icon-btn" aria-label="Назад" onClick={leave}>
          <ChevronLeft className="size-5" />
        </button>
        <h1>Новый чек-лист</h1>
        <span aria-hidden="true" />
      </div>
      <form
        className="check-create"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <CoverField cover={cover} savedCover={null} onCover={setCover} />
        <label className="block">
          <span className="label">Название</span>
          <input
            className="field"
            value={title}
            maxLength={80}
            placeholder="Например, Рестораны в Париже"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <div className="check-items-card">
          <div className="check-items-card__head">
            <span className="check-items-card__icon" aria-hidden="true">
              <ListChecks className="size-5" />
            </span>
            <strong>
              Список
              <br />
              пунктов
            </strong>
            <button
              type="button"
              className="check-paste"
              aria-label="Вставить из буфера обмена"
              disabled={pasting}
              onClick={() => void pasteFromClipboard()}
            >
              <ClipboardPaste className="size-4" /> Вставить
            </button>
          </div>
          <textarea
            ref={areaRef}
            className="check-items-card__input"
            rows={8}
            value={raw}
            aria-label="Список пунктов"
            onChange={(event) => {
              setPasteNote(null);
              setRaw(event.target.value);
            }}
          />
        </div>
        {pasteNote ? <p className="url-error">{pasteNote}</p> : null}
        <div className="check-preview glass">
          <strong>
            {lines.length} {itemsWord(lines.length)}
          </strong>
          {lines.length === 0 ? (
            <p>Пустые строки не станут пунктами. Список можно создать и дополнить позже.</p>
          ) : (
            <ol>
              {lines.map((line, index) => (
                <li key={`${index}-${line}`}>{line}</li>
              ))}
            </ol>
          )}
        </div>
        {error ? <p className="url-error">{error}</p> : null}
        <button type="submit" className="save">
          Создать список
        </button>
      </form>
    </section>
  );
}

function ChecklistDetail({
  list,
  items,
  onBack,
  onChange,
}: {
  list: Checklist;
  items: ChecklistItem[];
  onBack: () => void;
  onChange: () => Promise<void>;
}) {
  const done = items.filter((item) => item.done).length;
  const percent = items.length ? Math.round((done / items.length) * 100) : 0;
  const [menuId, setMenuId] = useState<string | null>(null);
  const [noteId, setNoteId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [listMenu, setListMenu] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [access, setAccess] = useState(false);
  const menuAnchor = useRef<HTMLButtonElement | null>(null);
  const listMenuAnchor = useRef<HTMLButtonElement>(null);

  async function share() {
    if (sharing) return;
    setSharing(true);
    try {
      await shareChecklistPdf(list, items);
    } catch {
      toast.error("Не удалось подготовить PDF");
    } finally {
      setSharing(false);
    }
  }

  async function saveNote() {
    if (!noteId) return;
    await saveChecklistItemNote(noteId, note);
    setNoteId(null);
    await onChange();
  }

  return (
    <section className="check-detail">
      <div className="page-head check-detail-head mobile-only">
        <button type="button" className="icon-btn" aria-label="Назад" onClick={onBack}>
          <ChevronLeft className="size-5" />
        </button>
        <span aria-hidden="true" />
        <span className="check-detail-tools">
          <button type="button" className="icon-btn" aria-label="Общий доступ" onClick={() => setAccess(true)}>
            <UsersRound className="size-5" />
          </button>
          <button type="button" className="icon-btn" aria-label="Поделиться" disabled={sharing} onClick={() => void share()}>
            <Share className="size-5" />
          </button>
          <button
            ref={listMenuAnchor}
            type="button"
            className="icon-btn"
            aria-label="Действия списка"
            aria-expanded={listMenu}
            onClick={() => {
              setMenuId(null);
              setListMenu((open) => !open);
            }}
          >
            <MoreHorizontal className="size-5" />
          </button>
        </span>
      </div>
      <AnchoredPopover anchor={listMenuAnchor} open={listMenu} label="Действия списка" onClose={() => setListMenu(false)}>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setListMenu(false);
            setEditing(true);
          }}
        >
          <Pencil className="size-4" /> Редактировать
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setListMenu(false);
            const next = !list.onHome;
            void setChecklistOnHome(list.id, next).then(onChange);
            toast.success(next ? "Список на главной" : "Список убран с главной");
          }}
        >
          <Home className="size-4" /> {list.onHome ? "Убрать с главной" : "Добавить на главную"}
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setListMenu(false);
            void removeChecklist(list.id).then(async () => {
              await onChange();
              onBack();
            });
          }}
        >
          <Trash2 className="size-4" /> Удалить
        </button>
      </AnchoredPopover>
      {list.coverImage ? (
        <div className="check-cover">
          <CoverImage src={list.coverImage} />
        </div>
      ) : null}
      <h1 className="check-detail-title mobile-only">{list.title}</h1>
      <div className="check-hero">
        <div className="check-hero__row">
          <strong>
            {done} из {items.length}
          </strong>
          <span>{percent}%</span>
        </div>
        <span className="check-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${percent}%` }} />
        </span>
        {items.length > 0 && percent === 100 ? <p className="check-hero__done">Всё отмечено</p> : null}
      </div>
      {items.length === 0 && !adding ? (
        <div className="check-blank">
          <p>В списке пока нет пунктов.</p>
          <button type="button" className="save" onClick={() => setAdding(true)}>
            Добавить пункт
          </button>
        </div>
      ) : (
        <ul className="check-items">
          {items.map((item) => (
            <li key={item.id} className={item.done ? "is-done" : ""}>
              <button
                type="button"
                className={`check-dot ${item.done ? "is-on" : ""}`}
                aria-pressed={item.done}
                aria-label={item.done ? "Снять отметку" : "Отметить пункт"}
                onClick={() => void toggleChecklistItem(item.id, !item.done).then(onChange)}
              >
                <span aria-hidden="true">{item.done ? <Check className="size-3.5" /> : null}</span>
              </button>
              <div className="check-copy">
                {editId === item.id ? (
                  <form
                    className="check-edit"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void renameChecklistItem(item.id, editText).then(async () => {
                        setEditId(null);
                        await onChange();
                      });
                    }}
                  >
                    <input className="field" value={editText} onChange={(event) => setEditText(event.target.value)} />
                    <button type="submit" className="find-btn">
                      Сохранить
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="check-text"
                    onClick={() => void toggleChecklistItem(item.id, !item.done).then(onChange)}
                  >
                    {item.text}
                  </button>
                )}
                {item.note && noteId !== item.id ? <p className="check-note-preview">{item.note}</p> : null}
              </div>
              <button
                type="button"
                className="check-more"
                aria-label="Действия пункта"
                aria-expanded={menuId === item.id}
                onClick={(event) => {
                  menuAnchor.current = event.currentTarget;
                  setMenuId((current) => (current === item.id ? null : item.id));
                }}
              >
                <MoreHorizontal className="size-4" />
              </button>
              {noteId === item.id ? (
                <form
                  className="check-note"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveNote();
                  }}
                >
                  <span className="label">Заметка</span>
                  <textarea className="field" rows={3} value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
                  <button type="submit" className="save">
                    Сохранить
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <AnchoredPopover
        anchor={menuAnchor}
        open={menuId != null}
        label="Действия пункта"
        onClose={() => setMenuId(null)}
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            const item = items.find((entry) => entry.id === menuId);
            setMenuId(null);
            if (!item) return;
            setNoteId(item.id);
            setNote(item.note);
          }}
        >
          <StickyNote className="size-4" /> Заметка
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            const item = items.find((entry) => entry.id === menuId);
            setMenuId(null);
            if (!item) return;
            setEditId(item.id);
            setEditText(item.text);
          }}
        >
          <Pencil className="size-4" /> Изменить
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            const id = menuId;
            setMenuId(null);
            if (id) void removeChecklistItem(id).then(onChange);
          }}
        >
          <Trash2 className="size-4" /> Удалить
        </button>
      </AnchoredPopover>
      {adding ? (
        <form
          className="check-add"
          onSubmit={(event) => {
            event.preventDefault();
            void addChecklistItem(list.id, draft).then(async () => {
              setDraft("");
              setAdding(false);
              await onChange();
            });
          }}
        >
          <input className="field" value={draft} placeholder="Новый пункт" onChange={(event) => setDraft(event.target.value)} />
          <button type="submit" className="find-btn">
            Сохранить
          </button>
          <button type="button" className="icon-btn" aria-label="Закрыть" onClick={() => setAdding(false)}>
            <X className="size-4" />
          </button>
        </form>
      ) : items.length > 0 ? (
        <button type="button" className="check-add-main" onClick={() => setAdding(true)}>
          <Plus className="size-4" /> Добавить пункт
        </button>
      ) : null}
      {editing ? (
        <ChecklistEditor
          list={list}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            setEditing(false);
            await onChange();
          }}
        />
      ) : null}
      {access ? (
        <ShareAccessSheet
          entityType="checklist"
          entityId={list.id}
          title={list.title}
          typeLabel="Чек-лист"
          localUpdatedAt={list.updatedAt}
          onClose={() => setAccess(false)}
          buildPayload={async () => ({
            payload: checklistSharePayload(list, items, remoteImageUrl(list.coverImage)),
            media: list.coverImage?.startsWith("idb:") ? await getPhotoBlob(list.coverImage) : null,
          })}
          applyServerPayload={async (payload) => {
            if (!isSharedChecklist(payload)) return;
            await replaceChecklistContents(
              list.id,
              { title: payload.title, coverImage: payload.coverImage, updatedAt: payload.updatedAt },
              payload.items,
            );
            await onChange();
          }}
        />
      ) : null}
    </section>
  );
}

function CoverField({
  cover,
  savedCover,
  onCover,
}: {
  cover: string | null;
  savedCover: string | null;
  onCover: (next: string | null) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const coverRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function replaceCover(next: string | null) {
    const previous = cover;
    onCover(next);
    if (previous?.startsWith("idb:") && previous !== savedCover && previous !== next) await removePhoto(previous);
  }

  async function onGallery(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setNote("Нужна фотография");
      return;
    }
    setNote(null);
    const ref = await putPhoto(file);
    await replaceCover(ref);
    setLinkOpen(false);
  }

  async function applyLink() {
    const url = canonicalUrl(link);
    if (!url) {
      setNote("Некорректная ссылка");
      return;
    }
    setNote(null);
    await replaceCover(url);
    setLinkOpen(false);
  }

  return (
    <div className="check-cover-field">
      <button
        ref={coverRef}
        type="button"
        className="check-cover"
        aria-label={cover ? "Обложка" : "Добавить обложку"}
        aria-expanded={menu}
        onClick={() => setMenu((open) => !open)}
      >
        {cover ? <CoverImage src={cover} /> : <ImagePlus className="size-6" />}
      </button>
      <AnchoredPopover anchor={coverRef} open={menu} label="Обложка" onClose={() => setMenu(false)}>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setMenu(false);
            setLinkOpen(false);
            fileRef.current?.click();
          }}
        >
          <ImagePlus className="size-4" /> {cover ? "Заменить" : "Из галереи"}
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setMenu(false);
            setNote(null);
            setLinkOpen(true);
          }}
        >
          <Link2 className="size-4" /> По ссылке
        </button>
        {cover ? (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(false);
              setLinkOpen(false);
              void replaceCover(null);
            }}
          >
            <Trash2 className="size-4" /> Удалить
          </button>
        ) : null}
      </AnchoredPopover>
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
      {note ? <p className="url-error">{note}</p> : null}
    </div>
  );
}

function ChecklistEditor({
  list,
  onClose,
  onSaved,
}: {
  list: Checklist;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState(list.title);
  const [cover, setCover] = useState<string | null>(list.coverImage ?? null);

  function close() {
    if (cover?.startsWith("idb:") && cover !== (list.coverImage ?? null)) void removePhoto(cover);
    onClose();
  }

  return createPortal(
    <div className="sheet-root">
      <button type="button" className="backdrop" aria-label="Закрыть" onClick={close} />
      <div className="sheet rise collection-sheet" role="dialog" aria-modal="true" aria-labelledby="checklist-editor-title">
        <div className="collection-sheet__head">
          <h2 id="checklist-editor-title">Редактировать список</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Закрыть">
            <X className="size-5" />
          </button>
        </div>
        <form
          className="collection-form"
          onSubmit={(event) => {
            event.preventDefault();
            const name = title.trim();
            if (!name) return;
            void updateChecklist(list.id, { title: name, coverImage: cover }).then(onSaved);
          }}
        >
          <CoverField cover={cover} savedCover={list.coverImage ?? null} onCover={setCover} />
          <label className="block">
            <span className="label">Название</span>
            <input className="field" required maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <button type="submit" className="save">
            Сохранить
          </button>
        </form>
      </div>
    </div>,
    document.body,
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ClipboardPaste, ListChecks, MoreHorizontal, Pencil, Plus, Search, StickyNote, Trash2, X } from "lucide-react";
import { AnchoredPopover } from "@/components/anchored-popover";
import {
  addChecklistItem,
  createChecklist,
  loadChecklists,
  removeChecklistItem,
  renameChecklistItem,
  saveChecklistItemNote,
  toggleChecklistItem,
} from "@/database/wishlist-db";
import { insertClipboardText, parseChecklistLines } from "@/lib/checklist-import";
import type { Checklist, ChecklistItem } from "@/types/wishlist";

function listsWord(count: number): string {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return "списков";
  if (last === 1) return "список";
  if (last >= 2 && last <= 4) return "списка";
  return "списков";
}

export function ChecklistsScreen({ onBack }: { onBack: () => void }) {
  const [lists, setLists] = useState<Checklist[]>([]);
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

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
        onBack={() => setOpenId(null)}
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
      {lists.length === 0 ? null : (
        <p className="check-count">
          {lists.length} {listsWord(lists.length)}
        </p>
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
    const id = await createChecklist(name, raw);
    onCreated(id);
  }

  return (
    <section>
      <div className="page-head mobile-only">
        <button type="button" className="icon-btn" aria-label="Назад" onClick={onBack}>
          <ChevronLeft className="size-5" />
        </button>
        <h1>Новый чек-лист</h1>
        <span />
      </div>
      <form
        className="check-create"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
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
  const menuAnchor = useRef<HTMLButtonElement | null>(null);

  async function saveNote() {
    if (!noteId) return;
    await saveChecklistItemNote(noteId, note);
    setNoteId(null);
    await onChange();
  }

  return (
    <section className="check-detail">
      <div className="page-head mobile-only">
        <button type="button" className="icon-btn" aria-label="Назад" onClick={onBack}>
          <ChevronLeft className="size-5" />
        </button>
        <h1>{list.title}</h1>
        <span />
      </div>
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
    </section>
  );
}

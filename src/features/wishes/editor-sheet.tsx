import { useRef, useState } from "react";
import {
  CalendarDays,
  Check,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  MapPin,
  Plane,
  Plus,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { OverlayFrame, useOverlayClose } from "@/components/overlay-frame";
import { putPhoto, removePhoto } from "@/database/wishlist-db";
import { Thumb } from "@/features/wishes/thumb";
import { canonicalUrl } from "@/lib/draft";
import { kindLabel } from "@/lib/kinds";
import { CURRENCIES, currencyLabel, type Currency } from "@/lib/money";
import { parseProduct } from "@/lib/parse-product";
import type { Collection, Priority, WishDraft, WishKind } from "@/types/wishlist";

const PRIORITIES: { id: Priority; label: string }[] = [
  { id: "low", label: "Низкий" },
  { id: "medium", label: "Средний" },
  { id: "high", label: "Высокий" },
  { id: "critical", label: "Критичный" },
];

const KIND_ICONS: Record<WishKind, typeof ShoppingBag> = {
  purchase: ShoppingBag,
  trip: Plane,
  venue: UtensilsCrossed,
  place: MapPin,
  event: CalendarDays,
};

export function EditorSheet(props: {
  draft: WishDraft;
  collections: Collection[];
  onClose: () => void;
  onSave: (draft: WishDraft) => void;
}) {
  return (
    <OverlayFrame onClose={props.onClose} variant="sheet">
      <EditorSheetBody {...props} />
    </OverlayFrame>
  );
}

function EditorSheetBody({
  draft,
  collections,
  onClose,
  onSave,
}: {
  draft: WishDraft;
  collections: Collection[];
  onClose: () => void;
  onSave: (draft: WishDraft) => void;
}) {
  const dismiss = useOverlayClose() ?? onClose;
  const initial = cleanDraft(draft);
  const [form, setForm] = useState(initial);
  const [parsing, setParsing] = useState(false);
  const [linkState, setLinkState] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [priceOpen, setPriceOpen] = useState(initial.price.trim() !== "");
  const fileRef = useRef<HTMLInputElement>(null);
  const lastParsed = useRef("");

  function markLinkError(message: string) {
    setLinkState("error");
    setLinkError(message);
  }

  async function pull(raw: string, force: boolean) {
    const trimmed = raw.trim();
    if (!trimmed) {
      markLinkError("Некорректная ссылка");
      return;
    }
    const url = canonicalUrl(trimmed);
    if (!url) {
      markLinkError("Некорректная ссылка");
      return;
    }
    setForm((current) => (current.url === url ? current : { ...current, url }));
    if (!force && url === lastParsed.current) return;
    lastParsed.current = url;
    setParsing(true);
    setLinkState("loading");
    setLinkError(null);
    try {
      const result = await parseProduct({ data: { url } });
      if (result.error) {
        markLinkError(result.error);
        return;
      }
      setForm((current) => {
        const takePrice = result.price != null && (force || !current.price.trim());
        return {
          ...current,
          url,
          title: result.title && (force || !current.title.trim()) ? result.title : current.title,
          price: takePrice ? String(result.price) : current.price,
          currency: result.currency && takePrice ? result.currency : current.currency,
          image: result.image && (force || !current.image) ? result.image : current.image,
          priceAuto: takePrice ? true : current.priceAuto,
        };
      });
      if (result.price != null) setPriceOpen(true);
      setLinkState("ok");
      setLinkError(null);
    } catch {
      markLinkError("Не удалось прочитать страницу");
    } finally {
      setParsing(false);
    }
  }

  async function onPickFile(file: File | undefined) {
    if (!file || !file.type.startsWith("image/")) return;
    try {
      if (form.image?.startsWith("idb:")) await removePhoto(form.image);
      const ref = await putPhoto(file);
      setForm((current) => ({ ...current, image: ref }));
      setPhotoError(null);
    } catch {
      setPhotoError("Не удалось сохранить фотографию");
    }
  }

  async function clearImage() {
    if (form.image?.startsWith("idb:")) await removePhoto(form.image);
    setForm((current) => ({ ...current, image: null }));
  }

  const showLink = form.kind === "purchase" || form.kind === "venue" || form.kind === "event";

  return (
    <div className="sheet-root">
      <button type="button" className="backdrop" aria-label="Закрыть" onClick={dismiss} />
      <div className="sheet rise editor-sheet" role="dialog" aria-modal="true" aria-labelledby="editor-title">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="editor-title" className="text-xl font-semibold">
            {form.id ? "Редактировать" : `Добавить · ${kindLabel(form.kind)}`}
          </h2>
          <button type="button" className="icon-btn" aria-label="Закрыть" onClick={dismiss}>
            <X className="size-5" />
          </button>
        </div>

        <form
          className="editor-form space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSave({
              ...form,
              savedAmount: form.savingsEnabled ? form.savedAmount || "0" : form.savedAmount || "0",
            });
          }}
        >
          <div className="kind-scroll">
            {(Object.keys(KIND_ICONS) as WishKind[]).map((kind) => {
              const Icon = KIND_ICONS[kind];
              return (
                <button
                  key={kind}
                  type="button"
                  className="kind-chip"
                  aria-pressed={form.kind === kind}
                  onClick={() => setForm((current) => ({ ...current, kind }))}
                >
                  <Icon className="size-4" /> {kindLabel(kind)}
                </button>
              );
            })}
          </div>

          {showLink ? (
            <label className="block">
              <span className="label">Ссылка</span>
              <span className="link-row">
                <span className="relative min-w-0 flex-1">
                  <Link2 className="pointer-events-none absolute top-3.5 left-3 size-4 opacity-60" />
                  <input
                    value={textOr(form.url, "")}
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="https://"
                    onChange={(event) => {
                      setLinkState("idle");
                      setLinkError(null);
                      lastParsed.current = "";
                      setForm({ ...form, url: event.target.value });
                    }}
                    onBlur={(event) => {
                      const canonical = canonicalUrl(event.currentTarget.value);
                      if (canonical) {
                        setForm((current) => ({ ...current, url: canonical }));
                        void pull(canonical, false);
                        return;
                      }
                      if (event.currentTarget.value.trim()) markLinkError("Некорректная ссылка");
                    }}
                    onPaste={(event) => {
                      const text = event.clipboardData.getData("text");
                      if (!text.trim()) return;
                      event.preventDefault();
                      const canonical = canonicalUrl(text);
                      if (!canonical) {
                        setForm((current) => ({ ...current, url: text.trim() }));
                        markLinkError("Некорректная ссылка");
                        return;
                      }
                      setForm((current) => ({ ...current, url: canonical }));
                      void pull(canonical, false);
                    }}
                    className={`field url-field ${linkState === "error" ? "url-field-bad" : ""}`}
                    aria-invalid={linkState === "error"}
                  />
                  <span className="url-mark">
                    {linkState === "loading" ? <span className="photo-spinner" role="status" aria-label="Проверяем ссылку" /> : null}
                    {linkState === "ok" ? <Check className="size-4 url-mark-ok" aria-label="Ссылка обработана" /> : null}
                    {linkState === "error" ? <X className="size-4 url-mark-bad" aria-label="Ссылку не удалось обработать" /> : null}
                  </span>
                </span>
                <button
                  type="button"
                  className="find-btn"
                  disabled={parsing}
                  onClick={() => void pull(form.url, true)}
                >
                  {parsing ? "…" : "Найти"}
                </button>
              </span>
              {linkError ? <span className="url-error">{linkError}</span> : null}
            </label>
          ) : null}

          <label className="block">
            <span className="label">Название</span>
            <input
              required
              value={textOr(form.title, "")}
              maxLength={180}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              className="field"
            />
          </label>

          <div className="photo-block">
            <span className="label">Фотография</span>
            <div className="photo-preview glass">
              {form.image ? (
                <span className="thumb thumb-fallback photo-preview__img">
                  <Thumb src={form.image} kind={form.kind} priority />
                </span>
              ) : (
                <span className="photo-empty" aria-hidden="true">
                  <ImageIcon className="size-5" />
                </span>
              )}
              <div className="photo-preview__actions">
                <button type="button" className="find-btn" onClick={() => fileRef.current?.click()}>
                  <ImagePlus className="size-4" /> {form.image ? "Изменить" : "Добавить"}
                </button>
                {form.image ? (
                  <button type="button" className="icon-btn" aria-label="Удалить фото" onClick={() => void clearImage()}>
                    <Trash2 className="size-4" />
                  </button>
                ) : null}
              </div>
            </div>
            {photoError ? <span className="url-error">{photoError}</span> : null}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void onPickFile(file);
              }}
            />
          </div>

          {priceOpen ? (
            <div className="price-block">
              <div className="price-row">
                <label className="min-w-0 flex-1">
                  <span className="label">{form.kind === "trip" ? "Бюджет" : "Цена"}</span>
                  <input
                    inputMode="decimal"
                    value={textOr(form.price, "")}
                    placeholder="Сумма"
                    onChange={(event) => setForm({ ...form, price: event.target.value, priceAuto: false })}
                    className="field tabular-nums"
                  />
                </label>
                <label className="currency-field">
                  <span className="label">Валюта</span>
                  <select
                    className="field"
                    value={form.currency}
                    onChange={(event) => setForm({ ...form, currency: event.target.value as Currency })}
                  >
                    {CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {currencyLabel(code)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                type="button"
                className="add-price"
                onClick={() => {
                  setPriceOpen(false);
                  setForm((current) => ({ ...current, price: "", priceAuto: false }));
                }}
              >
                Убрать цену
              </button>
            </div>
          ) : (
            <button type="button" className="add-price" onClick={() => setPriceOpen(true)}>
              <Plus className="size-4" /> Цена
            </button>
          )}

          <label className="block">
            <span className="label">Приоритет</span>
            <div className="priority-row">
              {PRIORITIES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`priority-chip priority-${p.id}`}
                  aria-pressed={form.priority === p.id}
                  onClick={() => setForm({ ...form, priority: p.id })}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </label>

          <div className="savings-line">
            <button
              type="button"
              className="switch switch-compact"
              role="switch"
              aria-checked={form.savingsEnabled}
              onClick={() =>
                setForm((current) => ({
                  ...current,
                  savingsEnabled: !current.savingsEnabled,
                  savedAmount: textOr(current.savedAmount, "0"),
                }))
              }
            >
              <span>Копить</span>
              <span className="knob-track" data-on={form.savingsEnabled}>
                <span className="knob" />
              </span>
            </button>

            {form.savingsEnabled ? (
              <div className="savings-fields">
                <label>
                  <span className="label">Уже накоплено</span>
                  <input
                    inputMode="decimal"
                    className="field tabular-nums"
                    value={textOr(form.savedAmount, "")}
                    placeholder="0"
                    onChange={(e) => setForm({ ...form, savedAmount: e.target.value })}
                  />
                </label>
                <label>
                  <span className="label">Срок</span>
                  <input
                    type="date"
                    className="field field-date"
                    value={dateOrEmpty(form.deadline)}
                    onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                  />
                </label>
              </div>
            ) : null}
          </div>

          {form.kind === "trip" ? (
            <>
              <div className="price-row">
                <label className="min-w-0 flex-1">
                  <span className="label">Страны</span>
                  <input
                    className="field"
                    placeholder="Италия"
                    value={form.countries}
                    onChange={(e) => setForm({ ...form, countries: e.target.value })}
                  />
                </label>
                <label className="min-w-0 flex-1">
                  <span className="label">Города</span>
                  <input
                    className="field"
                    placeholder="Рим, Комо"
                    value={form.cities}
                    onChange={(e) => setForm({ ...form, cities: e.target.value })}
                  />
                </label>
              </div>
              <div className="price-row">
                <label className="min-w-0 flex-1">
                  <span className="label">Начало</span>
                  <input
                    type="date"
                    className="field field-date"
                    value={dateOrEmpty(form.startDate)}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  />
                </label>
                <label className="min-w-0 flex-1">
                  <span className="label">Конец</span>
                  <input
                    type="date"
                    className="field field-date"
                    value={dateOrEmpty(form.endDate)}
                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  />
                </label>
              </div>
            </>
          ) : null}

          {form.kind === "venue" || form.kind === "place" ? (
            <label className="block">
              <span className="label">Адрес / локация</span>
              <input
                className="field"
                value={textOr(form.location, "")}
                placeholder="Город, район или адрес"
                onChange={(e) => setForm({ ...form, location: e.target.value })}
              />
            </label>
          ) : null}

          {form.kind === "event" ? (
            <label className="block">
              <span className="label">Дата события</span>
              <input
                type="date"
                className="field field-date"
                value={dateOrEmpty(form.eventDate)}
                onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
              />
            </label>
          ) : null}

          <label className="block">
            <span className="label">Подборка</span>
            <select
              className="field"
              value={form.collectionId ?? ""}
              onChange={(e) => setForm({ ...form, collectionId: e.target.value || null })}
            >
              <option value="">Без подборки</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="label">Заметка</span>
            <textarea
              value={textOr(form.note, "")}
              maxLength={500}
              rows={3}
              placeholder="Для себя"
              onChange={(event) => setForm({ ...form, note: event.target.value })}
              className="field"
            />
          </label>

          <button type="submit" className="save">
            <Check className="size-5" /> Сохранить
          </button>
          <button type="button" className="cancel" onClick={dismiss}>
            Отмена
          </button>
        </form>
      </div>
    </div>
  );
}

function textOr(value: string | null | undefined, fallback: string): string {
  if (value == null) return fallback;
  const text = String(value);
  if (text === "undefined" || text === "null") return fallback;
  return text;
}

function dateOrEmpty(value: string | null | undefined): string {
  const text = textOr(value, "");
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function cleanDraft(draft: WishDraft): WishDraft {
  return {
    ...draft,
    url: textOr(draft.url, ""),
    title: textOr(draft.title, ""),
    price: textOr(draft.price, ""),
    note: textOr(draft.note, ""),
    savedAmount: textOr(draft.savedAmount, "0"),
    targetAmount: textOr(draft.targetAmount, ""),
    deadline: dateOrEmpty(draft.deadline),
    countries: textOr(draft.countries, ""),
    cities: textOr(draft.cities, ""),
    startDate: dateOrEmpty(draft.startDate),
    endDate: dateOrEmpty(draft.endDate),
    location: textOr(draft.location, ""),
    eventDate: dateOrEmpty(draft.eventDate),
  };
}

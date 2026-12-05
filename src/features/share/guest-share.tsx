import { useEffect, useState } from "react";
import { Toaster, toast } from "sonner";
import { kindLabel } from "@/lib/kinds";
import { formatMoney, parseAmount } from "@/lib/money";
import type { SharedChecklist, SharedPayload, SharedWish } from "@/lib/share-payload";
import { ShareApiError, getSharedResource, updateSharedResource } from "@/services/share-api";

type Phase =
  | { kind: "loading" }
  | { kind: "closed" }
  | { kind: "offline" }
  | { kind: "ready"; resource: Awaited<ReturnType<typeof getSharedResource<SharedPayload>>> };

export function GuestShare({ token }: { token: string | null }) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [draft, setDraft] = useState<SharedPayload | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      setPhase({ kind: "closed" });
      return;
    }
    let alive = true;
    setPhase({ kind: "loading" });
    getSharedResource<SharedPayload>(token)
      .then((resource) => {
        if (!alive) return;
        setDraft(resource.payload);
        setConflict(false);
        setPhase({ kind: "ready", resource });
      })
      .catch((error: unknown) => {
        if (!alive) return;
        if (error instanceof ShareApiError && (error.status === 404 || error.status === 410)) {
          setPhase({ kind: "closed" });
          return;
        }
        setPhase({ kind: "offline" });
      });
    return () => {
      alive = false;
    };
  }, [token]);

  async function reload() {
    if (!token) return;
    setBusy(true);
    try {
      const resource = await getSharedResource<SharedPayload>(token);
      setDraft(resource.payload);
      setConflict(false);
      setPhase({ kind: "ready", resource });
    } catch {
      setPhase({ kind: "closed" });
    } finally {
      setBusy(false);
    }
  }

  async function save(next: SharedPayload) {
    if (!token || phase.kind !== "ready" || phase.resource.permission !== "edit") return;
    setBusy(true);
    try {
      const updated = await updateSharedResource(token, { ...next, updatedAt: Date.now() }, phase.resource.revision);
      setDraft(updated.payload);
      setPhase({ kind: "ready", resource: updated });
      setConflict(false);
      toast.success("Сохранено");
    } catch (error) {
      if (error instanceof ShareApiError && error.status === 409) {
        setConflict(true);
        return;
      }
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="overlay-frame overlay-frame--screen">
        <div className="wish-screen" role="main">
          <header className="wish-screen__bar">
            <span />
            <h2 className="wish-screen__heading">Общий доступ</h2>
            <span />
          </header>
          <div className="wish-screen__body">
            {phase.kind === "loading" ? <p className="share-note">Открываем общий доступ…</p> : null}
            {phase.kind === "closed" ? (
              <div className="share-closed">
                <h1>Доступ закрыт или ссылка недействительна</h1>
                <p>Попросите новую ссылку у владельца.</p>
              </div>
            ) : null}
            {phase.kind === "offline" ? (
              <div className="share-closed">
                <h1>Не удалось открыть общий доступ</h1>
                <p>Проверьте соединение и попробуйте ещё раз.</p>
              </div>
            ) : null}
            {phase.kind === "ready" && draft ? (
              <GuestBody
                permission={phase.resource.permission}
                payload={draft}
                busy={busy}
                conflict={conflict}
                onChange={setDraft}
                onSave={() => void save(draft)}
                onReload={() => void reload()}
              />
            ) : null}
          </div>
        </div>
      </div>
      <Toaster position="top-center" />
    </>
  );
}

function GuestBody({
  permission,
  payload,
  busy,
  conflict,
  onChange,
  onSave,
  onReload,
}: {
  permission: "view" | "edit";
  payload: SharedPayload;
  busy: boolean;
  conflict: boolean;
  onChange: (payload: SharedPayload) => void;
  onSave: () => void;
  onReload: () => void;
}) {
  const editing = permission === "edit";
  const title = "items" in payload ? payload.title : payload.title;
  return (
    <div className="share-guest">
      <p className="share-guest-banner">Вам открыли доступ к «{title}»</p>
      <p className="share-note">{editing ? "Можно редактировать этот объект." : "Только просмотр."}</p>
      {"items" in payload ? (
        <ChecklistGuest payload={payload} editing={editing} onChange={onChange} />
      ) : (
        <WishGuest payload={payload} editing={editing} onChange={onChange} />
      )}
      {conflict ? (
        <div className="share-conflict">
          <p>Объект изменился на другом устройстве.</p>
          <button type="button" className="save" disabled={busy} onClick={onReload}>
            Обновить данные
          </button>
        </div>
      ) : null}
      {editing && !conflict ? (
        <button type="button" className="save" disabled={busy} onClick={onSave}>
          Сохранить
        </button>
      ) : null}
    </div>
  );
}

function WishGuest({
  payload,
  editing,
  onChange,
}: {
  payload: SharedWish;
  editing: boolean;
  onChange: (payload: SharedPayload) => void;
}) {
  const image = payload.image && /^https?:\/\//i.test(payload.image) ? payload.image : null;
  return (
    <>
      {image ? (
        <div className="wish-screen__photo">
          <img src={image} alt="" className="wish-screen__photo-img" referrerPolicy="no-referrer" />
        </div>
      ) : null}
      {editing ? (
        <label className="label">
          Название
          <input className="field" value={payload.title} maxLength={180} onChange={(event) => onChange({ ...payload, title: event.target.value })} />
        </label>
      ) : (
        <h1 className="wish-screen__title">{payload.title}</h1>
      )}
      <div className="wish-screen__tags">
        <span className="chip">{kindLabel(payload.kind)}</span>
      </div>
      <p className="share-note">{payload.price != null ? formatMoney(payload.price, payload.currency) : "Цена не указана"}</p>
      {editing ? (
        <>
          <label className="label">
            Цена
            <input
              className="field"
              inputMode="decimal"
              value={payload.price ?? ""}
              onChange={(event) => onChange({ ...payload, price: parseAmount(event.target.value) })}
            />
          </label>
          <label className="label">
            Заметка
            <textarea className="field" rows={3} maxLength={500} value={payload.note} onChange={(event) => onChange({ ...payload, note: event.target.value })} />
          </label>
          <label className="label">
            Ссылка
            <input className="field" value={payload.url} onChange={(event) => onChange({ ...payload, url: event.target.value })} />
          </label>
          <label className="label">
            Локация
            <input className="field" maxLength={200} value={payload.location} onChange={(event) => onChange({ ...payload, location: event.target.value })} />
          </label>
        </>
      ) : (
        <>
          {payload.note ? <p className="wish-note">{payload.note}</p> : null}
          {payload.location ? <p className="share-note">{payload.location}</p> : null}
          {payload.url ? (
            <a className="wish-screen__link" href={payload.url} target="_blank" rel="noopener noreferrer">
              Открыть ссылку
            </a>
          ) : null}
        </>
      )}
    </>
  );
}

function ChecklistGuest({
  payload,
  editing,
  onChange,
}: {
  payload: SharedChecklist;
  editing: boolean;
  onChange: (payload: SharedPayload) => void;
}) {
  const done = payload.items.filter((item) => item.done).length;
  function patch(items: SharedChecklist["items"], title = payload.title) {
    onChange({ ...payload, title, items });
  }
  return (
    <>
      {editing ? (
        <label className="label">
          Название
          <input className="field" value={payload.title} maxLength={80} onChange={(event) => patch(payload.items, event.target.value)} />
        </label>
      ) : (
        <h1 className="wish-screen__title">{payload.title}</h1>
      )}
      <p className="share-note">
        {done} из {payload.items.length}
      </p>
      <ul className="check-items">
        {payload.items.map((item) => (
          <li key={item.id} className={item.done ? "is-done" : ""}>
            {editing ? (
              <button
                type="button"
                className={`check-dot ${item.done ? "is-on" : ""}`}
                aria-pressed={item.done}
                aria-label={item.done ? "Снять отметку" : "Отметить пункт"}
                onClick={() => patch(payload.items.map((entry) => (entry.id === item.id ? { ...entry, done: !entry.done } : entry)))}
              >
                <span aria-hidden="true">{item.done ? "✓" : ""}</span>
              </button>
            ) : (
              <span className={`check-dot ${item.done ? "is-on" : ""}`} aria-hidden="true">
                <span>{item.done ? "✓" : ""}</span>
              </span>
            )}
            <div className="check-copy">
              {editing ? (
                <input
                  className="field"
                  value={item.text}
                  maxLength={240}
                  onChange={(event) =>
                    patch(payload.items.map((entry) => (entry.id === item.id ? { ...entry, text: event.target.value } : entry)))
                  }
                />
              ) : (
                <p className="check-text">{item.text}</p>
              )}
              {item.note && !editing ? <p className="check-note-preview">{item.note}</p> : null}
            </div>
            {editing ? (
              <button type="button" className="check-more" aria-label="Удалить пункт" onClick={() => patch(payload.items.filter((entry) => entry.id !== item.id))}>
                ×
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {editing ? (
        <button
          type="button"
          className="share-secondary"
          onClick={() => {
            const now = Date.now();
            patch([
              ...payload.items,
              { id: crypto.randomUUID(), text: "Новый пункт", note: "", done: false, order: payload.items.length, createdAt: now, updatedAt: now },
            ]);
          }}
        >
          Добавить пункт
        </button>
      ) : null}
    </>
  );
}

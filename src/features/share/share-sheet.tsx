import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
  findActiveShare,
  markShareRevoked,
  putShareRecord,
} from "@/database/wishlist-db";
import { attachMediaUrl, localChangesSinceSync, type SharedPayload } from "@/lib/share-payload";
import { buildShareUrl } from "@/lib/share-link";
import {
  ShareApiError,
  createShare,
  getSharedResource,
  revokeShare,
  sendShareLink,
  shareApiConfigured,
  shareMediaUrl,
  updateSharedResource,
  uploadShareImage,
} from "@/services/share-api";
import type { SharePermission, ShareRecord } from "@/types/share";

export function ShareAccessSheet({
  entityType,
  entityId,
  title,
  typeLabel,
  localUpdatedAt,
  onClose,
  buildPayload,
  applyServerPayload,
}: {
  entityType: "wish" | "checklist";
  entityId: string;
  title: string;
  typeLabel: string;
  localUpdatedAt: number;
  onClose: () => void;
  buildPayload: () => Promise<{ payload: SharedPayload; media: Blob | null }>;
  applyServerPayload: (payload: SharedPayload) => Promise<void>;
}) {
  const [record, setRecord] = useState<ShareRecord | null>(null);
  const [ready, setReady] = useState(false);
  const [permission, setPermission] = useState<SharePermission>("view");
  const [busy, setBusy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState<{ payload: SharedPayload; revision: number } | null>(null);

  useEffect(() => {
    let alive = true;
    findActiveShare(entityType, entityId)
      .then((row) => {
        if (!alive) return;
        setRecord(row);
        if (row) setPermission(row.permission);
      })
      .catch(() => {
        if (alive) setError("Не удалось прочитать локальную ссылку");
      })
      .finally(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, [entityType, entityId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  async function publish(existing: ShareRecord | null, nextPermission: SharePermission) {
    if (!shareApiConfigured()) {
      setError("Не настроен сервер общего доступа");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const built = await buildPayload();
      let payload = built.media ? clearMedia(built.payload) : built.payload;
      let saved = existing;
      let revision = existing?.lastSyncedRevision ?? 0;
      let ownerKey = existing?.ownerKey ?? "";
      let token = existing?.token ?? "";
      if (!saved) {
        const created = await createShare({ entityType, permission: nextPermission, payload });
        ownerKey = created.ownerKey;
        token = created.token;
        revision = created.revision;
        saved = {
          id: created.id,
          entityType,
          entityId,
          ownerKey,
          token,
          permission: created.permission,
          createdAt: Date.now(),
          lastSyncedRevision: revision,
          lastSyncedAt: Date.now(),
          revokedAt: null,
        };
        await putShareRecord(saved);
        setRecord(saved);
      }
      if (built.media) {
        await uploadShareImage(saved.id, ownerKey, built.media);
        payload = attachMediaUrl(payload, shareMediaUrl(token));
        const updated = await updateSharedResource(token, payload, revision, ownerKey);
        revision = updated.revision;
      } else if (existing) {
        const updated = await updateSharedResource(token, payload, revision, ownerKey);
        revision = updated.revision;
      }
      const next: ShareRecord = { ...saved, lastSyncedRevision: revision, lastSyncedAt: Date.now(), revokedAt: null };
      await putShareRecord(next);
      setRecord(next);
      setConflict(null);
      toast.success(existing ? "Общая версия обновлена" : "Ссылка создана");
    } catch (caught) {
      if (caught instanceof ShareApiError && caught.status === 409 && existing) {
        try {
          await openConflict(existing);
        } catch (inner) {
          setError(inner instanceof Error ? inner.message : "Не удалось сравнить версии");
        }
        return;
      }
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить общий доступ");
    } finally {
      setBusy(false);
    }
  }

  async function openConflict(current: ShareRecord) {
    const remote = await getSharedResource<SharedPayload>(current.token);
    setConflict({ payload: remote.payload, revision: remote.revision });
    setError("Общая версия изменилась. Выберите, какую оставить.");
  }

  async function pull() {
    if (!record) return;
    setBusy(true);
    setError("");
    try {
      const remote = await getSharedResource<SharedPayload>(record.token);
      if (localChangesSinceSync(localUpdatedAt, record.lastSyncedAt)) {
        setConflict({ payload: remote.payload, revision: remote.revision });
        setError("На устройстве есть более новые правки. Выберите версию.");
        return;
      }
      await applyServerPayload(remote.payload);
      const next = { ...record, lastSyncedRevision: remote.revision, lastSyncedAt: Date.now() };
      await putShareRecord(next);
      setRecord(next);
      setConflict(null);
      toast.success("Изменения загружены");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось синхронизировать");
    } finally {
      setBusy(false);
    }
  }

  async function keepServer() {
    if (!record || !conflict) return;
    setBusy(true);
    setError("");
    try {
      await applyServerPayload(conflict.payload);
      const next = { ...record, lastSyncedRevision: conflict.revision, lastSyncedAt: Date.now() };
      await putShareRecord(next);
      setRecord(next);
      setConflict(null);
      toast.success("Оставлена общая версия");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось применить общую версию");
    } finally {
      setBusy(false);
    }
  }

  async function keepLocal() {
    if (!record || !conflict) return;
    setBusy(true);
    setError("");
    try {
      const built = await buildPayload();
      let payload = built.payload;
      if (built.media) {
        await uploadShareImage(record.id, record.ownerKey, built.media);
        payload = attachMediaUrl(clearMedia(payload), shareMediaUrl(record.token));
      }
      const updated = await updateSharedResource(record.token, payload, conflict.revision, record.ownerKey);
      const next = { ...record, lastSyncedRevision: updated.revision, lastSyncedAt: Date.now() };
      await putShareRecord(next);
      setRecord(next);
      setConflict(null);
      toast.success("Общая версия заменена вашей");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось отправить вашу версию");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!record) return;
    try {
      await navigator.clipboard.writeText(buildShareUrl(record.token, window.location.href));
      toast.success("Ссылка скопирована");
    } catch {
      setError("Не удалось скопировать ссылку");
    }
  }

  async function send() {
    if (!record) return;
    try {
      const result = await sendShareLink(record.token, title);
      if (result === "copied") toast.success("Ссылка скопирована");
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setError("Не удалось отправить ссылку");
    }
  }

  async function revoke() {
    if (!record) return;
    setBusy(true);
    setError("");
    try {
      try {
        await revokeShare(record.id, record.ownerKey);
      } catch (caught) {
        if (!(caught instanceof ShareApiError) || caught.status !== 404) throw caught;
      }
      await markShareRevoked(record.id);
      setRecord(null);
      setConflict(null);
      setConfirmRevoke(false);
      toast.success("Доступ отозван");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось отозвать доступ");
    } finally {
      setBusy(false);
    }
  }

  const created = record ? new Date(record.createdAt).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "";

  return createPortal(
    <div className="sheet-root share-sheet-root">
      <button type="button" className="backdrop" aria-label="Закрыть" onClick={onClose} />
      <div className="sheet rise share-sheet" role="dialog" aria-modal="true" aria-labelledby="share-sheet-title">
        <div className="handle" />
        <h2 id="share-sheet-title">Общий доступ</h2>
        <div className="share-entity">
          <small>{typeLabel}</small>
          <strong>{title}</strong>
        </div>
        {!ready ? <p className="share-note">Загрузка…</p> : null}
        {ready && !record ? (
          <>
            <div className="share-perms" role="radiogroup" aria-label="Уровень доступа">
              <button type="button" className={permission === "view" ? "is-on" : ""} aria-pressed={permission === "view"} onClick={() => setPermission("view")}>
                <strong>Просмотр</strong>
                <small>Ссылку можно открыть, но нельзя ничего менять.</small>
              </button>
              <button type="button" className={permission === "edit" ? "is-on" : ""} aria-pressed={permission === "edit"} onClick={() => setPermission("edit")}>
                <strong>Редактирование</strong>
                <small>По ссылке можно менять только этот объект.</small>
              </button>
            </div>
            <p className="share-warn">Любой, кому перешлют ссылку, получит тот же доступ. Она не привязана к аккаунту.</p>
            {shareApiConfigured() ? null : (
              <p className="share-warn">Сервер общего доступа ещё не подключён. Ссылка заработает после настройки адреса API.</p>
            )}
            <button type="button" className="save" disabled={busy} onClick={() => void publish(null, permission)}>
              Создать ссылку
            </button>
          </>
        ) : null}
        {record ? (
          <div className="share-actions">
            <p className="share-status">
              Доступ активен
              <span>{record.permission === "edit" ? "Редактирование" : "Просмотр"} · {created}</span>
            </p>
            <p className="share-warn">Ссылку можно переслать дальше: у получателя будет тот же доступ к этому объекту.</p>
            <button type="button" className="save" disabled={busy} onClick={() => void send()}>
              Отправить
            </button>
            <button type="button" className="share-secondary" disabled={busy} onClick={() => void copyLink()}>
              Копировать ссылку
            </button>
            <button type="button" className="share-secondary" disabled={busy} onClick={() => void pull()}>
              Синхронизировать изменения
            </button>
            <button type="button" className="share-secondary" disabled={busy} onClick={() => void publish(record, record.permission)}>
              Обновить общую версию
            </button>
            {confirmRevoke ? (
              <button type="button" className="save save-danger" disabled={busy} onClick={() => void revoke()}>
                Да, отозвать
              </button>
            ) : (
              <button type="button" className="share-secondary share-secondary--danger" disabled={busy} onClick={() => setConfirmRevoke(true)}>
                Отозвать доступ
              </button>
            )}
          </div>
        ) : null}
        {conflict ? (
          <div className="share-conflict">
            <button type="button" className="share-secondary" disabled={busy} onClick={() => void keepLocal()}>
              Оставить версию на устройстве
            </button>
            <button type="button" className="share-secondary" disabled={busy} onClick={() => void keepServer()}>
              Взять общую версию
            </button>
          </div>
        ) : null}
        {error ? <p className="url-error">{error}</p> : null}
      </div>
    </div>,
    document.body,
  );
}

function clearMedia(payload: SharedPayload): SharedPayload {
  if ("items" in payload) return { ...payload, coverImage: null };
  return { ...payload, image: null };
}

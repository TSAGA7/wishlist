import { handleShareRequest, type MediaBucket, type ShareDb, type ShareRow } from "./route.ts";
import { parseAllowedOrigins } from "./validate.ts";

interface D1Prepared {
  bind(...values: unknown[]): D1Prepared;
  first<T>(): Promise<T | null>;
  run(): Promise<{ success: boolean; meta: { changes?: number } }>;
}

interface D1Database {
  prepare(sql: string): D1Prepared;
}

interface R2Bucket {
  put(key: string, value: Blob, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string } } | null>;
  delete(key: string): Promise<void>;
}

export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  ALLOWED_ORIGINS: string;
}

function database(db: D1Database): ShareDb {
  return {
    async insert(row: ShareRow) {
      await db
        .prepare(
          `INSERT INTO shares (id,token_hash,owner_key_hash,entity_type,permission,payload_json,revision,created_at,updated_at,revoked_at)
           VALUES (?,?,?,?,?,?,?,?,?,NULL)`,
        )
        .bind(
          row.id,
          row.token_hash,
          row.owner_key_hash,
          row.entity_type,
          row.permission,
          row.payload_json,
          row.revision,
          row.created_at,
          row.updated_at,
        )
        .run();
    },
    findByTokenHash(hash) {
      return db.prepare("SELECT * FROM shares WHERE token_hash = ? LIMIT 1").bind(hash).first<ShareRow>();
    },
    findById(id) {
      return db.prepare("SELECT * FROM shares WHERE id = ? LIMIT 1").bind(id).first<ShareRow>();
    },
    async updatePayload(id, payload, revision, now) {
      const result = await db
        .prepare(
          "UPDATE shares SET payload_json = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ? AND revoked_at IS NULL",
        )
        .bind(payload, now, id, revision)
        .run();
      return Boolean(result.success) && (result.meta.changes ?? 0) > 0;
    },
    async revoke(id, now) {
      await db.prepare("UPDATE shares SET revoked_at = ?, updated_at = ? WHERE id = ?").bind(now, now, id).run();
    },
  };
}

function media(bucket: R2Bucket): MediaBucket {
  return {
    async put(key, bytes, contentType) {
      const copy = new Uint8Array(bytes);
      await bucket.put(key, new Blob([copy], { type: contentType }), { httpMetadata: { contentType } });
    },
    async get(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      return {
        bytes: new Uint8Array(await new Response(object.body).arrayBuffer()),
        contentType: object.httpMetadata?.contentType || "application/octet-stream",
      };
    },
    delete(key) {
      return bucket.delete(key);
    },
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleShareRequest(request, { db: database(env.DB), media: media(env.MEDIA) }, parseAllowedOrigins(env.ALLOWED_ORIGINS || ""));
  },
};

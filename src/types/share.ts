export type ShareEntityType = "wish" | "checklist";
export type SharePermission = "view" | "edit";

/** Local owner record. The token and ownerKey never go into a JSON backup. */
export interface ShareRecord {
  id: string;
  entityType: ShareEntityType;
  entityId: string;
  ownerKey: string;
  token: string;
  permission: SharePermission;
  createdAt: number;
  lastSyncedRevision: number;
  /** Device time of the last successful pull or push. Compared with the entity's updatedAt. */
  lastSyncedAt: number;
  revokedAt: number | null;
}

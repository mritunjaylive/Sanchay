# Trash Retention — Phase B Design Note (Server Purge & Sync Coordination)

> **Status:** Design note only (not implemented in this pass). Phase A implements local Recently Deleted browsing, safe restore, local permanent purge, and 90-day local retention cleanup in IndexedDB.

## Goal

Allow soft-deleted transaction tombstones older than a retention cutoff (e.g. `now() - interval '90 days'`)—or explicitly emptied by the user—to be permanently removed on Supabase PostgreSQL without breaking multi-device delta sync or resurrecting deleted rows on stale clients.

## 1. Proposed RPC: `purge_old_deleted_transactions(cutoff timestamptz)`

```sql
CREATE OR REPLACE FUNCTION public.purge_old_deleted_transactions(
  p_cutoff timestamptz DEFAULT (now() - interval '90 days'),
  p_transaction_ids uuid[] DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_deleted_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Enforce a minimum server retention floor for automatic sweeps unless explicit IDs are requested
  IF p_transaction_ids IS NULL AND p_cutoff > (now() - interval '1 day') THEN
    RAISE EXCEPTION 'Cutoff cannot be more recent than 24 hours for bulk sweeps';
  END IF;

  WITH purged AS (
    DELETE FROM public.transactions t
    WHERE t.user_id = v_user_id
      AND t.deleted_at IS NOT NULL
      AND (
        (p_transaction_ids IS NOT NULL AND t.id = ANY(p_transaction_ids))
        OR (p_transaction_ids IS NULL AND t.deleted_at <= p_cutoff)
      )
    RETURNING t.id
  )
  SELECT count(*) INTO v_deleted_count FROM purged;

  RETURN v_deleted_count;
END;
$$;
```

### Child Tables & FK Cascade
- `transaction_splits`, `transaction_tags`, and `attachments` should either declare `ON DELETE CASCADE` on `transaction_id` or be explicitly deleted inside the same RPC before `transactions` (along with scheduling asynchronous Storage object cleanup for attachment paths in Supabase Storage).
- Restrict execution: `REVOKE ALL ON FUNCTION public.purge_old_deleted_transactions(timestamptz, uuid[]) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.purge_old_deleted_transactions(timestamptz, uuid[]) TO authenticated;`.
- Running as `SECURITY INVOKER` preserves existing PostgreSQL Row-Level Security policies (`user_id = auth.uid()`) automatically; a background `pg_cron` job for inactive accounts (if added later) would require `SECURITY DEFINER` with `SET search_path = public` and an internal service check.

## 2. Sync Pull Cursor & `reset_required` Implications

- **Normal delta sync:** Each device stores `syncState.cursor` (`server_seq`). Once tombstones (`deleted_at IS NOT NULL`) are purged after 90 days, active devices whose `cursor` is already past those rows' `server_seq` are unaffected.
- **Preventing stale-client resurrection:** Look at `syncEngine.ts` (`pullTable`): if a dormant device comes online with `cursor` older than the oldest un-purged tombstone watermark (a per-user `min_retained_server_seq` or `last_purged_at` threshold stored in `profiles` / `sync_metadata`), the server pull RPC should return `reset_required: true`.
- On `reset_required: true`, `syncEngine.ts` pulls all active rows + surviving tombstones from cursor `0` (`resetSeenIds`), and `reconcileAfterReset(table, resetSeenIds)` deletes any local rows not present in `resetSeenIds` (unless they have pending local `outbox` mutations).
- **Important edge case with `syncEngine` push:** If a device modifies or deletes an already-purged UUID offline, server `upsert`/`delete` should ignore no-op deletes cleanly and reject stale `UPDATE`s on missing rows rather than recreating orphan tombstones without user intent.

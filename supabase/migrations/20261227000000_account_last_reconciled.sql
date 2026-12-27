-- ============================================================================
-- Sanchay: Account last reconciled timestamp (`public.accounts.last_reconciled_at`)
--
-- Records when an account balance was last explicitly reconciled (including
-- when the actual balance already matched and no adjustment row was created).
-- Updates public.sync_table_columns() so sync_push writes last_reconciled_at.
-- RLS policies on public.accounts already enforce user_id = auth.uid() and
-- non-banned checks; direct client DML remains revoked (sync_push only).
-- ============================================================================

alter table public.accounts
  add column if not exists last_reconciled_at timestamptz null;

comment on column public.accounts.last_reconciled_at is
  'UTC timestamp when the user last explicitly reconciled this account balance.';

create or replace function public.sync_table_columns()
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select '{
    "profiles": ["id","user_id","display_name","base_currency","locale","time_zone","theme","accent","default_account_id","hide_balances","week_start","month_start_day","onboarded_at","notification_prefs","created_at","updated_at","deleted_at","server_seq","version"],
    "accounts": ["id","user_id","name","kind","currency","opening_balance_minor","opening_billed_minor","opening_date","icon","color","sort_order","archived_at","exclude_from_net_worth","credit_limit_minor","statement_day","due_day","current_value_minor","valued_at","last_reconciled_at","note","created_at","updated_at","deleted_at","server_seq","version"],
    "loan_terms": ["id","user_id","account_id","direction","counterparty","principal_minor","annual_rate_bps","tenure_months","start_date","first_emi_date","emi_minor","payment_day","interest_category_id","rate_type","created_at","updated_at","deleted_at","server_seq","version"],
    "categories": ["id","user_id","name","kind","parent_id","icon","color","sort_order","archived_at","system_key","created_at","updated_at","deleted_at","server_seq","version"],
    "tags": ["id","user_id","name","color","created_at","updated_at","deleted_at","server_seq","version"],
    "categorization_rules": ["id","user_id","name","match_field","match_type","pattern","target_type","category_id","account_id","tag_ids","priority","enabled","created_at","updated_at","deleted_at","server_seq","version"],
    "people": ["id","user_id","name","phone","note","created_at","updated_at","deleted_at","server_seq","version"],
    "person_entries": ["id","user_id","person_id","direction","amount_minor","occurred_on","occurred_time","note","source","import_key","import_batch_id","created_at","updated_at","deleted_at","server_seq","version"],
    "recurring_rules": ["id","user_id","title","type","account_id","to_account_id","amount_minor","category_id","payee","note","freq","interval","by_weekday","by_month_day","start_date","end_date","max_count","mode","remind_days_before","paused_at","created_at","updated_at","deleted_at","server_seq","version"],
    "recurring_overrides": ["id","user_id","rule_id","occurrence_date","action","new_date","new_amount_minor","created_at","updated_at","deleted_at","server_seq","version"],
    "goals": ["id","user_id","name","target_minor","currency","target_date","icon","color","linked_account_id","completed_at","created_at","updated_at","deleted_at","server_seq","version"],
    "goal_contributions": ["id","user_id","goal_id","amount_minor","occurred_on","note","created_at","updated_at","deleted_at","server_seq","version"],
    "transactions": ["id","user_id","type","account_id","amount_minor","occurred_on","occurred_time","category_id","to_account_id","to_amount_minor","payee","note","payment_method","fx_rate","base_amount_minor","recurring_rule_id","recurring_occurrence_date","person_id","iou_direction","source","adjustment_sign","created_at","updated_at","deleted_at","server_seq","version"],
    "transaction_tags": ["id","user_id","transaction_id","tag_id","created_at","updated_at","deleted_at","server_seq","version"],
    "transaction_splits": ["id","user_id","transaction_id","category_id","amount_minor","note","created_at","updated_at","deleted_at","server_seq","version"],
    "attachments": ["id","user_id","transaction_id","storage_path","mime_type","size_bytes","width","height","upload_state","created_at","updated_at","deleted_at","server_seq","version"],
    "budgets": ["id","user_id","category_id","amount_minor","effective_from","rollover","alert_thresholds","created_at","updated_at","deleted_at","server_seq","version"],
    "saved_filters": ["id","user_id","name","filter","created_at","updated_at","deleted_at","server_seq","version"],
    "notifications": ["id","user_id","kind","title","body","payload","read_at","dedupe_key","created_at","updated_at","deleted_at","server_seq","version"]
  }'::jsonb
$fn$;

comment on function public.sync_table_columns() is
  'Whitelist of columns sync_push may write, per synced table. supabase/tests/04_sync_columns.sql fails if it drifts from the real schema; update both whenever a synced table gains or loses a column.';

revoke all on function public.sync_table_columns() from public;
grant execute on function public.sync_table_columns() to authenticated, service_role;

-- ============================================================================
-- ROLLBACK (run manually if reverting this migration):
--
-- create or replace function public.sync_table_columns() ... (remove "last_reconciled_at" from "accounts");
-- alter table public.accounts drop column if exists last_reconciled_at;
-- ============================================================================

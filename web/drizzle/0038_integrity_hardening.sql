-- Integrity hardening (Phase B of the VPS move). Additive only: no table or column the app uses
-- is renamed, retyped or dropped, so the app and a later Neon import (restore 0000..0037, then
-- this file runs on the imported rows) keep working.
--
-- 1. Every table has created_at and updated_at. A trigger keeps a timestamptz updated_at current
--    unless the UPDATE sets it itself. Tables that store times as epoch-ms bigint keep those
--    columns; converting them comes later, area by area, together with the code that reads them.
-- 2. Columns that name a person in text (an email or a display name) get a <column>_user_id
--    link to public.users next to them, filled from the text by a trigger on every insert and
--    update, so the app needs no change. The text stays as the record of what was written.
-- 3. Every foreign key has an index on its column (joins and ON DELETE checks stay fast).
-- 4. CHECK constraints on the two text columns whose values the app defines.

-- 1. created_at / updated_at ------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.updated_at IS NOT DISTINCT FROM OLD.updated_at THEN
		NEW.updated_at := now();
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint

DO $$
DECLARE
	t record;
BEGIN
	FOR t IN
		SELECT c.oid, n.nspname AS schema_name, c.relname AS table_name
		FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE c.relkind = 'r' AND n.nspname IN ('public', 'valuation') AND c.relname <> 'schema_migrations'
	LOOP
		IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = t.oid AND attname = 'created_at' AND NOT attisdropped) THEN
			EXECUTE format('ALTER TABLE %I.%I ADD COLUMN created_at timestamptz NOT NULL DEFAULT now()', t.schema_name, t.table_name);
		END IF;
		IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = t.oid AND attname = 'updated_at' AND NOT attisdropped) THEN
			EXECUTE format('ALTER TABLE %I.%I ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now()', t.schema_name, t.table_name);
		END IF;
		-- Only where updated_at is a real timestamp (some older tables keep epoch-ms bigint).
		IF EXISTS (
			SELECT 1 FROM pg_attribute
			WHERE attrelid = t.oid AND attname = 'updated_at' AND NOT attisdropped AND atttypid = 'timestamptz'::regtype
		) AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = t.oid AND tgname = 'trg_set_updated_at') THEN
			EXECUTE format('CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON %I.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t.schema_name, t.table_name);
		END IF;
	END LOOP;
END;
$$;
--> statement-breakpoint

-- 2. Person columns -> users ------------------------------------------------------------------

-- The account a stored name or email refers to: email first, then display name, case-insensitive.
CREATE OR REPLACE FUNCTION public.user_id_for(person text) RETURNS integer LANGUAGE sql STABLE AS $$
	SELECT u.id FROM public.users u
	WHERE lower(u.email) = lower(btrim(person)) OR lower(u.display_name) = lower(btrim(person))
	ORDER BY (lower(u.email) = lower(btrim(person))) DESC, u.id
	LIMIT 1
$$;
--> statement-breakpoint

-- Trigger arguments: the text column, then its _user_id column.
CREATE OR REPLACE FUNCTION public.link_person_ref() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	person text := to_jsonb(NEW) ->> TG_ARGV[0];
BEGIN
	NEW := jsonb_populate_record(NEW, jsonb_build_object(TG_ARGV[1], CASE WHEN person IS NULL THEN NULL ELSE public.user_id_for(person) END));
	RETURN NEW;
END;
$$;
--> statement-breakpoint

DO $$
DECLARE
	ref text;
	schema_name text;
	table_name text;
	column_name text;
	link text;
BEGIN
	-- Append-only tables refuse every UPDATE; the one-time backfill is the only exception.
	ALTER TABLE public.thesis_versions DISABLE TRIGGER trg_forbid_version_update;
	FOREACH ref IN ARRAY ARRAY[
		'public.custom_notes.created_by',
		'public.custom_table_rows.created_by',
		'public.custom_tables.created_by',
		'public.guidance_notes.created_by',
		'public.guidance_notes.resolved_by',
		'public.health_checks.author',
		'public.observations.ingested_by',
		'public.sectors.created_by',
		'public.status_proposals.resolved_by',
		'public.thesis_scenarios.owner',
		'public.thesis_versions.authored_by',
		'valuation.company_notes.author',
		'valuation.coverage.assigned_by',
		'valuation.saved_valuations.updated_by',
		'valuation.valuation_status.set_by',
		'valuation.valuation_template_defaults.set_by',
		'valuation.valuation_templates.created_by',
		'valuation.valuation_templates.updated_by',
		'valuation.valuation_versions.saved_by',
		'valuation.watchlist_members.added_by',
		'valuation.watchlists.created_by'
	]
	LOOP
		schema_name := split_part(ref, '.', 1);
		table_name := split_part(ref, '.', 2);
		column_name := split_part(ref, '.', 3);
		link := column_name || '_user_id';
		EXECUTE format('ALTER TABLE %I.%I ADD COLUMN IF NOT EXISTS %I integer REFERENCES public.users(id) ON DELETE SET NULL',
			schema_name, table_name, link);
		EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I.%I (%I)', table_name || '_' || link || '_idx', schema_name, table_name, link);
		EXECUTE format('UPDATE %I.%I SET %I = public.user_id_for(%I) WHERE %I IS NOT NULL AND %I IS NULL',
			schema_name, table_name, link, column_name, column_name, link);
		EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I.%I', 'trg_link_' || column_name, schema_name, table_name);
		EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON %I.%I FOR EACH ROW EXECUTE FUNCTION public.link_person_ref(%L, %L)',
			'trg_link_' || column_name, column_name, schema_name, table_name, column_name, link);
	END LOOP;
	ALTER TABLE public.thesis_versions ENABLE TRIGGER trg_forbid_version_update;
END;
$$;
--> statement-breakpoint

-- 3. Indexes on foreign-key columns -----------------------------------------------------------

CREATE INDEX IF NOT EXISTS custom_notes_company_id_fk_idx ON public.custom_notes (company_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS health_checks_version_id_fk_idx ON public.health_checks (version_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS kill_triggers_metric_key_fk_idx ON public.kill_triggers (metric_key);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS kill_triggers_version_id_fk_idx ON public.kill_triggers (version_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS metric_definitions_operating_model_fk_idx ON public.metric_definitions (operating_model);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS observations_metric_key_fk_idx ON public.observations (metric_key);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS position_decisions_version_id_fk_idx ON public.position_decisions (version_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sector_companies_company_id_fk_idx ON public.sector_companies (company_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sectors_operating_model_fk_idx ON public.sectors (operating_model);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS showcase_symbols_added_by_fk_idx ON public.showcase_symbols (added_by);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS status_events_company_id_fk_idx ON public.status_events (company_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS status_events_proposal_id_fk_idx ON public.status_events (proposal_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS thesis_scenarios_current_version_id_fk_idx ON public.thesis_scenarios (current_version_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS thesis_versions_company_id_fk_idx ON public.thesis_versions (company_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS alert_reads_alert_id_fk_idx ON valuation.alert_reads (alert_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS announcement_deliveries_announcement_id_fk_idx ON valuation.announcement_deliveries (announcement_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS concall_guidance_analysis_id_fk_idx ON valuation.concall_guidance (analysis_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS coverage_user_id_fk_idx ON valuation.coverage (user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS deal_deliveries_deal_id_fk_idx ON valuation.deal_deliveries (deal_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS master_tracker_previews_symbol_fk_idx ON valuation.master_tracker_previews (symbol);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS master_tracker_research_symbol_fk_idx ON valuation.master_tracker_research (symbol);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS strength_rules_created_by_fk_idx ON valuation.strength_rules (created_by);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS telegram_link_tokens_user_id_fk_idx ON valuation.telegram_link_tokens (user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS valuation_template_defaults_template_id_fk_idx ON valuation.valuation_template_defaults (template_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS watchlist_list_copies_section_id_fk_idx ON valuation.watchlist_list_copies (section_id);
--> statement-breakpoint

-- 4. Values the app defines -------------------------------------------------------------------

ALTER TABLE valuation.company_cache DROP CONSTRAINT IF EXISTS company_cache_basis_check;
--> statement-breakpoint
ALTER TABLE valuation.company_cache ADD CONSTRAINT company_cache_basis_check
	CHECK (basis IN ('consolidated', 'standalone', 'standalone_only'));
--> statement-breakpoint
-- Same list as GUIDANCE_BASES in web/src/lib/valuation/concall/guidance.ts.
ALTER TABLE valuation.concall_guidance DROP CONSTRAINT IF EXISTS concall_guidance_basis_check;
--> statement-breakpoint
ALTER TABLE valuation.concall_guidance ADD CONSTRAINT concall_guidance_basis_check
	CHECK (basis IN ('growth_pct', 'level', 'margin_pct', 'margin_change_pp'));

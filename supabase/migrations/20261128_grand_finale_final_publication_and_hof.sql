-- ================================================================================
-- MIGRATION: 20261128_grand_finale_final_publication_and_hof.sql
--
-- PURPOSE:
--   MedTrail Championship Season 1 Grand Finale — Final Cumulative Result Publication
--   and Persistent Supabase Hall of Fame.
--   1. Creates public.championship_finale_final_publications:
--      - Immutable, season-unique published Top 5 & Grand Finale winner record.
--      - Preserves an explicit adjustment_audit JSONB trail (without mutating
--        historical championship_finale_attempts or championship_finale_archives).
--   2. Creates public.championship_hall_of_fame:
--      - Persistent, multi-season database-backed Hall of Fame replacing client
--        localStorage dependencies.
--      - Unique constraint preventing duplicate winner records per season/achievement.
--      - Public SELECT strictly limited to published records (is_published = true).
--   3. Creates atomic SECURITY DEFINER RPCs protected by public.is_finale_admin():
--      - admin_get_finale_final_control_state()
--      - admin_publish_grand_finale_final_results_atomic(TEXT, JSONB, TEXT)
--      - admin_upsert_hall_of_fame_record(...)
--   4. Creates sanitized public read RPCs (anon + authenticated):
--      - get_public_finale_final_results(TEXT)
--      - get_public_hall_of_fame()
--   5. Zero modifications to Daily Pulse tables, results, or historical archives.
--
-- DEPENDENCIES:
--   - public.is_finale_admin() (from 20261125_championship_finale_live_lifecycle_and_tester.sql)
--   - public.championship_finale_approved_roster (from 20261124_championship_finale_format_b.sql)
--   - public.championship_finale_archives (from 20261126_reusable_grand_finale_sessions.sql)
-- ================================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';

-- ════════════════════════════════════════════════════════════════════════════════
-- 1. PERSISTENT GRAND FINALE FINAL PUBLICATIONS TABLE (IMMUTABLE AFTER PUBLISH)
-- ════════════════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.championship_finale_final_publications (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id          TEXT        NOT NULL UNIQUE,
  season_label       TEXT        NOT NULL DEFAULT 'Season 1',
  competition_title  TEXT        NOT NULL DEFAULT 'MedTrail Championship Season 1 — Grand Finale',
  sessions_included  INTEGER[]   NOT NULL DEFAULT ARRAY[2, 3, 4],
  session_codes      TEXT[]      NOT NULL DEFAULT ARRAY[]::text[],
  winner_seat_number INTEGER     CHECK (winner_seat_number BETWEEN 1 AND 10),
  winner_user_id     UUID        REFERENCES auth.users(id) ON DELETE RESTRICT,
  winner_name        TEXT        NOT NULL,
  winner_college     TEXT        NOT NULL DEFAULT '',
  winner_batch       TEXT        NOT NULL DEFAULT '',
  winner_score       INTEGER     NOT NULL CHECK (winner_score >= 0),
  standings          JSONB       NOT NULL DEFAULT '[]'::jsonb,
  adjustment_audit   JSONB       NOT NULL DEFAULT '[]'::jsonb,
  status             TEXT        NOT NULL DEFAULT 'published' CHECK (status IN ('published')),
  published_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  published_by       UUID        REFERENCES auth.users(id) ON DELETE RESTRICT,
  published_by_email TEXT        NOT NULL DEFAULT ''
);

ALTER TABLE public.championship_finale_final_publications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin only read finale final publications" ON public.championship_finale_final_publications;
CREATE POLICY "Admin only read finale final publications"
  ON public.championship_finale_final_publications
  FOR SELECT TO authenticated
  USING (public.is_finale_admin());

REVOKE ALL ON TABLE public.championship_finale_final_publications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.championship_finale_final_publications TO authenticated;
GRANT ALL ON TABLE public.championship_finale_final_publications TO service_role;

CREATE OR REPLACE FUNCTION public.trg_fn_finale_final_pub_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'FINALE_FINAL_PUB_IMMUTABLE: Published Grand Finale cumulative results are permanently sealed and cannot be modified or deleted.';
END;
$$;

REVOKE ALL ON FUNCTION public.trg_fn_finale_final_pub_immutable() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_finale_final_pub_immutable ON public.championship_finale_final_publications;
CREATE TRIGGER trg_finale_final_pub_immutable
  BEFORE UPDATE OR DELETE ON public.championship_finale_final_publications
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_finale_final_pub_immutable();

-- ════════════════════════════════════════════════════════════════════════════════
-- 2. PERSISTENT MULTI-SEASON SUPABASE HALL OF FAME TABLE
-- ════════════════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.championship_hall_of_fame (
  id                 TEXT        PRIMARY KEY,
  season_id          TEXT        NOT NULL,
  season_title       TEXT        NOT NULL DEFAULT 'MedTrail Championship: Season 1',
  competition_name   TEXT        NOT NULL DEFAULT 'MedTrail Championship Season 1',
  achievement        TEXT        NOT NULL DEFAULT 'Grand Finale Champion',
  rank               INTEGER     NOT NULL DEFAULT 1 CHECK (rank >= 1),
  champion_name      TEXT        NOT NULL,
  college            TEXT        NOT NULL DEFAULT '',
  batch              TEXT        NOT NULL DEFAULT '',
  trophy_id          TEXT        NOT NULL DEFAULT 'MT-S1-GF-001',
  winner_photo       TEXT        NOT NULL DEFAULT '',
  status             TEXT        NOT NULL DEFAULT 'Crowned Grand Finale Champion',
  final_score        NUMERIC     NOT NULL DEFAULT 0,
  accuracy_pct       NUMERIC(5,2) NOT NULL DEFAULT 0,
  streak_days        INTEGER     NOT NULL DEFAULT 0,
  sessions_included  INTEGER[]   NOT NULL DEFAULT ARRAY[2, 3, 4],
  edition_year       INTEGER     NOT NULL DEFAULT 2026,
  winner_user_id     UUID        REFERENCES auth.users(id) ON DELETE RESTRICT,
  winner_seat_number INTEGER,
  is_published       BOOLEAN     NOT NULL DEFAULT true,
  published_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  published_by       UUID        REFERENCES auth.users(id) ON DELETE RESTRICT,
  published_by_email TEXT        NOT NULL DEFAULT '',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_by         TEXT,
  CONSTRAINT uq_hall_of_fame_season_achievement_rank UNIQUE (season_id, competition_name, achievement, rank)
);

-- Ensure forward schema compatibility if an older partial table exists
ALTER TABLE public.championship_hall_of_fame
  ADD COLUMN IF NOT EXISTS competition_name   TEXT        NOT NULL DEFAULT 'MedTrail Championship Season 1',
  ADD COLUMN IF NOT EXISTS achievement        TEXT        NOT NULL DEFAULT 'Grand Finale Champion',
  ADD COLUMN IF NOT EXISTS rank               INTEGER     NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS sessions_included  INTEGER[]   NOT NULL DEFAULT ARRAY[2, 3, 4],
  ADD COLUMN IF NOT EXISTS edition_year       INTEGER     NOT NULL DEFAULT 2026,
  ADD COLUMN IF NOT EXISTS winner_user_id     UUID        REFERENCES auth.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS winner_seat_number INTEGER,
  ADD COLUMN IF NOT EXISTS is_published       BOOLEAN     NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS published_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN IF NOT EXISTS published_by       UUID        REFERENCES auth.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS published_by_email TEXT        NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp();

CREATE INDEX IF NOT EXISTS idx_hall_of_fame_published_order
  ON public.championship_hall_of_fame (is_published, edition_year DESC, published_at DESC, rank ASC);

ALTER TABLE public.championship_hall_of_fame ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public view hall of fame" ON public.championship_hall_of_fame;
DROP POLICY IF EXISTS "Admin manage hall of fame" ON public.championship_hall_of_fame;
DROP POLICY IF EXISTS "Public read hall_of_fame" ON public.championship_hall_of_fame;
DROP POLICY IF EXISTS "Public write hall_of_fame" ON public.championship_hall_of_fame;
DROP POLICY IF EXISTS "Public read published hall of fame" ON public.championship_hall_of_fame;
DROP POLICY IF EXISTS "Admin read all hall of fame" ON public.championship_hall_of_fame;

CREATE POLICY "Public read published hall of fame"
  ON public.championship_hall_of_fame
  FOR SELECT TO anon, authenticated
  USING (is_published = true);

CREATE POLICY "Admin read all hall of fame"
  ON public.championship_hall_of_fame
  FOR SELECT TO authenticated
  USING (public.is_finale_admin());

REVOKE ALL ON TABLE public.championship_hall_of_fame FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.championship_hall_of_fame TO anon, authenticated;
GRANT ALL ON TABLE public.championship_hall_of_fame TO service_role;

-- ════════════════════════════════════════════════════════════════════════════════
-- 3. ADMIN CONTROL STATE RPC (PREVIEW + ARCHIVES AUDIT)
-- ════════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_get_finale_final_control_state()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller_uid UUID := auth.uid();
  v_pub        public.championship_finale_final_publications%ROWTYPE;
  v_hof        public.championship_hall_of_fame%ROWTYPE;
  v_archives   JSONB := '[]'::jsonb;
  v_roster     JSONB := '[]'::jsonb;
BEGIN
  IF v_caller_uid IS NULL OR NOT public.is_finale_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Super Admin / Finale Admin access required.');
  END IF;

  SELECT * INTO v_pub
  FROM public.championship_finale_final_publications
  WHERE season_id = 'SEASON_1'
  LIMIT 1;

  SELECT * INTO v_hof
  FROM public.championship_hall_of_fame
  WHERE id = 'season_1_grand_finale'
     OR (season_id IN ('SEASON_1', 'S1') AND achievement = 'Grand Finale Champion' AND rank = 1)
  ORDER BY published_at DESC
  LIMIT 1;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'session_number',    a.session_number,
        'finale_code',       a.finale_code,
        'title',             a.title,
        'previous_status',   a.previous_status,
        'participant_count', a.participant_count,
        'submission_count',  a.submission_count,
        'standings_count',   CASE WHEN jsonb_typeof(a.standings) = 'array' THEN jsonb_array_length(a.standings) ELSE 0 END,
        'archived_at',       a.archived_at
      )
      ORDER BY a.session_number ASC
    ),
    '[]'::jsonb
  )
  INTO v_archives
  FROM public.championship_finale_archives a
  WHERE a.session_number IN (2, 3, 4);

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'seat_number',  r.seat_number,
        'student_name', r.student_name,
        'college',      r.college,
        'batch',        r.batch,
        'account_linked', (r.user_id IS NOT NULL)
      )
      ORDER BY r.seat_number ASC
    ),
    '[]'::jsonb
  )
  INTO v_roster
  FROM public.championship_finale_approved_roster r
  WHERE r.seat_number BETWEEN 1 AND 10;

  RETURN jsonb_build_object(
    'success',          true,
    'is_published',     (v_pub.id IS NOT NULL),
    'publication', CASE WHEN v_pub.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id',                 v_pub.id,
      'season_id',          v_pub.season_id,
      'season_label',       v_pub.season_label,
      'competition_title',  v_pub.competition_title,
      'sessions_included',  v_pub.sessions_included,
      'session_codes',      v_pub.session_codes,
      'winner_seat_number', v_pub.winner_seat_number,
      'winner_name',        v_pub.winner_name,
      'winner_college',     v_pub.winner_college,
      'winner_batch',       v_pub.winner_batch,
      'winner_score',       v_pub.winner_score,
      'standings',          v_pub.standings,
      'adjustment_audit',   v_pub.adjustment_audit,
      'published_at',       v_pub.published_at,
      'published_by_email', v_pub.published_by_email
    ) END,
    'hall_of_fame', CASE WHEN v_hof.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id',                 v_hof.id,
      'season_id',          v_hof.season_id,
      'season_title',       v_hof.season_title,
      'competition_name',   v_hof.competition_name,
      'achievement',        v_hof.achievement,
      'rank',               v_hof.rank,
      'champion_name',      v_hof.champion_name,
      'college',            v_hof.college,
      'batch',              v_hof.batch,
      'trophy_id',          v_hof.trophy_id,
      'final_score',        v_hof.final_score,
      'sessions_included',  v_hof.sessions_included,
      'edition_year',       v_hof.edition_year,
      'is_published',       v_hof.is_published,
      'published_at',       v_hof.published_at,
      'published_by_email', v_hof.published_by_email
    ) END,
    'sessions_audit', v_archives,
    'roster',         v_roster
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_finale_final_control_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_finale_final_control_state() TO authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════════
-- 4. ATOMIC & IDEMPOTENT GRAND FINALE FINAL RESULT + HALL OF FAME PUBLICATION RPC
-- ════════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_publish_grand_finale_final_results_atomic(
  p_season_id    TEXT    DEFAULT 'SEASON_1',
  p_standings    JSONB   DEFAULT NULL,
  p_confirmation TEXT    DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller_uid          UUID        := auth.uid();
  v_caller_email        TEXT        := '';
  v_now                 TIMESTAMPTZ := clock_timestamp();
  v_season_id           TEXT        := upper(trim(coalesce(nullif(p_season_id, ''), 'SEASON_1')));
  v_existing_pub        public.championship_finale_final_publications%ROWTYPE;
  v_session_codes       TEXT[];
  v_archives_cnt        INTEGER     := 0;
  v_entry               JSONB;
  v_rank                INTEGER;
  v_name                TEXT;
  v_total_score         INTEGER;
  v_roster_row          public.championship_finale_approved_roster%ROWTYPE;
  v_validated_standings JSONB       := '[]'::jsonb;
  v_winner_row          public.championship_finale_approved_roster%ROWTYPE;
  v_winner_name         TEXT;
  v_winner_score        INTEGER;
  v_pub_id              UUID;
  v_audit_trail         JSONB;
BEGIN
  IF v_caller_uid IS NULL OR NOT public.is_finale_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Super Admin privileges required.');
  END IF;

  IF upper(trim(coalesce(p_confirmation, ''))) <> 'PUBLISH SEASON 1 FINAL RESULTS' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error',   'Explicit confirmation phrase "PUBLISH SEASON 1 FINAL RESULTS" is required.'
    );
  END IF;

  SELECT lower(trim(coalesce(email, ''))) INTO v_caller_email
  FROM auth.users
  WHERE id = v_caller_uid;

  PERFORM pg_advisory_xact_lock(hashtext('finale_final_pub_' || v_season_id));

  -- Prevent duplicate publication or recalculation if already published
  SELECT * INTO v_existing_pub
  FROM public.championship_finale_final_publications
  WHERE season_id = v_season_id
  LIMIT 1;

  IF v_existing_pub.id IS NOT NULL THEN
    -- Ensure Hall of Fame entry is present if somehow missing (idempotent safeguard)
    INSERT INTO public.championship_hall_of_fame (
      id, season_id, season_title, competition_name, achievement, rank,
      champion_name, college, batch, trophy_id, status, final_score,
      sessions_included, edition_year, winner_user_id, winner_seat_number,
      is_published, published_at, published_by, published_by_email, updated_by
    )
    VALUES (
      'season_1_grand_finale',
      v_season_id,
      'MedTrail Championship: Season 1',
      'MedTrail Championship Season 1',
      'Grand Finale Champion',
      1,
      v_existing_pub.winner_name,
      v_existing_pub.winner_college,
      v_existing_pub.winner_batch,
      'MT-S1-GF-001',
      'Crowned Grand Finale Champion',
      v_existing_pub.winner_score,
      v_existing_pub.sessions_included,
      2026,
      v_existing_pub.winner_user_id,
      v_existing_pub.winner_seat_number,
      true,
      v_existing_pub.published_at,
      v_existing_pub.published_by,
      v_existing_pub.published_by_email,
      v_existing_pub.published_by_email
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN jsonb_build_object(
      'success',            true,
      'already_published',  true,
      'publication_id',     v_existing_pub.id,
      'season_id',          v_existing_pub.season_id,
      'winner_name',        v_existing_pub.winner_name,
      'winner_score',       v_existing_pub.winner_score,
      'published_at',       v_existing_pub.published_at,
      'published_by_email', v_existing_pub.published_by_email
    );
  END IF;

  -- Default strictly to the Super Admin-approved Season 1 Top 5 if p_standings is omitted
  IF p_standings IS NULL THEN
    p_standings := '[
      {"rank": 1, "student_name": "Vedant mural",      "total_score": 1900},
      {"rank": 2, "student_name": "Siddhi Rote",       "total_score": 1900},
      {"rank": 3, "student_name": "Siddhant Sankpal",  "total_score": 1400},
      {"rank": 4, "student_name": "Athrva Yashwant",   "total_score": 900},
      {"rank": 5, "student_name": "Trigun Repe",       "total_score": 900}
    ]'::jsonb;
  END IF;

  IF jsonb_typeof(p_standings) <> 'array' OR jsonb_array_length(p_standings) <> 5 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Exactly 5 approved finalists (Ranks 1–5) are required.');
  END IF;

  -- Confirm Sessions 2, 3, and 4 exist in archived records without modifying them
  SELECT count(*), coalesce(array_agg(a.finale_code ORDER BY a.session_number ASC), ARRAY[]::text[])
  INTO v_archives_cnt, v_session_codes
  FROM public.championship_finale_archives a
  WHERE a.session_number IN (2, 3, 4);

  IF v_archives_cnt < 3 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error',   'All 3 Grand Finale sessions (Sessions 2, 3, and 4) must be archived before final cumulative publication. Found: ' || v_archives_cnt
    );
  END IF;

  -- Validate every row against official approved roster & lock exact approved order
  FOR v_rank IN 1..5 LOOP
    v_entry := p_standings->(v_rank - 1);
    IF coalesce((v_entry->>'rank')::integer, -1) <> v_rank THEN
      RETURN jsonb_build_object('success', false, 'error', 'Rank mismatch at position ' || v_rank || '. Ranks must be 1 through 5 in order.');
    END IF;

    v_name := trim(coalesce(v_entry->>'student_name', ''));
    v_total_score := (v_entry->>'total_score')::integer;

    IF v_name = '' OR v_total_score IS NULL OR v_total_score < 0 THEN
      RETURN jsonb_build_object('success', false, 'error', 'Invalid finalist name or score at Rank #' || v_rank);
    END IF;

    SELECT * INTO v_roster_row
    FROM public.championship_finale_approved_roster r
    WHERE r.seat_number BETWEEN 1 AND 10
      AND lower(trim(r.student_name)) = lower(v_name)
    LIMIT 1;

    IF v_roster_row.id IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'error',   'Finalist "' || v_name || '" at Rank #' || v_rank || ' was not found in the official approved 10-seat roster.'
      );
    END IF;

    IF v_rank = 1 THEN
      v_winner_row   := v_roster_row;
      v_winner_name  := v_roster_row.student_name;
      v_winner_score := v_total_score;
    END IF;

    v_validated_standings := v_validated_standings || jsonb_build_object(
      'rank',         v_rank,
      'seat_number',  v_roster_row.seat_number,
      'user_id',      v_roster_row.user_id,
      'student_name', v_roster_row.student_name,
      'college',      v_roster_row.college,
      'batch',        v_roster_row.batch,
      'total_score',  v_total_score,
      'is_winner',    (v_rank = 1)
    );
  END LOOP;

  v_audit_trail := jsonb_build_array(
    jsonb_build_object(
      'type', 'AUTHORIZED_SESSION_2_SCORE_ADJUSTMENT',
      'participant', 'Siddhi Rote',
      'seat_number', 6,
      'session_number', 2,
      'score_added', 800,
      'completion_time_seconds', 90.00,
      'reason', 'Authorized manual Session 2 finale score addition/correction (Super Admin approved)'
    ),
    jsonb_build_object(
      'type', 'AUTHORIZED_SESSION_2_SCORE_ADJUSTMENT',
      'participant', 'Athrva Yashwant',
      'seat_number', 8,
      'session_number', 2,
      'score_added', 200,
      'completion_time_seconds', 90.00,
      'reason', 'Authorized manual Session 2 finale score addition/correction (Super Admin approved)'
    ),
    jsonb_build_object(
      'type', 'SUPER_ADMIN_FINAL_LEADERBOARD_APPROVAL',
      'sessions_included', jsonb_build_array(2, 3, 4),
      'approved_by', v_caller_email,
      'approved_at', v_now
    )
  );

  INSERT INTO public.championship_finale_final_publications (
    season_id, season_label, competition_title, sessions_included, session_codes,
    winner_seat_number, winner_user_id, winner_name, winner_college, winner_batch,
    winner_score, standings, adjustment_audit, status,
    published_at, published_by, published_by_email
  )
  VALUES (
    v_season_id,
    'Season 1',
    'MedTrail Championship Season 1 — Grand Finale',
    ARRAY[2, 3, 4],
    v_session_codes,
    v_winner_row.seat_number,
    v_winner_row.user_id,
    v_winner_name,
    v_winner_row.college,
    v_winner_row.batch,
    v_winner_score,
    v_validated_standings,
    v_audit_trail,
    'published',
    v_now,
    v_caller_uid,
    v_caller_email
  )
  RETURNING id INTO v_pub_id;

  -- Automatically enshrine Rank 1 Champion ONLY into persistent Supabase Hall of Fame
  INSERT INTO public.championship_hall_of_fame (
    id, season_id, season_title, competition_name, achievement, rank,
    champion_name, college, batch, trophy_id, status, final_score,
    sessions_included, edition_year, winner_user_id, winner_seat_number,
    is_published, published_at, published_by, published_by_email, updated_by
  )
  VALUES (
    'season_1_grand_finale',
    v_season_id,
    'MedTrail Championship: Season 1',
    'MedTrail Championship Season 1',
    'Grand Finale Champion',
    1,
    v_winner_name,
    v_winner_row.college,
    v_winner_row.batch,
    'MT-S1-GF-001',
    'Crowned Grand Finale Champion',
    v_winner_score,
    ARRAY[2, 3, 4],
    2026,
    v_winner_row.user_id,
    v_winner_row.seat_number,
    true,
    v_now,
    v_caller_uid,
    v_caller_email,
    v_caller_email
  )
  ON CONFLICT ON CONSTRAINT uq_hall_of_fame_season_achievement_rank DO NOTHING;

  RETURN jsonb_build_object(
    'success',            true,
    'already_published',  false,
    'publication_id',     v_pub_id,
    'season_id',          v_season_id,
    'winner_name',        v_winner_name,
    'winner_score',       v_winner_score,
    'published_at',       v_now,
    'published_by_email', v_caller_email
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_publish_grand_finale_final_results_atomic(TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_publish_grand_finale_final_results_atomic(TEXT, JSONB, TEXT) TO authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════════
-- 5. ADMIN HALL OF FAME UPSERT RPC (REPLACES LOCALSTORAGE AUTHORITATIVELY)
-- ════════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_upsert_hall_of_fame_record(
  p_id               TEXT    DEFAULT 'season_1_grand_finale',
  p_season_id        TEXT    DEFAULT 'SEASON_1',
  p_season_title     TEXT    DEFAULT 'MedTrail Championship: Season 1',
  p_competition_name TEXT    DEFAULT 'MedTrail Championship Season 1',
  p_achievement      TEXT    DEFAULT 'Grand Finale Champion',
  p_rank             INTEGER DEFAULT 1,
  p_champion_name    TEXT    DEFAULT '',
  p_college          TEXT    DEFAULT '',
  p_batch            TEXT    DEFAULT '',
  p_trophy_id        TEXT    DEFAULT 'MT-S1-GF-001',
  p_winner_photo     TEXT    DEFAULT '',
  p_status           TEXT    DEFAULT 'Crowned Grand Finale Champion',
  p_final_score      NUMERIC DEFAULT 0,
  p_accuracy_pct     NUMERIC DEFAULT 0,
  p_streak_days      INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller_uid   UUID        := auth.uid();
  v_caller_email TEXT        := '';
  v_now          TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF v_caller_uid IS NULL OR NOT public.is_finale_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Super Admin privileges required.');
  END IF;

  IF trim(coalesce(p_champion_name, '')) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Champion name is required.');
  END IF;

  SELECT lower(trim(coalesce(email, ''))) INTO v_caller_email
  FROM auth.users WHERE id = v_caller_uid;

  INSERT INTO public.championship_hall_of_fame (
    id, season_id, season_title, competition_name, achievement, rank,
    champion_name, college, batch, trophy_id, winner_photo, status,
    final_score, accuracy_pct, streak_days, is_published, published_at,
    published_by, published_by_email, updated_at, updated_by
  )
  VALUES (
    coalesce(nullif(trim(p_id), ''), 'season_1_grand_finale'),
    coalesce(nullif(trim(p_season_id), ''), 'SEASON_1'),
    coalesce(nullif(trim(p_season_title), ''), 'MedTrail Championship: Season 1'),
    coalesce(nullif(trim(p_competition_name), ''), 'MedTrail Championship Season 1'),
    coalesce(nullif(trim(p_achievement), ''), 'Grand Finale Champion'),
    greatest(1, coalesce(p_rank, 1)),
    trim(p_champion_name),
    trim(coalesce(p_college, '')),
    trim(coalesce(p_batch, '')),
    coalesce(nullif(trim(p_trophy_id), ''), 'MT-S1-GF-001'),
    trim(coalesce(p_winner_photo, '')),
    coalesce(nullif(trim(p_status), ''), 'Crowned Grand Finale Champion'),
    coalesce(p_final_score, 0),
    coalesce(p_accuracy_pct, 0),
    coalesce(p_streak_days, 0),
    true,
    v_now,
    v_caller_uid,
    v_caller_email,
    v_now,
    v_caller_email
  )
  ON CONFLICT (id) DO UPDATE SET
    season_title   = EXCLUDED.season_title,
    champion_name  = EXCLUDED.champion_name,
    college        = EXCLUDED.college,
    batch          = EXCLUDED.batch,
    trophy_id      = EXCLUDED.trophy_id,
    winner_photo   = EXCLUDED.winner_photo,
    status         = EXCLUDED.status,
    final_score    = EXCLUDED.final_score,
    accuracy_pct   = EXCLUDED.accuracy_pct,
    streak_days    = EXCLUDED.streak_days,
    updated_at     = v_now,
    updated_by     = v_caller_email;

  RETURN jsonb_build_object('success', true, 'id', coalesce(nullif(trim(p_id), ''), 'season_1_grand_finale'));
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_hall_of_fame_record(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_hall_of_fame_record(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER) TO authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════════
-- 6. SANITIZED PUBLIC READ RPCs (ANON + AUTHENTICATED, ZERO PII/USER_ID EXPOSED)
-- ════════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.get_public_finale_final_results(
  p_season_id TEXT DEFAULT 'SEASON_1'
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT coalesce(
    (
      SELECT jsonb_build_object(
        'published',          true,
        'season_id',          p.season_id,
        'season_label',       p.season_label,
        'competition_title',  p.competition_title,
        'sessions_included',  p.sessions_included,
        'winner_seat_number', p.winner_seat_number,
        'winner_name',        p.winner_name,
        'winner_college',     p.winner_college,
        'winner_batch',       p.winner_batch,
        'winner_score',       p.winner_score,
        'published_at',       p.published_at,
        'standings',          coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'rank',         (item->>'rank')::integer,
              'seat_number',  (item->>'seat_number')::integer,
              'student_name', item->>'student_name',
              'college',      item->>'college',
              'batch',        item->>'batch',
              'total_score',  (item->>'total_score')::integer,
              'is_winner',    (item->>'is_winner')::boolean
            )
            ORDER BY (item->>'rank')::integer ASC
          )
          FROM jsonb_array_elements(p.standings) item
        ), '[]'::jsonb)
      )
      FROM public.championship_finale_final_publications p
      WHERE p.season_id = upper(trim(coalesce(nullif(p_season_id, ''), 'SEASON_1')))
      LIMIT 1
    ),
    jsonb_build_object('published', false, 'season_id', upper(trim(coalesce(nullif(p_season_id, ''), 'SEASON_1'))), 'standings', '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_finale_final_results(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_finale_final_results(TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_public_hall_of_fame()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id',                h.id,
        'season_id',         h.season_id,
        'season_title',      h.season_title,
        'competition_name',  h.competition_name,
        'achievement',       h.achievement,
        'rank',              h.rank,
        'champion_name',     h.champion_name,
        'college',           h.college,
        'batch',             h.batch,
        'trophy_id',         h.trophy_id,
        'winner_photo',      h.winner_photo,
        'status',            h.status,
        'final_score',       h.final_score,
        'accuracy_pct',      h.accuracy_pct,
        'streak_days',       h.streak_days,
        'sessions_included', h.sessions_included,
        'edition_year',      h.edition_year,
        'published_at',      h.published_at,
        'updated_at',        h.updated_at
      )
      ORDER BY h.edition_year DESC, h.published_at DESC, h.rank ASC
    ),
    '[]'::jsonb
  )
  FROM public.championship_hall_of_fame h
  WHERE h.is_published = true;
$$;

REVOKE ALL ON FUNCTION public.get_public_hall_of_fame() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_hall_of_fame() TO anon, authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════════
-- 7. REALTIME PUBLICATION + SCHEMA CACHE RELOAD
-- ════════════════════════════════════════════════════════════════════════════════
DO $realtime_final_pub_hof$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'championship_finale_final_publications'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.championship_finale_final_publications;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'championship_hall_of_fame'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.championship_hall_of_fame;
    END IF;
  END IF;
END;
$realtime_final_pub_hof$;

NOTIFY pgrst, 'reload schema';

COMMIT;


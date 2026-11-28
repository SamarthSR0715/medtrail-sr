-- ================================================================================
-- MIGRATION: 20261128_championship_profiles_and_badges.sql
--
-- PURPOSE:
--   Post-Season 1 MedTrail Championship Archive, Top 10 Official Digital Badges,
--   and Personal / Public Student Profile Privacy System.
--
--   1. Extends public.profiles cleanly (preserving all existing data & RLS):
--      - Adds avatar_url, bio, is_public, show_college, show_batch columns.
--      - Backfills missing profile rows ONLY for verified Top 10 finalists (without
--        overwriting any existing profile values) so every finalist profile exists
--        and defaults to is_public = true while supporting owner privacy toggle.
--   2. Creates relational Digital Badge architecture:
--      - public.badge_definitions (official Season 1 Champion & Finalist badges)
--      - public.championship_user_badges (permanent, immutable per-user-per-season
--        official awards tied strictly to auth.users(id), NEVER display names)
--   3. Enforces least-privilege Data API GRANTs & Row Level Security:
--      - Owners can always read their own badges.
--      - Public visitors (anon & authenticated) can read badges ONLY when the
--        recipient's profile has is_public = true.
--      - Zero INSERT/UPDATE/DELETE grants for anon or authenticated on badge tables.
--      - Only Super Admin / server-side SECURITY DEFINER RPCs can assign badges.
--   4. Deterministically & idempotently assigns the 10 Season 1 badges from
--      published Top 5 results (championship_finale_final_publications) +
--      verified Top 10 roster (championship_finale_approved_roster) +
--      archived official finale sessions (championship_finale_archives).
--   5. Zero mutations to published Top 5 results, Hall of Fame, historical
--      attempts, scores, timestamps, or leaderboard tables.
--
-- DEPENDENCIES:
--   - public.profiles (20260817_med_hub.sql / 20261002)
--   - public.is_finale_admin() (20261125_championship_finale_live_lifecycle_and_tester.sql)
--   - public.championship_finale_approved_roster (20261124_championship_finale_format_b.sql)
--   - public.championship_finale_archives (20261126_reusable_grand_finale_sessions.sql)
--   - public.championship_finale_final_publications, public.championship_hall_of_fame
--     (20261128_grand_finale_final_publication_and_hof.sql)
-- ================================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';

-- ════════════════════════════════════════════════════════════════════════════════
-- 1. EXTEND public.profiles FOR PUBLIC VISIBILITY & PRIVACY SETTINGS
-- ════════════════════════════════════════════════════════════════════════════════
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS user_id            UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS full_name          TEXT,
  ADD COLUMN IF NOT EXISTS avatar_url         TEXT,
  ADD COLUMN IF NOT EXISTS college            TEXT,
  ADD COLUMN IF NOT EXISTS batch              TEXT,
  ADD COLUMN IF NOT EXISTS bio                TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_public          BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_college       BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_batch         BOOLEAN NOT NULL DEFAULT true;

-- Safely backfill user_id from id when id references auth.users (legacy compatibility)
UPDATE public.profiles p
SET user_id = p.id
WHERE p.user_id IS NULL
  AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.profiles p2 WHERE p2.user_id = p.id);

CREATE INDEX IF NOT EXISTS idx_profiles_user_id ON public.profiles (user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_is_public ON public.profiles (is_public);

-- Ensure owner + admin SELECT/UPDATE remain private (email is never exposed publicly via RLS)
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select"
  ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR auth.uid() = id OR public.is_finale_admin());

DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
CREATE POLICY "profiles_insert"
  ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id OR auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update" ON public.profiles;
CREATE POLICY "profiles_update"
  ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR auth.uid() = id)
  WITH CHECK (auth.uid() = user_id OR auth.uid() = id);

-- Ensure verified Top 10 finalists each have a profiles row (non-destructive: never overwrites existing fields)
INSERT INTO public.profiles (
  id, user_id, full_name, email, college, batch, is_public, show_college, show_batch
)
SELECT
  r.user_id,
  r.user_id,
  r.student_name,
  r.email,
  r.college,
  r.batch,
  true,
  true,
  true
FROM public.championship_finale_approved_roster r
WHERE r.seat_number BETWEEN 1 AND 10
  AND r.user_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.championship_finale_test_access t
    WHERE (r.user_id IS NOT NULL AND t.user_id = r.user_id)
       OR lower(trim(t.email)) = lower(trim(r.email))
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = r.user_id OR p.id = r.user_id
  );

-- Fill NULL/empty name/college/batch on existing finalist profiles without overwriting customized values
UPDATE public.profiles p
SET
  full_name  = coalesce(nullif(trim(p.full_name), ''), r.student_name),
  college    = coalesce(nullif(trim(p.college), ''), r.college),
  batch      = coalesce(nullif(trim(p.batch), ''), r.batch),
  updated_at = clock_timestamp()
FROM public.championship_finale_approved_roster r
WHERE r.seat_number BETWEEN 1 AND 10
  AND r.user_id IS NOT NULL
  AND (p.user_id = r.user_id OR p.id = r.user_id)
  AND (
    nullif(trim(p.full_name), '') IS NULL
    OR nullif(trim(p.college), '') IS NULL
    OR nullif(trim(p.batch), '') IS NULL
  );

-- ════════════════════════════════════════════════════════════════════════════════
-- 2. BADGE DEFINITIONS TABLE
-- ════════════════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.badge_definitions (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  badge_code         TEXT        NOT NULL UNIQUE,
  season_id          TEXT        NOT NULL,
  competition_name   TEXT        NOT NULL DEFAULT 'MedTrail Championship',
  title              TEXT        NOT NULL,
  subtitle           TEXT        NOT NULL,
  variant            TEXT        NOT NULL CHECK (variant IN ('champion', 'finalist')),
  description        TEXT        NOT NULL,
  issuer             TEXT        NOT NULL DEFAULT 'MedTrailSR',
  is_active          BOOLEAN     NOT NULL DEFAULT true,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.badge_definitions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active badge definitions" ON public.badge_definitions;
CREATE POLICY "Public read active badge definitions"
  ON public.badge_definitions
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR public.is_finale_admin());

REVOKE ALL ON TABLE public.badge_definitions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.badge_definitions TO anon, authenticated;
GRANT ALL ON TABLE public.badge_definitions TO service_role;

INSERT INTO public.badge_definitions (
  badge_code, season_id, competition_name, title, subtitle, variant, description, issuer, is_active
)
VALUES
  (
    'S1_CHAMPION_TOP10',
    'SEASON_1',
    'MedTrail Championship',
    'MEDTRAIL CHAMPIONSHIP',
    'SEASON 1 — TOP 10 FINALIST',
    'champion',
    'Official Season 1 Champion distinction awarded to Rank #1 of the MedTrail Championship Grand Finale among the verified Top 10 National Finalists.',
    'MedTrailSR',
    true
  ),
  (
    'S1_TOP10_FINALIST',
    'SEASON_1',
    'MedTrail Championship',
    'MEDTRAIL CHAMPIONSHIP',
    'SEASON 1 — TOP 10 FINALIST',
    'finalist',
    'Official Season 1 Finalist distinction awarded to verified Top 10 National Finalists of the MedTrail Championship Grand Finale.',
    'MedTrailSR',
    true
  )
ON CONFLICT (badge_code) DO UPDATE SET
  season_id        = EXCLUDED.season_id,
  competition_name = EXCLUDED.competition_name,
  title            = EXCLUDED.title,
  subtitle         = EXCLUDED.subtitle,
  variant          = EXCLUDED.variant,
  description      = EXCLUDED.description,
  issuer           = EXCLUDED.issuer,
  is_active        = EXCLUDED.is_active,
  updated_at       = clock_timestamp();

-- ════════════════════════════════════════════════════════════════════════════════
-- 3. USER BADGES TABLE (PERMANENT, USER-ID BOUND, ANTI-DUPLICATE, RLS-GATED)
-- ════════════════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.championship_user_badges (
  id                     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  badge_definition_id    UUID        NOT NULL REFERENCES public.badge_definitions(id) ON DELETE RESTRICT,
  user_id                UUID        NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  season_id              TEXT        NOT NULL,
  badge_code             TEXT        NOT NULL,
  variant                TEXT        NOT NULL CHECK (variant IN ('champion', 'finalist')),
  official_rank          INTEGER     NOT NULL CHECK (official_rank BETWEEN 1 AND 10),
  qualification_seat     INTEGER     CHECK (qualification_seat BETWEEN 1 AND 10),
  award_title            TEXT        NOT NULL,
  achievement_label      TEXT        NOT NULL,
  issuer                 TEXT        NOT NULL DEFAULT 'MedTrailSR',
  awarded_at             TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  source_reference       TEXT        NOT NULL,
  source_publication_id  UUID        REFERENCES public.championship_finale_final_publications(id) ON DELETE RESTRICT,
  metadata               JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT uq_champ_user_badge_season UNIQUE (user_id, season_id),
  CONSTRAINT uq_champ_badge_season_rank UNIQUE (season_id, official_rank),
  CONSTRAINT chk_champion_rank1_variant CHECK (
    (official_rank = 1 AND variant = 'champion') OR
    (official_rank BETWEEN 2 AND 10 AND variant = 'finalist')
  )
);

CREATE INDEX IF NOT EXISTS idx_champ_user_badges_user
  ON public.championship_user_badges (user_id, season_id, official_rank ASC);

ALTER TABLE public.championship_user_badges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner and admin read own badges" ON public.championship_user_badges;
CREATE POLICY "Owner and admin read own badges"
  ON public.championship_user_badges
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_finale_admin());

DROP POLICY IF EXISTS "Public read badges for public profiles" ON public.championship_user_badges;
CREATE POLICY "Public read badges for public profiles"
  ON public.championship_user_badges
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE (p.user_id = championship_user_badges.user_id OR p.id = championship_user_badges.user_id)
        AND p.is_public = true
    )
  );

-- Strictly least-privilege: zero direct client writes ever
REVOKE ALL ON TABLE public.championship_user_badges FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.championship_user_badges TO anon, authenticated;
GRANT ALL ON TABLE public.championship_user_badges TO service_role;

-- ════════════════════════════════════════════════════════════════════════════════
-- 4. INTERNAL & ADMIN-GATED IDEMPOTENT BADGE ASSIGNMENT
--    Strictly joins by user_id from official approved roster + published Top 5
--    + archived official Sessions 2..4. Rejects non-finalists & prevents duplicates.
-- ════════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public._assign_season_1_finalist_badges_internal()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_pub            public.championship_finale_final_publications%ROWTYPE;
  v_champ_def_id   UUID;
  v_fin_def_id     UUID;
  v_verified_cnt   INTEGER := 0;
  v_inserted_cnt   INTEGER := 0;
  v_total_cnt      INTEGER := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('assign_season_1_finalist_badges'));

  SELECT * INTO v_pub
  FROM public.championship_finale_final_publications
  WHERE season_id = 'SEASON_1' AND status = 'published'
  LIMIT 1;

  IF v_pub.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Season 1 published results record not found in championship_finale_final_publications.'
    );
  END IF;

  SELECT id INTO v_champ_def_id FROM public.badge_definitions WHERE badge_code = 'S1_CHAMPION_TOP10' LIMIT 1;
  SELECT id INTO v_fin_def_id   FROM public.badge_definitions WHERE badge_code = 'S1_TOP10_FINALIST' LIMIT 1;

  IF v_champ_def_id IS NULL OR v_fin_def_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Official badge definitions are missing.');
  END IF;

  WITH verified_roster AS (
    SELECT
      r.seat_number,
      r.user_id,
      r.student_name,
      r.college,
      r.batch
    FROM public.championship_finale_approved_roster r
    WHERE r.seat_number BETWEEN 1 AND 10
      AND r.user_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.championship_finale_test_access t
        WHERE (r.user_id IS NOT NULL AND t.user_id = r.user_id)
           OR lower(trim(t.email)) = lower(trim(r.email))
      )
  ),
  published_top5 AS (
    SELECT
      coalesce(nullif(item->>'user_id', '')::uuid, r2.user_id) AS user_id,
      (item->>'rank')::integer AS published_rank,
      (item->>'total_score')::integer AS published_score
    FROM jsonb_array_elements(v_pub.standings) item
    LEFT JOIN public.championship_finale_approved_roster r2
      ON r2.seat_number = (item->>'seat_number')::integer
  ),
  archive_scores AS (
    SELECT
      (lb->>'seat_number')::integer AS seat_number,
      sum(coalesce((lb->>'score')::integer, 0)) AS archive_score_sum,
      count(*) AS archive_sessions_count
    FROM public.championship_finale_archives a
    CROSS JOIN LATERAL jsonb_array_elements(a.standings) lb
    WHERE a.session_number IN (2, 3, 4)
    GROUP BY (lb->>'seat_number')::integer
  ),
  ranked_finalists AS (
    SELECT
      vr.user_id,
      vr.seat_number,
      vr.student_name,
      vr.college,
      vr.batch,
      pt.published_rank,
      pt.published_score,
      coalesce(arc.archive_score_sum, 0) AS archive_score_sum,
      coalesce(arc.archive_sessions_count, 0) AS archive_sessions_count,
      CASE
        WHEN pt.published_rank IS NOT NULL THEN pt.published_rank
        ELSE 5 + row_number() OVER (
          PARTITION BY (pt.published_rank IS NOT NULL)
          ORDER BY coalesce(arc.archive_score_sum, 0) DESC, vr.seat_number ASC
        )
      END AS official_rank
    FROM verified_roster vr
    LEFT JOIN published_top5 pt ON pt.user_id = vr.user_id
    LEFT JOIN archive_scores arc ON arc.seat_number = vr.seat_number
  ),
  inserted_rows AS (
    INSERT INTO public.championship_user_badges (
      badge_definition_id,
      user_id,
      season_id,
      badge_code,
      variant,
      official_rank,
      qualification_seat,
      award_title,
      achievement_label,
      issuer,
      awarded_at,
      source_reference,
      source_publication_id,
      metadata
    )
    SELECT
      CASE WHEN rf.official_rank = 1 THEN v_champ_def_id ELSE v_fin_def_id END,
      rf.user_id,
      'SEASON_1',
      CASE WHEN rf.official_rank = 1 THEN 'S1_CHAMPION_TOP10' ELSE 'S1_TOP10_FINALIST' END,
      CASE WHEN rf.official_rank = 1 THEN 'champion' ELSE 'finalist' END,
      rf.official_rank,
      rf.seat_number,
      'MEDTRAIL CHAMPIONSHIP — SEASON 1 TOP 10 FINALIST',
      CASE
        WHEN rf.official_rank = 1 THEN 'Season 1 Champion · Rank #1'
        ELSE 'Season 1 Finalist · Rank #' || rf.official_rank::text
      END,
      'MedTrailSR',
      v_pub.published_at,
      'championship_finale_final_publications:SEASON_1;championship_finale_approved_roster',
      v_pub.id,
      jsonb_build_object(
        'published_top_5', (rf.published_rank IS NOT NULL),
        'published_score', rf.published_score,
        'qualification_seat', rf.seat_number,
        'sessions_included', v_pub.sessions_included,
        'archive_sessions_submitted', rf.archive_sessions_count
      )
    FROM ranked_finalists rf
    ON CONFLICT (user_id, season_id) DO NOTHING
    RETURNING id
  )
  SELECT count(*) INTO v_inserted_cnt FROM inserted_rows;

  SELECT count(*) INTO v_verified_cnt
  FROM public.championship_finale_approved_roster r
  WHERE r.seat_number BETWEEN 1 AND 10
    AND r.user_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.championship_finale_test_access t
      WHERE (r.user_id IS NOT NULL AND t.user_id = r.user_id)
         OR lower(trim(t.email)) = lower(trim(r.email))
    );

  SELECT count(*) INTO v_total_cnt
  FROM public.championship_user_badges
  WHERE season_id = 'SEASON_1';

  RETURN jsonb_build_object(
    'success',          true,
    'season_id',        'SEASON_1',
    'verified_roster',  v_verified_cnt,
    'newly_inserted',   v_inserted_cnt,
    'total_assigned',   v_total_cnt
  );
END;
$$;

REVOKE ALL ON FUNCTION public._assign_season_1_finalist_badges_internal() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._assign_season_1_finalist_badges_internal() TO service_role;

CREATE OR REPLACE FUNCTION public.admin_assign_season_1_finalist_badges()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_finale_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Super Admin / Finale Admin access required.');
  END IF;

  RETURN public._assign_season_1_finalist_badges_internal();
END;
$$;

REVOKE ALL ON FUNCTION public.admin_assign_season_1_finalist_badges() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_season_1_finalist_badges() TO authenticated, service_role;

-- Execute idempotent official assignment cleanly inside migration if Season 1 is already published
DO $assign_s1_badges$
DECLARE
  v_res JSONB;
BEGIN
  v_res := public._assign_season_1_finalist_badges_internal();
  IF coalesce((v_res->>'success')::boolean, false) = false THEN
    RAISE NOTICE 'Season 1 badge assignment deferred: %', coalesce(v_res->>'error', 'not published yet');
  ELSE
    RAISE NOTICE 'Season 1 badge assignment result: %', v_res::text;
  END IF;
END;
$assign_s1_badges$;

-- ════════════════════════════════════════════════════════════════════════════════
-- 5. SANITIZED PUBLIC CHAMPIONSHIP ARCHIVE RPC (SECTION 1, 2 & 4 DATA)
--    Returns exact published Top 5 + dynamic Top 10 Finalists + Hall of Fame.
--    Zero emails, zero device IDs, respects public profile visibility flags.
-- ════════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.get_public_championship_archive_data(
  p_season_id TEXT DEFAULT 'SEASON_1'
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_season_id TEXT := upper(trim(coalesce(nullif(p_season_id, ''), 'SEASON_1')));
  v_pub       public.championship_finale_final_publications%ROWTYPE;
  v_top5      JSONB := '[]'::jsonb;
  v_top10     JSONB := '[]'::jsonb;
  v_hof       JSONB := '[]'::jsonb;
BEGIN
  SELECT * INTO v_pub
  FROM public.championship_finale_final_publications p
  WHERE p.season_id = v_season_id
  LIMIT 1;

  IF v_pub.id IS NOT NULL THEN
    -- Section 1: Published Top 5 ONLY (verbatim ranks & scores from published record)
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'rank',         (item->>'rank')::integer,
          'seat_number',  (item->>'seat_number')::integer,
          'user_id',      coalesce(nullif(item->>'user_id', '')::uuid, r.user_id),
          'student_name', coalesce(nullif(trim(item->>'student_name'), ''), r.student_name),
          'college',      CASE WHEN coalesce(pr.is_public, true) AND coalesce(pr.show_college, true) THEN coalesce(nullif(trim(item->>'college'), ''), pr.college, r.college, '') ELSE '' END,
          'batch',        CASE WHEN coalesce(pr.is_public, true) AND coalesce(pr.show_batch, true) THEN coalesce(nullif(trim(item->>'batch'), ''), pr.batch, r.batch, '') ELSE '' END,
          'avatar_url',   CASE WHEN coalesce(pr.is_public, true) THEN coalesce(nullif(trim(pr.avatar_url), ''), '') ELSE '' END,
          'is_public',    coalesce(pr.is_public, true),
          'total_score',  (item->>'total_score')::integer,
          'is_winner',    ((item->>'rank')::integer = 1)
        )
        ORDER BY (item->>'rank')::integer ASC
      ),
      '[]'::jsonb
    )
    INTO v_top5
    FROM jsonb_array_elements(v_pub.standings) item
    LEFT JOIN public.championship_finale_approved_roster r
      ON r.seat_number = (item->>'seat_number')::integer
    LEFT JOIN LATERAL (
      SELECT p.avatar_url, p.college, p.batch, p.is_public, p.show_college, p.show_batch
      FROM public.profiles p
      WHERE p.user_id = coalesce(nullif(item->>'user_id', '')::uuid, r.user_id)
         OR p.id = coalesce(nullif(item->>'user_id', '')::uuid, r.user_id)
      LIMIT 1
    ) pr ON true;
  END IF;

  -- Section 2: All 10 Official Finalists (derived dynamically from badges/roster/publications)
  WITH verified_roster AS (
    SELECT
      r.seat_number,
      r.user_id,
      r.student_name,
      r.college,
      r.batch
    FROM public.championship_finale_approved_roster r
    WHERE r.seat_number BETWEEN 1 AND 10
      AND r.user_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.championship_finale_test_access t
        WHERE (r.user_id IS NOT NULL AND t.user_id = r.user_id)
           OR lower(trim(t.email)) = lower(trim(r.email))
      )
  ),
  pub_top5 AS (
    SELECT
      coalesce(nullif(item->>'user_id', '')::uuid, r2.user_id) AS user_id,
      (item->>'rank')::integer AS published_rank,
      (item->>'total_score')::integer AS published_score
    FROM public.championship_finale_final_publications pub
    CROSS JOIN LATERAL jsonb_array_elements(pub.standings) item
    LEFT JOIN public.championship_finale_approved_roster r2
      ON r2.seat_number = (item->>'seat_number')::integer
    WHERE pub.season_id = v_season_id
  ),
  archive_scores AS (
    SELECT
      (lb->>'seat_number')::integer AS seat_number,
      sum(coalesce((lb->>'score')::integer, 0)) AS archive_score_sum
    FROM public.championship_finale_archives a
    CROSS JOIN LATERAL jsonb_array_elements(a.standings) lb
    WHERE a.session_number IN (2, 3, 4)
    GROUP BY (lb->>'seat_number')::integer
  ),
  combined AS (
    SELECT
      vr.user_id,
      vr.seat_number,
      vr.student_name,
      vr.college,
      vr.batch,
      pt.published_rank,
      pt.published_score,
      ub.badge_code,
      ub.variant,
      ub.awarded_at,
      ub.achievement_label,
      ub.issuer,
      coalesce(
        ub.official_rank,
        pt.published_rank,
        5 + row_number() OVER (
          PARTITION BY (pt.published_rank IS NOT NULL)
          ORDER BY coalesce(arc.archive_score_sum, 0) DESC, vr.seat_number ASC
        )
      ) AS official_rank,
      pr.avatar_url,
      coalesce(pr.college, vr.college) AS display_college,
      coalesce(pr.batch, vr.batch) AS display_batch,
      coalesce(pr.is_public, true) AS is_public,
      coalesce(pr.show_college, true) AS show_college,
      coalesce(pr.show_batch, true) AS show_batch,
      bd.title AS badge_title,
      bd.subtitle AS badge_subtitle,
      bd.description AS badge_description,
      bd.competition_name
    FROM verified_roster vr
    LEFT JOIN pub_top5 pt ON pt.user_id = vr.user_id
    LEFT JOIN archive_scores arc ON arc.seat_number = vr.seat_number
    LEFT JOIN public.championship_user_badges ub
      ON ub.user_id = vr.user_id AND ub.season_id = v_season_id
    LEFT JOIN public.badge_definitions bd
      ON bd.id = ub.badge_definition_id
    LEFT JOIN LATERAL (
      SELECT p.avatar_url, p.college, p.batch, p.is_public, p.show_college, p.show_batch
      FROM public.profiles p
      WHERE p.user_id = vr.user_id OR p.id = vr.user_id
      LIMIT 1
    ) pr ON true
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'user_id',            c.user_id,
        'official_rank',      c.official_rank,
        'qualification_seat', c.seat_number,
        'student_name',       c.student_name,
        'college',            CASE WHEN c.is_public AND c.show_college THEN c.display_college ELSE '' END,
        'batch',              CASE WHEN c.is_public AND c.show_batch THEN c.display_batch ELSE '' END,
        'avatar_url',         CASE WHEN c.is_public THEN coalesce(nullif(trim(c.avatar_url), ''), '') ELSE '' END,
        'is_public',          c.is_public,
        'is_champion',        (c.official_rank = 1),
        'is_top_5',           (c.published_rank IS NOT NULL),
        'published_score',    c.published_score,
        'recognition_label',  CASE WHEN c.official_rank = 1 THEN 'Season 1 Champion' ELSE 'Season 1 Finalist' END,
        'badge',              CASE WHEN c.is_public AND c.badge_code IS NOT NULL THEN jsonb_build_object(
          'badge_code',        c.badge_code,
          'variant',           c.variant,
          'official_rank',     c.official_rank,
          'title',             coalesce(c.badge_title, 'MEDTRAIL CHAMPIONSHIP'),
          'subtitle',          coalesce(c.badge_subtitle, 'SEASON 1 — TOP 10 FINALIST'),
          'achievement_label', c.achievement_label,
          'description',       coalesce(c.badge_description, ''),
          'competition_name',  coalesce(c.competition_name, 'MedTrail Championship'),
          'issuer',            coalesce(c.issuer, 'MedTrailSR'),
          'awarded_at',        c.awarded_at
        ) ELSE NULL END
      )
      ORDER BY c.official_rank ASC, c.seat_number ASC
    ),
    '[]'::jsonb
  )
  INTO v_top10
  FROM combined c;

  -- Section 4: Hall of Fame (deduplicated published records)
  SELECT public.get_public_hall_of_fame() INTO v_hof;

  RETURN jsonb_build_object(
    'published',          (v_pub.id IS NOT NULL),
    'season_id',          coalesce(v_pub.season_id, v_season_id),
    'season_label',       coalesce(v_pub.season_label, 'Season 1'),
    'competition_title',  coalesce(v_pub.competition_title, 'MedTrail Championship Season 1 — Grand Finale'),
    'sessions_included',  coalesce(v_pub.sessions_included, ARRAY[2, 3, 4]),
    'published_at',       v_pub.published_at,
    'top5',               v_top5,
    'top10_finalists',    v_top10,
    'hall_of_fame',       coalesce(v_hof, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_championship_archive_data(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_championship_archive_data(TEXT) TO anon, authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════════
-- 6. SANITIZED PUBLIC PROFILE & BADGE READ RPC (RESPECTS PRIVACY SETTINGS)
-- ════════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.get_public_student_profile(
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller_uid UUID    := auth.uid();
  v_is_owner   BOOLEAN := (v_caller_uid IS NOT NULL AND v_caller_uid = p_user_id);
  v_is_admin   BOOLEAN := (v_caller_uid IS NOT NULL AND public.is_finale_admin());
  v_profile    public.profiles%ROWTYPE;
  v_roster     public.championship_finale_approved_roster%ROWTYPE;
  v_is_public  BOOLEAN := true;
  v_badges     JSONB   := '[]'::jsonb;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles p
  WHERE p.user_id = p_user_id OR p.id = p_user_id
  LIMIT 1;

  SELECT * INTO v_roster
  FROM public.championship_finale_approved_roster r
  WHERE r.user_id = p_user_id AND r.seat_number BETWEEN 1 AND 10
  LIMIT 1;

  IF v_profile.id IS NULL AND v_roster.id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  v_is_public := CASE WHEN v_profile.id IS NOT NULL THEN coalesce(v_profile.is_public, true) ELSE true END;

  -- Respect owner's privacy choice strictly unless caller is owner or Super Admin
  IF NOT v_is_public AND NOT v_is_owner AND NOT v_is_admin THEN
    RETURN jsonb_build_object(
      'found',     true,
      'user_id',   p_user_id,
      'is_public', false,
      'is_owner',  false,
      'profile',   NULL,
      'badges',    '[]'::jsonb
    );
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id',                 ub.id,
        'season_id',          ub.season_id,
        'badge_code',         ub.badge_code,
        'variant',            ub.variant,
        'official_rank',      ub.official_rank,
        'qualification_seat', ub.qualification_seat,
        'title',              coalesce(bd.title, 'MEDTRAIL CHAMPIONSHIP'),
        'subtitle',           coalesce(bd.subtitle, 'SEASON 1 — TOP 10 FINALIST'),
        'competition_name',   coalesce(bd.competition_name, 'MedTrail Championship'),
        'award_title',        ub.award_title,
        'achievement_label',  ub.achievement_label,
        'description',        coalesce(bd.description, ''),
        'issuer',             ub.issuer,
        'awarded_at',         ub.awarded_at,
        'source_reference',   ub.source_reference,
        'metadata',           ub.metadata
      )
      ORDER BY ub.awarded_at DESC, ub.official_rank ASC
    ),
    '[]'::jsonb
  )
  INTO v_badges
  FROM public.championship_user_badges ub
  JOIN public.badge_definitions bd ON bd.id = ub.badge_definition_id
  WHERE ub.user_id = p_user_id;

  RETURN jsonb_build_object(
    'found',     true,
    'user_id',   p_user_id,
    'is_public', v_is_public,
    'is_owner',  v_is_owner,
    'profile',   jsonb_build_object(
      'user_id',      p_user_id,
      'full_name',    coalesce(nullif(trim(v_profile.full_name), ''), v_roster.student_name, 'MedTrail Scholar'),
      'avatar_url',   coalesce(nullif(trim(v_profile.avatar_url), ''), ''),
      'college',      CASE WHEN (v_is_owner OR v_is_admin OR coalesce(v_profile.show_college, true)) THEN coalesce(nullif(trim(v_profile.college), ''), v_roster.college, '') ELSE '' END,
      'batch',        CASE WHEN (v_is_owner OR v_is_admin OR coalesce(v_profile.show_batch, true)) THEN coalesce(nullif(trim(v_profile.batch), ''), v_roster.batch, '') ELSE '' END,
      'bio',          coalesce(v_profile.bio, ''),
      'show_college', coalesce(v_profile.show_college, true),
      'show_batch',   coalesce(v_profile.show_batch, true),
      'is_finalist',  (v_roster.id IS NOT NULL),
      'created_at',   coalesce(v_profile.created_at, v_roster.created_at)
    ),
    'badges',    v_badges
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_student_profile(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_student_profile(UUID) TO anon, authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════════
-- 7. OWNER PERSONAL PROFILE & SETTINGS RPCs (AUTHENTICATED ONLY)
-- ════════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.get_my_profile_and_badges()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid      UUID := auth.uid();
  v_user     auth.users%ROWTYPE;
  v_profile  public.profiles%ROWTYPE;
  v_roster   public.championship_finale_approved_roster%ROWTYPE;
  v_reg      RECORD;
  v_badges   JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Authentication required.');
  END IF;

  SELECT * INTO v_user FROM auth.users WHERE id = v_uid;
  SELECT * INTO v_roster FROM public.championship_finale_approved_roster WHERE user_id = v_uid LIMIT 1;

  SELECT
    full_name, medical_college, batch, passport_id, approval_status
  INTO v_reg
  FROM public.championship_registrations
  WHERE user_id = v_uid OR (v_user.email IS NOT NULL AND lower(trim(email)) = lower(trim(v_user.email)))
  ORDER BY created_at DESC
  LIMIT 1;

  SELECT * INTO v_profile
  FROM public.profiles p
  WHERE p.user_id = v_uid OR p.id = v_uid
  LIMIT 1;

  IF v_profile.id IS NULL THEN
    INSERT INTO public.profiles (
      id, user_id, full_name, email, college, batch, is_public, show_college, show_batch
    )
    VALUES (
      v_uid,
      v_uid,
      coalesce(nullif(trim(v_user.raw_user_meta_data->>'full_name'), ''), v_roster.student_name, v_reg.full_name, split_part(coalesce(v_user.email, 'user'), '@', 1)),
      v_user.email,
      coalesce(v_roster.college, v_reg.medical_college, ''),
      coalesce(v_roster.batch, v_reg.batch, ''),
      true,
      true,
      true
    )
    ON CONFLICT DO NOTHING
    RETURNING * INTO v_profile;

    IF v_profile.id IS NULL THEN
      SELECT * INTO v_profile FROM public.profiles p WHERE p.user_id = v_uid OR p.id = v_uid LIMIT 1;
    END IF;
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id',                 ub.id,
        'season_id',          ub.season_id,
        'badge_code',         ub.badge_code,
        'variant',            ub.variant,
        'official_rank',      ub.official_rank,
        'qualification_seat', ub.qualification_seat,
        'title',              coalesce(bd.title, 'MEDTRAIL CHAMPIONSHIP'),
        'subtitle',           coalesce(bd.subtitle, 'SEASON 1 — TOP 10 FINALIST'),
        'competition_name',   coalesce(bd.competition_name, 'MedTrail Championship'),
        'award_title',        ub.award_title,
        'achievement_label',  ub.achievement_label,
        'description',        coalesce(bd.description, ''),
        'issuer',             ub.issuer,
        'awarded_at',         ub.awarded_at,
        'source_reference',   ub.source_reference,
        'metadata',           ub.metadata
      )
      ORDER BY ub.awarded_at DESC, ub.official_rank ASC
    ),
    '[]'::jsonb
  )
  INTO v_badges
  FROM public.championship_user_badges ub
  JOIN public.badge_definitions bd ON bd.id = ub.badge_definition_id
  WHERE ub.user_id = v_uid;

  RETURN jsonb_build_object(
    'success', true,
    'profile', jsonb_build_object(
      'user_id',            v_uid,
      'full_name',          coalesce(nullif(trim(v_profile.full_name), ''), v_roster.student_name, v_reg.full_name, 'MedTrail Scholar'),
      'email',              coalesce(v_user.email, v_profile.email, ''),
      'avatar_url',         coalesce(nullif(trim(v_profile.avatar_url), ''), ''),
      'college',            coalesce(nullif(trim(v_profile.college), ''), v_roster.college, v_reg.medical_college, ''),
      'batch',              coalesce(nullif(trim(v_profile.batch), ''), v_roster.batch, v_reg.batch, ''),
      'bio',                coalesce(v_profile.bio, ''),
      'is_public',          coalesce(v_profile.is_public, true),
      'show_college',       coalesce(v_profile.show_college, true),
      'show_batch',         coalesce(v_profile.show_batch, true),
      'is_finalist',        (v_roster.id IS NOT NULL),
      'registration',       CASE WHEN v_reg.full_name IS NOT NULL THEN jsonb_build_object(
        'passport_id',     v_reg.passport_id,
        'approval_status', v_reg.approval_status,
        'medical_college', v_reg.medical_college,
        'batch',           v_reg.batch
      ) ELSE NULL END
    ),
    'badges', v_badges
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_profile_and_badges() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_profile_and_badges() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_my_profile_settings(
  p_full_name    TEXT    DEFAULT NULL,
  p_bio          TEXT    DEFAULT NULL,
  p_avatar_url   TEXT    DEFAULT NULL,
  p_is_public    BOOLEAN DEFAULT NULL,
  p_show_college BOOLEAN DEFAULT NULL,
  p_show_batch   BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_clean_url  TEXT := trim(coalesce(p_avatar_url, ''));
  v_clean_name TEXT := trim(coalesce(p_full_name, ''));
  v_clean_bio  TEXT := left(trim(coalesce(p_bio, '')), 300);
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Authentication required.');
  END IF;

  IF p_avatar_url IS NOT NULL AND v_clean_url <> '' AND v_clean_url !~* '^https://' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Avatar URL must use https:// or be left blank.');
  END IF;

  IF p_full_name IS NOT NULL AND v_clean_name = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Full name cannot be blank.');
  END IF;

  -- Ensure row exists before update
  PERFORM public.get_my_profile_and_badges();

  UPDATE public.profiles
  SET
    full_name    = CASE WHEN p_full_name IS NOT NULL THEN left(v_clean_name, 120) ELSE full_name END,
    bio          = CASE WHEN p_bio IS NOT NULL THEN v_clean_bio ELSE bio END,
    avatar_url   = CASE WHEN p_avatar_url IS NOT NULL THEN nullif(v_clean_url, '') ELSE avatar_url END,
    is_public    = coalesce(p_is_public, is_public),
    show_college = coalesce(p_show_college, show_college),
    show_batch   = coalesce(p_show_batch, show_batch),
    updated_at   = clock_timestamp()
  WHERE user_id = v_uid OR id = v_uid;

  RETURN public.get_my_profile_and_badges();
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_profile_settings(TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_profile_settings(TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN, BOOLEAN) TO authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════════
-- 8. REALTIME & POSTGREST SCHEMA CACHE RELOAD
-- ════════════════════════════════════════════════════════════════════════════════
DO $realtime_badges$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'championship_user_badges'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.championship_user_badges;
    END IF;
  END IF;
END;
$realtime_badges$;

NOTIFY pgrst, 'reload schema';

COMMIT;

import { supabase } from '@/integrations/supabase/client';
import type { DigitalBadgeData, BadgeVariant } from '@/components/championship/official-finalist-badge';
import {
  getPublicFinaleFinalResults,
  getPublicFinaleRoster,
  getPublicHallOfFame,
  type HallOfFameRecordDB,
} from '@/lib/finale-service';

export interface ChampionshipTop5Entry {
  rank: number;
  seatNumber: number;
  userId: string | null;
  studentName: string;
  college: string;
  batch: string;
  avatarUrl: string;
  isPublic: boolean;
  totalScore: number;
  isWinner: boolean;
}

export interface ChampionshipTop10FinalistEntry {
  userId: string | null;
  officialRank: number;
  qualificationSeat: number;
  studentName: string;
  college: string;
  batch: string;
  avatarUrl: string;
  isPublic: boolean;
  isChampion: boolean;
  isTop5: boolean;
  publishedScore: number | null;
  recognitionLabel: string;
  badge: DigitalBadgeData | null;
}

export interface ChampionshipArchivePayload {
  published: boolean;
  seasonId: string;
  seasonLabel: string;
  competitionTitle: string;
  sessionsIncluded: number[];
  publishedAt: string | null;
  top5: ChampionshipTop5Entry[];
  top10Finalists: ChampionshipTop10FinalistEntry[];
  hallOfFame: HallOfFameRecordDB[];
}

export interface StudentProfileSummary {
  userId: string;
  fullName: string;
  email?: string;
  avatarUrl: string;
  college: string;
  batch: string;
  bio: string;
  isPublic: boolean;
  showCollege: boolean;
  showBatch: boolean;
  isFinalist: boolean;
  createdAt?: string | null;
  registration?: {
    passportId: string | null;
    approvalStatus: string | null;
    medicalCollege: string | null;
    batch: string | null;
  } | null;
}

export interface PublicProfileResponse {
  found: boolean;
  userId: string;
  isPublic: boolean;
  isOwner: boolean;
  profile: StudentProfileSummary | null;
  badges: DigitalBadgeData[];
}

export interface MyProfileResponse {
  success: boolean;
  error?: string;
  profile: StudentProfileSummary | null;
  badges: DigitalBadgeData[];
}

function mapBadgeRow(
  raw: any,
  recipient?: { name?: string | undefined; college?: string | undefined; batch?: string | undefined }
): DigitalBadgeData {
  const rank = Number(raw?.official_rank || 1);
  const rawVariant = String(raw?.variant || '').toLowerCase();
  const variant: BadgeVariant = rawVariant === 'champion' || rank === 1 ? 'champion' : 'finalist';
  return {
    ...(raw?.id ? { id: String(raw.id) } : {}),
    seasonId: String(raw?.season_id || 'SEASON_1'),
    badgeCode: String(raw?.badge_code || (variant === 'champion' ? 'S1_CHAMPION_TOP10' : 'S1_TOP10_FINALIST')),
    variant,
    officialRank: rank,
    qualificationSeat: typeof raw?.qualification_seat === 'number' ? raw.qualification_seat : null,
    title: String(raw?.title || 'MEDTRAIL CHAMPIONSHIP'),
    subtitle: String(raw?.subtitle || 'SEASON 1 — TOP 10 FINALIST'),
    competitionName: String(raw?.competition_name || 'MedTrail Championship'),
    ...(raw?.award_title ? { awardTitle: String(raw.award_title) } : {}),
    achievementLabel: String(
      raw?.achievement_label || (rank === 1 ? 'Season 1 Champion · Rank #1' : `Season 1 Finalist · Rank #${rank}`)
    ),
    description: String(
      raw?.description ||
        (rank === 1
          ? 'Official Season 1 Champion distinction awarded to Rank #1 of the MedTrail Championship Grand Finale among the verified Top 10 National Finalists.'
          : 'Official Season 1 Finalist distinction awarded to verified Top 10 National Finalists of the MedTrail Championship Grand Finale.')
    ),
    issuer: String(raw?.issuer || 'MedTrailSR'),
    awardedAt: raw?.awarded_at ? String(raw.awarded_at) : null,
    ...(raw?.source_reference ? { sourceReference: String(raw.source_reference) } : {}),
    ...(recipient?.name ? { recipientName: recipient.name } : {}),
    ...(recipient?.college ? { recipientCollege: recipient.college } : {}),
    ...(recipient?.batch ? { recipientBatch: recipient.batch } : {}),
  };
}

function mapHofRow(h: any): HallOfFameRecordDB {
  return {
    id: String(h?.id || ''),
    seasonId: String(h?.season_id || 'SEASON_1'),
    seasonTitle: String(h?.season_title || 'MedTrail Championship: Season 1'),
    competitionName: String(h?.competition_name || 'MedTrail Championship Season 1'),
    achievement: String(h?.achievement || 'Grand Finale Champion'),
    rank: Number(h?.rank || 1),
    championName: String(h?.champion_name || ''),
    college: String(h?.college || ''),
    batch: String(h?.batch || ''),
    trophyId: String(h?.trophy_id || 'MT-S1-GF-001'),
    winnerPhoto: String(h?.winner_photo || ''),
    status: String(h?.status || 'Crowned Grand Finale Champion'),
    finalScore: Number(h?.final_score || 0),
    accuracyPct: Number(h?.accuracy_pct || 0),
    streakDays: Number(h?.streak_days || 0),
    sessionsIncluded: Array.isArray(h?.sessions_included)
      ? h.sessions_included.map((n: any) => Number(n))
      : [2, 3, 4],
    editionYear: Number(h?.edition_year || 2026),
    isPublished: h?.is_published !== false,
    publishedAt: h?.published_at || null,
    publishedByEmail: h?.published_by_email || null,
    updatedAt: h?.updated_at || null,
  };
}

/**
 * Fetches the authoritative Season 1 Championship archive directly from Supabase:
 *  - Section 1: Exact published Top 5
 *  - Section 2: All 10 verified finalists dynamically ranked from DB records
 *  - Section 4: Published Hall of Fame entries
 * Never hardcodes finalist names, ranks, or IDs.
 */
export async function fetchChampionshipArchiveData(
  seasonId: string = 'SEASON_1'
): Promise<ChampionshipArchivePayload> {
  try {
    const { data, error } = await (supabase.rpc as any)('get_public_championship_archive_data', {
      p_season_id: seasonId,
    });

    if (!error && data) {
      const top5: ChampionshipTop5Entry[] = Array.isArray(data.top5)
        ? data.top5.map((row: any) => ({
            rank: Number(row.rank || 0),
            seatNumber: Number(row.seat_number || 0),
            userId: row.user_id ? String(row.user_id) : null,
            studentName: String(row.student_name || ''),
            college: String(row.college || ''),
            batch: String(row.batch || ''),
            avatarUrl: String(row.avatar_url || ''),
            isPublic: row.is_public !== false,
            totalScore: Number(row.total_score || 0),
            isWinner: Boolean(row.is_winner ?? Number(row.rank) === 1),
          }))
        : [];

      const top10Finalists: ChampionshipTop10FinalistEntry[] = Array.isArray(data.top10_finalists)
        ? data.top10_finalists.map((f: any) => {
            const name = String(f.student_name || '');
            const college = String(f.college || '');
            const batch = String(f.batch || '');
            return {
              userId: f.user_id ? String(f.user_id) : null,
              officialRank: Number(f.official_rank || f.qualification_seat || 0),
              qualificationSeat: Number(f.qualification_seat || 0),
              studentName: name,
              college,
              batch,
              avatarUrl: String(f.avatar_url || ''),
              isPublic: f.is_public !== false,
              isChampion: Boolean(f.is_champion ?? Number(f.official_rank) === 1),
              isTop5: Boolean(f.is_top_5),
              publishedScore:
                typeof f.published_score === 'number' ? f.published_score : null,
              recognitionLabel: String(
                f.recognition_label ||
                  (Number(f.official_rank) === 1 ? 'Season 1 Champion' : 'Season 1 Finalist')
              ),
              badge: f.badge ? mapBadgeRow(f.badge, { name, college, batch }) : null,
            };
          })
        : [];

      const hallOfFame: HallOfFameRecordDB[] = Array.isArray(data.hall_of_fame)
        ? data.hall_of_fame.map(mapHofRow)
        : [];

      return {
        published: Boolean(data.published),
        seasonId: String(data.season_id || seasonId),
        seasonLabel: String(data.season_label || 'Season 1'),
        competitionTitle: String(
          data.competition_title || 'MedTrail Championship Season 1 — Grand Finale'
        ),
        sessionsIncluded: Array.isArray(data.sessions_included)
          ? data.sessions_included.map((n: any) => Number(n))
          : [2, 3, 4],
        publishedAt: data.published_at ? String(data.published_at) : null,
        top5,
        top10Finalists,
        hallOfFame,
      };
    }
  } catch {
    // Fallback strictly to existing published Supabase RPCs if the new archive RPC migration isn't yet applied
  }

  const [finalRes, rosterRes, hofRes] = await Promise.all([
    getPublicFinaleFinalResults(seasonId),
    getPublicFinaleRoster(),
    getPublicHallOfFame(),
  ]);

  const top5MapBySeat = new Map<number, (typeof finalRes.standings)[number]>();
  finalRes.standings.forEach((s) => top5MapBySeat.set(s.seatNumber, s));

  const remaining = rosterRes.filter((r) => !top5MapBySeat.has(r.seatNumber));
  const combined10: ChampionshipTop10FinalistEntry[] = [
    ...finalRes.standings.map((s) => ({
      userId: null,
      officialRank: s.rank,
      qualificationSeat: s.seatNumber,
      studentName: s.studentName,
      college: s.college,
      batch: s.batch,
      avatarUrl: '',
      isPublic: true,
      isChampion: s.rank === 1,
      isTop5: true,
      publishedScore: s.totalScore,
      recognitionLabel: s.rank === 1 ? 'Season 1 Champion' : 'Season 1 Finalist',
      badge: null,
    })),
    ...remaining.map((r, idx) => ({
      userId: null,
      officialRank: finalRes.standings.length + idx + 1,
      qualificationSeat: r.seatNumber,
      studentName: r.studentName,
      college: r.college,
      batch: r.batch,
      avatarUrl: '',
      isPublic: true,
      isChampion: false,
      isTop5: false,
      publishedScore: null,
      recognitionLabel: 'Season 1 Finalist',
      badge: null,
    })),
  ];

  return {
    published: finalRes.published,
    seasonId: finalRes.seasonId,
    seasonLabel: finalRes.seasonLabel,
    competitionTitle: finalRes.competitionTitle,
    sessionsIncluded: finalRes.sessionsIncluded,
    publishedAt: finalRes.publishedAt,
    top5: finalRes.standings.map((s) => ({
      rank: s.rank,
      seatNumber: s.seatNumber,
      userId: null,
      studentName: s.studentName,
      college: s.college,
      batch: s.batch,
      avatarUrl: '',
      isPublic: true,
      totalScore: s.totalScore,
      isWinner: s.isWinner,
    })),
    top10Finalists: combined10,
    hallOfFame: hofRes,
  };
}

export async function fetchPublicStudentProfile(
  userId: string
): Promise<PublicProfileResponse> {
  try {
    const { data, error } = await (supabase.rpc as any)('get_public_student_profile', {
      p_user_id: userId,
    });

    if (error || !data || !data.found) {
      return {
        found: false,
        userId,
        isPublic: false,
        isOwner: false,
        profile: null,
        badges: [],
      };
    }

    const p = data.profile;
    const profile: StudentProfileSummary | null = p
      ? {
          userId: String(p.user_id || userId),
          fullName: String(p.full_name || 'MedTrail Scholar'),
          avatarUrl: String(p.avatar_url || ''),
          college: String(p.college || ''),
          batch: String(p.batch || ''),
          bio: String(p.bio || ''),
          isPublic: data.is_public !== false,
          showCollege: p.show_college !== false,
          showBatch: p.show_batch !== false,
          isFinalist: Boolean(p.is_finalist),
          createdAt: p.created_at ? String(p.created_at) : null,
        }
      : null;

    const badges: DigitalBadgeData[] = Array.isArray(data.badges)
      ? data.badges.map((b: any) =>
          mapBadgeRow(b, {
            name: profile?.fullName,
            college: profile?.college,
            batch: profile?.batch,
          })
        )
      : [];

    return {
      found: true,
      userId,
      isPublic: Boolean(data.is_public),
      isOwner: Boolean(data.is_owner),
      profile,
      badges,
    };
  } catch {
    return {
      found: false,
      userId,
      isPublic: false,
      isOwner: false,
      profile: null,
      badges: [],
    };
  }
}

function mapOwnerProfileResult(data: any): MyProfileResponse {
  if (!data?.success || !data.profile) {
    return {
      success: false,
      error: data?.error || 'Could not load personal profile.',
      profile: null,
      badges: [],
    };
  }

  const p = data.profile;
  const profile: StudentProfileSummary = {
    userId: String(p.user_id || ''),
    fullName: String(p.full_name || 'MedTrail Scholar'),
    email: String(p.email || ''),
    avatarUrl: String(p.avatar_url || ''),
    college: String(p.college || ''),
    batch: String(p.batch || ''),
    bio: String(p.bio || ''),
    isPublic: p.is_public !== false,
    showCollege: p.show_college !== false,
    showBatch: p.show_batch !== false,
    isFinalist: Boolean(p.is_finalist),
    registration: p.registration
      ? {
          passportId: p.registration.passport_id || null,
          approvalStatus: p.registration.approval_status || null,
          medicalCollege: p.registration.medical_college || null,
          batch: p.registration.batch || null,
        }
      : null,
  };

  const badges: DigitalBadgeData[] = Array.isArray(data.badges)
    ? data.badges.map((b: any) =>
        mapBadgeRow(b, {
          name: profile.fullName,
          college: profile.college,
          batch: profile.batch,
        })
      )
    : [];

  return {
    success: true,
    profile,
    badges,
  };
}

export async function fetchMyProfileAndBadges(): Promise<MyProfileResponse> {
  try {
    const { data, error } = await (supabase.rpc as any)('get_my_profile_and_badges');
    if (error) {
      return { success: false, error: error.message, profile: null, badges: [] };
    }
    return mapOwnerProfileResult(data);
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Network error',
      profile: null,
      badges: [],
    };
  }
}

export async function updateMyProfileSettings(params: {
  fullName?: string;
  bio?: string;
  avatarUrl?: string;
  isPublic?: boolean;
  showCollege?: boolean;
  showBatch?: boolean;
}): Promise<MyProfileResponse> {
  try {
    const { data, error } = await (supabase.rpc as any)('update_my_profile_settings', {
      p_full_name: params.fullName ?? null,
      p_bio: params.bio ?? null,
      p_avatar_url: params.avatarUrl ?? null,
      p_is_public: typeof params.isPublic === 'boolean' ? params.isPublic : null,
      p_show_college: typeof params.showCollege === 'boolean' ? params.showCollege : null,
      p_show_batch: typeof params.showBatch === 'boolean' ? params.showBatch : null,
    });
    if (error) {
      return { success: false, error: error.message, profile: null, badges: [] };
    }
    return mapOwnerProfileResult(data);
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Network error',
      profile: null,
      badges: [],
    };
  }
}

export function subscribeToBadgeAndArchiveUpdates(onChange: () => void): () => void {
  const channel = supabase
    .channel('championship_archive_and_badges_rt')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'championship_user_badges' },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'championship_finale_final_publications' },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'championship_hall_of_fame' },
      () => onChange()
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Award,
  Crown,
  GraduationCap,
  Layers,
  Loader2,
  Lock,
  ShieldCheck,
  Trophy,
  UserX,
} from "lucide-react";
import {
  fetchPublicStudentProfile,
  subscribeToBadgeAndArchiveUpdates,
  type PublicProfileResponse,
} from "@/lib/profile-badge-service";
import {
  BadgeDetailModal,
  OfficialFinalistBadge,
  ProfileAvatar,
  formatBadgeAwardDate,
  type DigitalBadgeData,
} from "@/components/championship/official-finalist-badge";

export const Route = createFileRoute("/profile/$userId")({
  head: () => ({
    meta: [
      { title: "Scholar Profile & Official Badges | MedTrailSR" },
      {
        name: "description",
        content:
          "Verified MedTrailSR student profile and permanent MedTrail Championship achievement badges.",
      },
    ],
  }),
  component: PublicStudentProfilePage,
});

function PublicStudentProfilePage() {
  const { userId } = Route.useParams();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PublicProfileResponse | null>(null);
  const [selectedBadge, setSelectedBadge] = useState<DigitalBadgeData | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchPublicStudentProfile(userId);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    load();
    const unsub = subscribeToBadgeAndArchiveUpdates(() => {
      load();
    });
    return () => unsub();
  }, [load]);

  if (loading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <div className="glass rounded-3xl p-8 flex flex-col items-center gap-3">
          <Loader2 className="size-8 animate-spin text-amber-400" />
          <p className="text-sm text-muted-foreground">Loading MedTrail scholar profile...</p>
        </div>
      </div>
    );
  }

  if (!data || !data.found) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <div className="max-w-md w-full rounded-3xl bg-slate-950 border border-slate-800 p-8 text-center space-y-5 shadow-2xl">
          <div className="mx-auto size-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-400">
            <UserX className="size-8" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-black text-white">Profile Not Found</h1>
            <p className="text-xs sm:text-sm text-slate-400">
              We could not locate this MedTrail student profile.
            </p>
          </div>
          <Link
            to="/championship"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider"
          >
            <ArrowLeft className="w-4 h-4" />
            Return to MedTrail Championship
          </Link>
        </div>
      </div>
    );
  }

  if (!data.isPublic && !data.isOwner) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <div className="max-w-md w-full rounded-3xl bg-slate-950 border border-slate-800 p-8 text-center space-y-5 shadow-2xl">
          <div className="mx-auto size-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-amber-400">
            <Lock className="size-8" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-black text-white">Private Scholar Profile</h1>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              This scholar has set their public profile visibility to private. Personal details and achievement badges are hidden according to their privacy preferences.
            </p>
          </div>
          <Link
            to="/championship"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold text-xs"
          >
            <ArrowLeft className="w-4 h-4" />
            Return to MedTrail Championship
          </Link>
        </div>
      </div>
    );
  }

  const profile = data.profile;
  const badges = data.badges;
  const primaryBadge = badges[0] || null;
  const isChampion = badges.some((b) => b.variant === "champion" || b.officialRank === 1);

  return (
    <div className="min-h-screen bg-[#07090F] text-slate-100 py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/championship"
            className="inline-flex items-center gap-2 text-xs font-mono font-semibold text-slate-400 hover:text-white transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to MedTrail Championship</span>
          </Link>

          {data.isOwner && (
            <Link
              to="/profile"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-bold text-amber-300 transition"
            >
              Manage My Profile &amp; Privacy
            </Link>
          )}
        </div>

        {/* Public Identity Banner with Official Badge near Student Name */}
        <section
          className={`rounded-3xl border p-6 sm:p-10 shadow-2xl relative overflow-hidden ${
            isChampion
              ? "border-amber-500/45 bg-gradient-to-br from-[#17130A] via-[#0B0E16] to-slate-950"
              : "border-slate-800 bg-gradient-to-br from-slate-900/95 via-[#0B0F19] to-slate-950"
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              <ProfileAvatar
                name={profile?.fullName || "MedTrail Scholar"}
                avatarUrl={profile?.avatarUrl ?? null}
                isChampion={isChampion}
                size="xl"
              />

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                    {profile?.fullName || "MedTrail Scholar"}
                  </h1>

                  {primaryBadge && (
                    <button
                      type="button"
                      onClick={() => setSelectedBadge(primaryBadge)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-bold border transition hover:scale-105 cursor-pointer ${
                        isChampion
                          ? "bg-amber-500/20 border-amber-400/50 text-amber-300"
                          : "bg-slate-800/90 border-slate-600 text-slate-200"
                      }`}
                      title="Click to inspect official badge details"
                    >
                      {isChampion ? (
                        <Crown className="w-3.5 h-3.5 text-amber-400" />
                      ) : (
                        <Award className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      <span>
                        {isChampion
                          ? "Season 1 Champion · Rank #1"
                          : `Season 1 Finalist · Rank #${primaryBadge.officialRank}`}
                      </span>
                    </button>
                  )}
                </div>

                {profile?.bio && (
                  <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
                    {profile.bio}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300 pt-1">
                  {profile?.college && (
                    <span className="inline-flex items-center gap-1.5">
                      <GraduationCap className="w-4 h-4 text-amber-400" />
                      {profile.college}
                    </span>
                  )}
                  {profile?.batch && (
                    <span className="inline-flex items-center gap-1.5 text-slate-400">
                      <Layers className="w-4 h-4 text-slate-400" />
                      {profile.batch}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {primaryBadge && (
              <button
                type="button"
                onClick={() => setSelectedBadge(primaryBadge)}
                className="shrink-0 self-start md:self-center group cursor-pointer transition-transform hover:scale-105"
                title="View official MedTrail Championship badge"
              >
                <OfficialFinalistBadge
                  variant={primaryBadge.variant}
                  officialRank={primaryBadge.officialRank}
                  size="sm"
                />
              </button>
            )}
          </div>
        </section>

        {/* ACHIEVEMENTS / OFFICIAL DIGITAL BADGES SECTION */}
        <section className="rounded-3xl border border-amber-500/30 bg-gradient-to-b from-[#111015] via-[#0A0D14] to-slate-950 p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-widest text-amber-400">
                <Trophy className="w-4 h-4" />
                Verified Honors &amp; Accolades
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                Achievements &amp; Official Badges
              </h2>
            </div>
            <span className="px-3 py-1 rounded-full bg-slate-900 border border-slate-700 text-xs font-mono text-slate-300 self-start sm:self-center">
              Issued by MedTrailSR
            </span>
          </div>

          {badges.length === 0 ? (
            <div className="p-8 rounded-2xl border border-slate-800 bg-slate-950/60 text-center text-xs text-slate-400">
              No public Championship badges are displayed on this profile.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {badges.map((badge) => {
                const isChamp = badge.variant === "champion" || badge.officialRank === 1;
                return (
                  <button
                    key={badge.id || `${badge.seasonId}-${badge.officialRank}`}
                    type="button"
                    onClick={() => setSelectedBadge(badge)}
                    className={`text-left rounded-2xl border p-6 transition-all duration-300 hover:-translate-y-1 cursor-pointer flex flex-col sm:flex-row items-center gap-5 ${
                      isChamp
                        ? "bg-gradient-to-br from-amber-500/15 via-[#14110B] to-slate-950 border-amber-500/50 shadow-xl shadow-amber-500/10"
                        : "bg-gradient-to-br from-slate-900/90 via-[#0C1018] to-slate-950 border-slate-700/80 hover:border-slate-500"
                    }`}
                  >
                    <div className="shrink-0">
                      <OfficialFinalistBadge
                        variant={badge.variant}
                        officialRank={badge.officialRank}
                        size="sm"
                      />
                    </div>

                    <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-slate-950 border border-slate-800 text-amber-300">
                        <ShieldCheck className="w-3 h-3 text-emerald-400" />
                        {isChamp ? "Season 1 Champion" : "Season 1 Finalist"}
                      </div>

                      <h3 className="text-base font-black text-white leading-snug">
                        {badge.competitionName}
                        <span className="block text-xs font-mono text-amber-300 mt-0.5">
                          {badge.subtitle} · Rank #{badge.officialRank}
                        </span>
                      </h3>

                      <p className="text-xs text-slate-400 line-clamp-2">{badge.description}</p>

                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1 text-[11px] text-slate-400 font-mono">
                        <span>Issuer: {badge.issuer}</span>
                        <span>&bull;</span>
                        <span>{formatBadgeAwardDate(badge.awardedAt)}</span>
                      </div>

                      <div className="text-[11px] font-semibold text-amber-300 pt-0.5">
                        Click badge to inspect official details &rarr;
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <BadgeDetailModal badge={selectedBadge} onClose={() => setSelectedBadge(null)} />
    </div>
  );
}

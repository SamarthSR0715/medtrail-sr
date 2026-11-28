import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Award,
  CheckCircle2,
  ChevronRight,
  Crown,
  Gift,
  GraduationCap,
  Layers,
  Loader2,
  Medal,
  Share2,
  ShieldCheck,
  Sparkles,
  Trophy,
} from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { checkStudentChampionshipRegistration } from "@/lib/championship-service";
import { EditRegistrationDialog } from "@/components/championship/edit-registration-dialog";
import {
  BadgeDetailModal,
  OfficialFinalistBadge,
  ProfileAvatar,
  type DigitalBadgeData,
} from "@/components/championship/official-finalist-badge";
import {
  fetchChampionshipArchiveData,
  subscribeToBadgeAndArchiveUpdates,
  type ChampionshipArchivePayload,
} from "@/lib/profile-badge-service";
import trophyImg from "@/assets/championship-trophy.jpg";
import hoodieImg from "@/assets/championship-hoodie.jpg";

export const Route = createFileRoute("/championship")({
  head: () => ({
    meta: [
      { title: "MedTrail Championship — Season 1 Official Results & Archive | MedTrailSR" },
      {
        name: "description",
        content:
          "Official permanent archive of MedTrail Championship Season 1: published Top 5 Finale results, Top 10 national finalists, Season 1 rewards, and MedTrail Hall of Fame.",
      },
    ],
  }),
  component: ChampionshipArchivePage,
});

function ChampionshipArchivePage() {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [archive, setArchive] = useState<ChampionshipArchivePayload | null>(null);
  const [selectedBadge, setSelectedBadge] = useState<DigitalBadgeData | null>(null);
  const [showShareToast, setShowShareToast] = useState(false);

  // Preserve optional Edit Registration modal trigger from Account dropdown without cluttering archive UI
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [regContext, setRegContext] = useState<{
    name: string;
    email: string;
    college: string;
    collegeId: string | null;
    batch: string;
  }>({
    name: "",
    email: "",
    college: "",
    collegeId: null,
    batch: "2024 Batch → 2nd Year MBBS",
  });

  const loadArchive = useCallback(async () => {
    try {
      const data = await fetchChampionshipArchiveData("SEASON_1");
      setArchive(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadArchive();
    const unsubscribe = subscribeToBadgeAndArchiveUpdates(() => {
      loadArchive();
    });
    return () => {
      unsubscribe();
    };
  }, [loadArchive]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get("editRegistration") === "true") {
      setIsEditDialogOpen(true);
    }
    const handleOpen = () => setIsEditDialogOpen(true);
    window.addEventListener("open-edit-registration", handleOpen);
    return () => {
      window.removeEventListener("open-edit-registration", handleOpen);
    };
  }, []);

  useEffect(() => {
    if (!user?.email) return;
    checkStudentChampionshipRegistration(user.email)
      .then((res) => {
        if (res.isRegistered && res.registration) {
          setRegContext({
            name: res.registration.full_name || "",
            email: res.registration.email || user.email || "",
            college: res.registration.medical_college || "",
            collegeId: res.registration.medical_college_id || null,
            batch: res.registration.batch || "2024 Batch → 2nd Year MBBS",
          });
        }
      })
      .catch(() => {});
  }, [user?.email]);

  const handleShare = () => {
    if (typeof window === "undefined") return;
    if (navigator.share) {
      navigator
        .share({
          title: "MedTrail Championship — Season 1 Official Archive",
          text: "View the official Season 1 MedTrail Championship Top 5 Results, Top 10 Finalists, and Hall of Fame.",
          url: window.location.href,
        })
        .catch(() => {});
    } else {
      navigator.clipboard.writeText(window.location.href);
      setShowShareToast(true);
      setTimeout(() => setShowShareToast(false), 3000);
    }
  };

  // Published Top 5 strictly (never ranks 6-10)
  const publishedTop5 = useMemo(() => {
    if (!archive?.published) return [];
    return archive.top5.slice(0, 5);
  }, [archive]);

  const championTop5Row = publishedTop5.find((r) => r.rank === 1) || null;
  const runnerUpTop5Rows = publishedTop5.filter((r) => r.rank >= 2 && r.rank <= 5);

  const top10Finalists = useMemo(() => archive?.top10Finalists || [], [archive]);

  // Deduplicate Hall of Fame records strictly by id/season+achievement+rank as defense-in-depth
  const hallOfFameEntries = useMemo(() => {
    const raw = archive?.hallOfFame || [];
    const seen = new Set<string>();
    return raw.filter((item) => {
      const key = `${item.seasonId}_${item.achievement}_${item.rank}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [archive]);

  const championFinalistUserId = useMemo(() => {
    const match = top10Finalists.find((f) => f.isChampion || f.officialRank === 1);
    return match?.userId || championTop5Row?.userId || null;
  }, [top10Finalists, championTop5Row]);

  // Representative preview badges for Section 3 (Season 1 Rewards showcase)
  const championPreviewBadge: DigitalBadgeData = {
    seasonId: "SEASON_1",
    badgeCode: "S1_CHAMPION_TOP10",
    variant: "champion",
    officialRank: 1,
    title: "MEDTRAIL CHAMPIONSHIP",
    subtitle: "SEASON 1 — TOP 10 FINALIST",
    competitionName: "MedTrail Championship",
    achievementLabel: "Season 1 Champion · Rank #1",
    description:
      "Official Season 1 Champion digital achievement credential awarded to Rank #1 among the verified Top 10 National Finalists.",
    issuer: "MedTrailSR",
    awardedAt: archive?.publishedAt || null,
  };

  const finalistPreviewBadge: DigitalBadgeData = {
    seasonId: "SEASON_1",
    badgeCode: "S1_TOP10_FINALIST",
    variant: "finalist",
    officialRank: 2,
    title: "MEDTRAIL CHAMPIONSHIP",
    subtitle: "SEASON 1 — TOP 10 FINALIST",
    competitionName: "MedTrail Championship",
    achievementLabel: "Season 1 Finalist · Top 10",
    description:
      "Official Season 1 Finalist digital achievement credential permanently attached to each of the 10 verified Season 1 Finalists.",
    issuer: "MedTrailSR",
    awardedAt: archive?.publishedAt || null,
  };

  return (
    <div className="min-h-screen bg-[#06080D] text-slate-100 relative overflow-x-hidden selection:bg-amber-500 selection:text-slate-950">
      {/* Editorial obsidian & subtle metallic ambient backdrop */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute -top-44 left-1/4 w-[32rem] h-[32rem] bg-amber-500/8 rounded-full blur-[160px]" />
        <div className="absolute top-1/2 -right-36 w-[28rem] h-[28rem] bg-slate-400/5 rounded-full blur-[150px]" />
        <div className="absolute inset-0 bg-[radial-gradient(#1f2937_1px,transparent_1px)] [background-size:32px_32px] opacity-20" />
      </div>

      {showShareToast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-slate-900/95 border border-amber-500/40 text-amber-200 text-xs font-semibold shadow-2xl backdrop-blur-md">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>MedTrail Championship link copied!</span>
        </div>
      )}

      {/* Permanent Editorial Championship Header */}
      <header className="relative z-10 border-b border-slate-800/80 bg-[#080B12]/90 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <Link to="/" className="hover:text-white transition">
                Home
              </Link>
              <span>/</span>
              <span className="text-amber-300 font-bold">MedTrail Championship</span>
            </nav>

            <div className="flex items-center gap-2.5">
              {user && (
                <Link
                  to="/profile"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 transition"
                >
                  <Award className="w-3.5 h-3.5 text-amber-400" />
                  <span>My Profile &amp; Badges</span>
                </Link>
              )}

              <button
                type="button"
                onClick={handleShare}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 transition cursor-pointer"
                title="Share MedTrail Championship"
              >
                <Share2 className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Share</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-3 max-w-3xl">
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/35 text-amber-300 text-[11px] font-mono font-bold uppercase tracking-[0.2em]">
                <Crown className="w-3.5 h-3.5 text-amber-400" />
                Season 1 Official Archive
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight text-white leading-[1.06]">
                MedTrail{" "}
                <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-yellow-200 bg-clip-text text-transparent">
                  Championship
                </span>
              </h1>

              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                The permanent archive of MedTrail Championship Season 1 — preserving official Grand Finale results, verified Top 10 national finalists, official awards, and the MedTrail Hall of Fame.
              </p>
            </div>

            {/* Section Anchor Navigation (Strictly 4 sections, zero leaderboard shortcut) */}
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="#official-results"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-xs font-bold text-amber-200 transition"
              >
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                Official Results
              </a>
              <a
                href="#top-10-finalists"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-200 transition"
              >
                <Award className="w-3.5 h-3.5 text-slate-300" />
                Top 10 Finalists
              </a>
              <a
                href="#rewards"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-200 transition"
              >
                <Gift className="w-3.5 h-3.5 text-amber-300" />
                Season 1 Rewards
              </a>
              <a
                href="#hall-of-fame"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-200 transition"
              >
                <Crown className="w-3.5 h-3.5 text-amber-400" />
                Hall of Fame
              </a>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content — ONLY these 4 sections, in this exact order */}
      <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-16 sm:space-y-24">
        {/* ═══════════════════════════════════════════════════════════════════════
            SECTION 1 — OFFICIAL FINALE RESULTS (TOP 5 ONLY)
            ═══════════════════════════════════════════════════════════════════════ */}
        <section id="official-results" className="space-y-8 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-[0.2em] text-amber-400">
                <Trophy className="w-4 h-4" />
                Published Top 5 Standings
              </div>
              <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                Season 1 — Official Finale Results
              </h2>
              <p className="text-xs sm:text-sm text-slate-400">
                Cumulative verified standings across Grand Finale Sessions{" "}
                {(archive?.sessionsIncluded || [2, 3, 4]).join(", ")} — permanently sealed in Supabase.
              </p>
            </div>

            {archive?.publishedAt && (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-mono font-bold self-start sm:self-auto">
                <ShieldCheck className="w-3.5 h-3.5" />
                Official Published Result
              </span>
            )}
          </div>

          {loading ? (
            <div className="rounded-3xl border border-slate-800 bg-slate-950/80 p-12 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
              <p className="text-xs font-mono text-slate-400">
                Loading published Season 1 Finale results from Supabase...
              </p>
            </div>
          ) : !archive?.published || publishedTop5.length === 0 ? (
            <div className="rounded-3xl border border-slate-800 bg-slate-950/80 p-10 text-center space-y-2">
              <Trophy className="w-8 h-8 text-amber-400 mx-auto" />
              <h3 className="text-lg font-bold text-white">Official Finale Results Pending Publication</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Once the official Season 1 publication record is released in Supabase, the verified Top 5 will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* RANK 1 — SPECIAL CHAMPION PRESENTATION */}
              {championTop5Row && (
                <div className="relative rounded-3xl border border-amber-400/50 bg-gradient-to-br from-[#1B150A] via-[#0D1017] to-[#07090E] p-6 sm:p-8 lg:p-10 shadow-2xl shadow-amber-500/10 overflow-hidden">
                  <div className="absolute -right-24 -top-24 w-72 h-72 bg-amber-500/12 rounded-full blur-3xl pointer-events-none" />

                  <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                      <div className="relative self-start sm:self-auto">
                        <ProfileAvatar
                          name={championTop5Row.studentName}
                          avatarUrl={championTop5Row.avatarUrl}
                          isChampion
                          size="xl"
                        />
                        <span className="absolute -top-2 -right-2 size-8 rounded-full bg-gradient-to-br from-amber-300 to-yellow-600 text-slate-950 font-mono font-black text-xs flex items-center justify-center border-2 border-[#0D1017] shadow-lg">
                          #1
                        </span>
                      </div>

                      <div className="space-y-2">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[11px] font-mono font-bold uppercase tracking-widest">
                          <Crown className="w-3.5 h-3.5 text-amber-400" />
                          Rank #1 &bull; Season 1 Champion
                        </div>

                        <h3 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
                          {championTop5Row.studentName}
                        </h3>

                        {(championTop5Row.college || championTop5Row.batch) && (
                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                            {championTop5Row.college && (
                              <span className="inline-flex items-center gap-1.5">
                                <GraduationCap className="w-4 h-4 text-amber-400" />
                                {championTop5Row.college}
                              </span>
                            )}
                            {championTop5Row.batch && (
                              <span className="inline-flex items-center gap-1.5 text-slate-400">
                                <Layers className="w-3.5 h-3.5 text-slate-500" />
                                {championTop5Row.batch}
                              </span>
                            )}
                          </div>
                        )}

                        {championTop5Row.userId && (
                          <div className="pt-1">
                            <Link
                              to="/profile/$userId"
                              params={{ userId: championTop5Row.userId }}
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 hover:text-amber-200 transition"
                            >
                              <span>View Champion Profile &amp; Official Badge</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </Link>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-6 self-start lg:self-center">
                      <div className="px-6 py-4 rounded-2xl bg-black/55 border border-amber-500/40 text-left sm:text-right">
                        <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-amber-300/80">
                          Official Score
                        </div>
                        <div className="text-4xl sm:text-5xl font-black font-mono text-amber-300 tracking-tight mt-0.5">
                          {championTop5Row.totalScore.toLocaleString()}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 uppercase tracking-wider">
                          Published Points
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* RANKS 2–5 — PREMIUM RANKING CARDS */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {runnerUpTop5Rows.map((row) => {
                  const cardContent = (
                    <div className="h-full rounded-2xl border border-slate-800/90 hover:border-amber-500/45 bg-gradient-to-br from-[#0F131C] via-[#0B0E15] to-[#07090E] p-5 sm:p-6 transition-all duration-300 hover:-translate-y-0.5 shadow-xl flex items-center justify-between gap-4">
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="relative shrink-0">
                          <ProfileAvatar
                            name={row.studentName}
                            avatarUrl={row.avatarUrl}
                            size="md"
                          />
                          <span
                            className={`absolute -top-1.5 -right-1.5 size-6 rounded-full font-mono font-black text-[11px] flex items-center justify-center border border-[#0B0E15] ${
                              row.rank === 2
                                ? "bg-slate-200 text-slate-950"
                                : row.rank === 3
                                ? "bg-amber-700 text-amber-100"
                                : "bg-slate-800 text-slate-200"
                            }`}
                          >
                            #{row.rank}
                          </span>
                        </div>

                        <div className="min-w-0 space-y-1">
                          <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                            Rank #{row.rank} &bull; Official Top 5
                          </div>
                          <h4 className="text-base sm:text-lg font-black text-white truncate">
                            {row.studentName}
                          </h4>
                          {row.college && (
                            <p className="text-xs text-slate-400 truncate">{row.college}</p>
                          )}
                          {row.batch && (
                            <p className="text-[11px] font-mono text-slate-500 truncate">{row.batch}</p>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 pl-3 border-l border-slate-800/80">
                        <div className="text-2xl font-black font-mono text-white">
                          {row.totalScore.toLocaleString()}
                        </div>
                        <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400">
                          Points
                        </div>
                      </div>
                    </div>
                  );

                  return row.userId ? (
                    <Link
                      key={row.rank}
                      to="/profile/$userId"
                      params={{ userId: row.userId }}
                      className="block group"
                    >
                      {cardContent}
                    </Link>
                  ) : (
                    <div key={row.rank}>{cardContent}</div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* ═══════════════════════════════════════════════════════════════════════
            SECTION 2 — SEASON 1 TOP 10 FINALISTS
            ═══════════════════════════════════════════════════════════════════════ */}
        <section id="top-10-finalists" className="space-y-8 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-[0.2em] text-slate-300">
                <Award className="w-4 h-4 text-amber-400" />
                Verified National Finalists
              </div>
              <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                Season 1 Top 10 Finalists
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
                Recognizing all ten official MedTrail Championship Season 1 finalists. Select any finalist card to open their public MedTrail profile and digital badge credential.
              </p>
            </div>

            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-900 border border-slate-700 text-slate-300 text-xs font-mono font-bold self-start sm:self-auto">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              {top10Finalists.length} Official Finalists
            </span>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {Array.from({ length: 10 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-44 rounded-2xl bg-slate-900/50 border border-slate-800 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {top10Finalists.map((finalist) => {
                const isChamp = finalist.isChampion || finalist.officialRank === 1;
                const cardInner = (
                  <div
                    className={`h-full rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 transition-all duration-300 hover:-translate-y-1 relative overflow-hidden ${
                      isChamp
                        ? "border-amber-400/60 bg-gradient-to-b from-[#1D160A] via-[#0E1118] to-[#07090E] shadow-xl shadow-amber-500/10"
                        : "border-slate-800/90 hover:border-slate-600 bg-gradient-to-b from-[#0E121B] to-[#07090D]"
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg font-mono text-[11px] font-black border ${
                            isChamp
                              ? "bg-amber-500/20 text-amber-300 border-amber-400/50"
                              : "bg-slate-900 text-slate-200 border-slate-700"
                          }`}
                        >
                          Rank #{finalist.officialRank}
                        </span>

                        {finalist.isPublic && (
                          <OfficialFinalistBadge
                            variant={isChamp ? "champion" : "finalist"}
                            officialRank={finalist.officialRank}
                            size="xs"
                          />
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <ProfileAvatar
                          name={finalist.studentName}
                          avatarUrl={finalist.avatarUrl}
                          isChampion={isChamp}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <h3 className="text-sm font-black text-white truncate">
                            {finalist.studentName}
                          </h3>
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider ${
                              isChamp ? "text-amber-300" : "text-slate-400"
                            }`}
                          >
                            {isChamp ? (
                              <>
                                <Crown className="w-3 h-3 text-amber-400" />
                                Season 1 Champion
                              </>
                            ) : (
                              <>
                                <Medal className="w-3 h-3 text-slate-400" />
                                Top 10 Finalist
                              </>
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1 text-[11px] text-slate-400">
                        {finalist.college && (
                          <p className="truncate" title={finalist.college}>
                            {finalist.college}
                          </p>
                        )}
                        {finalist.batch && (
                          <p className="font-mono text-[10px] text-slate-500 truncate">
                            {finalist.batch}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-semibold">
                      <span className={isChamp ? "text-amber-300" : "text-slate-300"}>
                        {finalist.userId ? "View Public Profile" : "Verified Finalist"}
                      </span>
                      {finalist.userId && (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
                      )}
                    </div>
                  </div>
                );

                return finalist.userId ? (
                  <Link
                    key={`${finalist.officialRank}-${finalist.qualificationSeat}`}
                    to="/profile/$userId"
                    params={{ userId: finalist.userId }}
                    className="block group h-full"
                  >
                    {cardInner}
                  </Link>
                ) : (
                  <div key={`${finalist.officialRank}-${finalist.qualificationSeat}`} className="h-full">
                    {cardInner}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ═══════════════════════════════════════════════════════════════════════
            SECTION 3 — SEASON 1 REWARDS
            ═══════════════════════════════════════════════════════════════════════ */}
        <section id="rewards" className="space-y-8 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-[0.2em] text-amber-400">
                <Gift className="w-4 h-4" />
                Official Prize &amp; Recognition Hierarchy
              </div>
              <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                Season 1 Rewards
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
                Official Championship honors for Season 1 winners and all Top 10 national finalists. Physical rewards remain pending delivery confirmation until dispatch verification.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* RANK 1 REWARD: CHAMPION TROPHY + WINNER HOODIE */}
            <article className="rounded-3xl border border-amber-500/45 bg-gradient-to-b from-[#1A150B] via-[#0D1017] to-[#07090D] p-6 space-y-5 shadow-2xl flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 text-xs font-mono font-bold uppercase">
                    <Crown className="w-3.5 h-3.5 text-amber-400" />
                    Rank 1 Exclusive
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">Trophy ID: MT-S1-001</span>
                </div>

                <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-amber-500/25">
                  <img
                    src={trophyImg}
                    alt="MedTrail Season 1 Champion Trophy"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = "/championship-trophy.jpg";
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                  <div className="absolute bottom-3 left-3 right-3">
                    <h3 className="text-lg font-black text-white">
                      Season 1 Champion Trophy + Winner Hoodie
                    </h3>
                  </div>
                </div>

                <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>Custom-engraved Season 1 Obsidian Championship Trophy.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>Official Season 1 Champion Winner Hoodie &amp; Champion Digital Badge.</span>
                  </li>
                </ul>
              </div>

              <div className="pt-3 border-t border-slate-800/80 text-[11px] font-mono text-amber-300/90">
                Fulfillment Status: Pending Delivery Confirmation
              </div>
            </article>

            {/* RANK 2 REWARD: RUNNER-UP HOODIE */}
            <article className="rounded-3xl border border-slate-700/80 bg-gradient-to-b from-[#101520] via-[#0B0E16] to-[#07090D] p-6 space-y-5 shadow-2xl flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800 border border-slate-600 text-slate-200 text-xs font-mono font-bold uppercase">
                    <Medal className="w-3.5 h-3.5 text-slate-300" />
                    Rank 2 Exclusive
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">Limited Edition</span>
                </div>

                <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-slate-800">
                  <img
                    src={hoodieImg}
                    alt="MedTrail Season 1 Runner-up Hoodie"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = "/championship-hoodie.jpg";
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                  <div className="absolute bottom-3 left-3 right-3">
                    <h3 className="text-lg font-black text-white">Runner-up Hoodie</h3>
                  </div>
                </div>

                <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                    <span>Limited-edition MedTrail Runner-up Hoodie (heavyweight French terry).</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                    <span>Verified Season 1 Top 10 Finalist Digital Badge (Rank #2).</span>
                  </li>
                </ul>
              </div>

              <div className="pt-3 border-t border-slate-800/80 text-[11px] font-mono text-slate-400">
                Fulfillment Status: Pending Delivery Confirmation
              </div>
            </article>

            {/* ALL TOP 10: OFFICIAL DIGITAL FINALIST BADGE + RECOGNITION */}
            <article className="rounded-3xl border border-amber-500/30 bg-gradient-to-b from-[#121118] via-[#0B0E15] to-[#07090D] p-6 space-y-5 shadow-2xl flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-mono font-bold uppercase">
                    <Sparkles className="w-3.5 h-3.5" />
                    All Top 10 Finalists
                  </span>
                  <span className="text-[11px] font-mono text-emerald-400 font-bold">Permanent</span>
                </div>

                <div className="flex items-center justify-center gap-4 py-4 px-3 rounded-2xl bg-slate-950/90 border border-slate-800/90">
                  <button
                    type="button"
                    onClick={() => setSelectedBadge(championPreviewBadge)}
                    className="group cursor-pointer transition-transform hover:scale-105 text-center space-y-1"
                    title="Inspect Rank #1 Champion Badge"
                  >
                    <OfficialFinalistBadge variant="champion" officialRank={1} size="sm" />
                    <div className="text-[10px] font-mono text-amber-300 font-bold">Rank #1 Edition</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedBadge(finalistPreviewBadge)}
                    className="group cursor-pointer transition-transform hover:scale-105 text-center space-y-1"
                    title="Inspect Ranks 2–10 Finalist Badge"
                  >
                    <OfficialFinalistBadge variant="finalist" officialRank={2} size="sm" />
                    <div className="text-[10px] font-mono text-slate-300 font-bold">Ranks #2–10 Edition</div>
                  </button>
                </div>

                <div>
                  <h3 className="text-lg font-black text-white">
                    Official Digital Finalist Badge + Season 1 Recognition
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed mt-1.5">
                    Every verified Season 1 Top 10 Finalist permanently receives their ranked MedTrail Championship digital badge on both their personal and public MedTrail profiles.
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800/80 text-[11px] font-mono text-emerald-400">
                Digital Credential Status: Permanently Attached to Finalist Profiles
              </div>
            </article>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════════════════════════════
            SECTION 4 — MEDTRAIL HALL OF FAME
            ═══════════════════════════════════════════════════════════════════════ */}
        <section id="hall-of-fame" className="space-y-8 scroll-mt-24 pb-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-[0.2em] text-amber-400">
                <Crown className="w-4 h-4" />
                Permanent Honor Roll
              </div>
              <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                MedTrail Hall of Fame
              </h2>
              <p className="text-xs sm:text-sm text-slate-400">
                Officially crowned MedTrail Championship champions preserved across competition seasons.
              </p>
            </div>
            <span className="px-3.5 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-xs font-mono font-bold text-amber-300 self-start sm:self-auto">
              VERIFIED ARCHIVE RECORD
            </span>
          </div>

          {loading ? (
            <div className="rounded-3xl border border-slate-800 bg-slate-950/80 p-10 flex items-center justify-center gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
              <span className="text-xs font-mono text-slate-400">Loading Hall of Fame...</span>
            </div>
          ) : hallOfFameEntries.length === 0 ? (
            <div className="rounded-3xl border border-slate-800 bg-slate-950/80 p-10 text-center space-y-2">
              <Crown className="w-8 h-8 text-amber-400 mx-auto" />
              <h3 className="text-lg font-bold text-white">Hall of Fame Record Pending</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                No published Hall of Fame records found yet. Super Admin can publish champions from Finale Result Control.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {hallOfFameEntries.map((entry) => {
                const profileTarget =
                  entry.seasonId === "SEASON_1" && entry.rank === 1 ? championFinalistUserId : null;

                return (
                  <article
                    key={entry.id}
                    className="rounded-3xl border border-amber-500/40 bg-gradient-to-br from-[#16130C] via-[#0D1017] to-[#07090D] p-6 sm:p-7 space-y-5 shadow-2xl relative overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-bold text-amber-400">
                        {entry.competitionName} &bull; {entry.seasonId} ({entry.editionYear})
                      </span>
                      <span className="px-2.5 py-1 rounded-full font-mono text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0">
                        Trophy: {entry.trophyId}
                      </span>
                    </div>

                    <div className="flex items-center gap-4">
                      <ProfileAvatar
                        name={entry.championName}
                        avatarUrl={entry.winnerPhoto}
                        isChampion
                        size="lg"
                      />

                      <div className="space-y-1 min-w-0">
                        <div className="text-[11px] font-mono uppercase tracking-wider text-amber-400 font-bold">
                          Rank #{entry.rank} &bull; {entry.achievement}
                        </div>
                        <h3 className="text-2xl font-black text-white truncate">
                          {entry.championName}
                        </h3>
                        {(entry.college || entry.batch) && (
                          <div className="text-xs text-slate-300 truncate">
                            {entry.college}
                            {entry.batch ? ` · ${entry.batch}` : ""}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-slate-800 text-center font-mono">
                      <div className="p-3 rounded-xl bg-slate-950/85 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans">Final Score</div>
                        <div className="font-black text-sm text-amber-300 mt-0.5">
                          {entry.finalScore.toLocaleString()} PTS
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950/85 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans">Sessions</div>
                        <div className="font-bold text-xs text-white mt-0.5">
                          {entry.sessionsIncluded.join(", ")}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950/85 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans">Status</div>
                        <div className="font-bold text-[11px] text-emerald-300 mt-0.5 truncate">
                          {entry.status}
                        </div>
                      </div>
                    </div>

                    {profileTarget && (
                      <div className="pt-1">
                        <Link
                          to="/profile/$userId"
                          params={{ userId: profileTarget }}
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 hover:text-amber-200 transition"
                        >
                          <span>View Champion Profile &amp; Official Badge</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    )}
                  </article>
                );
              })}

              {/* Future Season Placeholder */}
              <div className="rounded-3xl border border-dashed border-slate-800 bg-slate-950/50 p-7 flex flex-col items-center justify-center text-center space-y-3">
                <Crown className="w-8 h-8 text-slate-600" />
                <h3 className="text-base font-bold text-slate-300">Season 2 — Future Edition</h3>
                <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
                  The next MedTrail Championship winner will be permanently inscribed here upon conclusion of Season 2.
                </p>
                <span className="px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-500">
                  Trophy ID: MT-S2-GF-001
                </span>
              </div>
            </div>
          )}
        </section>
      </main>

      <BadgeDetailModal badge={selectedBadge} onClose={() => setSelectedBadge(null)} />

      <EditRegistrationDialog
        isOpen={isEditDialogOpen}
        onClose={() => setIsEditDialogOpen(false)}
        currentCollege={regContext.college}
        currentCollegeId={regContext.collegeId}
        currentBatch={regContext.batch}
        studentName={regContext.name || user?.user_metadata?.["full_name"]}
        studentEmail={user?.email || regContext.email}
        onSuccess={(updated) => {
          setRegContext((prev) => ({
            ...prev,
            college: updated.college,
            collegeId: updated.collegeId || null,
            batch: updated.batch,
          }));
        }}
      />
    </div>
  );
}

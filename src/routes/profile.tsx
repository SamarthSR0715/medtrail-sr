import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Award,
  CheckCircle2,
  Copy,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  GraduationCap,
  Layers,
  Loader2,
  Lock,
  Save,
  ShieldCheck,
  Sparkles,
  Trophy,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/auth-context";
import {
  fetchMyProfileAndBadges,
  updateMyProfileSettings,
  type StudentProfileSummary,
} from "@/lib/profile-badge-service";
import {
  BadgeDetailModal,
  OfficialFinalistBadge,
  ProfileAvatar,
  formatBadgeAwardDate,
  type DigitalBadgeData,
} from "@/components/championship/official-finalist-badge";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "My Profile & Official Badges | MedTrailSR" },
      {
        name: "description",
        content:
          "Manage your MedTrailSR scholar profile, public visibility privacy settings, and permanent Championship achievement badges.",
      },
    ],
  }),
  component: PersonalProfilePage,
});

function PersonalProfilePage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<StudentProfileSummary | null>(null);
  const [badges, setBadges] = useState<DigitalBadgeData[]>([]);
  const [selectedBadge, setSelectedBadge] = useState<DigitalBadgeData | null>(null);

  // Editable state
  const [fullName, setFullName] = useState("");
  const [bio, setBio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [showCollege, setShowCollege] = useState(true);
  const [showBatch, setShowBatch] = useState(true);

  const loadProfile = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await fetchMyProfileAndBadges();
      if (res.success && res.profile) {
        setProfile(res.profile);
        setBadges(res.badges);
        setFullName(res.profile.fullName);
        setBio(res.profile.bio);
        setAvatarUrl(res.profile.avatarUrl);
        setIsPublic(res.profile.isPublic);
        setShowCollege(res.profile.showCollege);
        setShowBatch(res.profile.showBatch);
      } else {
        setProfile({
          userId: user.id,
          fullName: user.user_metadata?.["full_name"] || user.email?.split("@")[0] || "MedTrail Scholar",
          email: user.email || "",
          avatarUrl: "",
          college: "",
          batch: "",
          bio: "",
          isPublic: true,
          showCollege: true,
          showBatch: true,
          isFinalist: false,
        });
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      loadProfile();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, loadProfile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving) return;
    setSaving(true);
    try {
      const res = await updateMyProfileSettings({
        fullName,
        bio,
        avatarUrl,
        isPublic,
        showCollege,
        showBatch,
      });
      if (!res.success || !res.profile) {
        toast.error(res.error || "Could not update profile settings.");
        return;
      }
      setProfile(res.profile);
      setBadges(res.badges);
      toast.success("Profile & privacy settings saved.");
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPublicUrl = async () => {
    if (!user || typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/profile/${user.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Public profile link copied!");
    } catch {
      toast.info(shareUrl);
    }
  };

  if (authLoading || (user && loading)) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <div className="glass rounded-3xl p-8 flex flex-col items-center gap-3">
          <Loader2 className="size-8 animate-spin text-amber-400" />
          <p className="text-sm text-muted-foreground">Loading your MedTrail profile & official badges...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <div className="max-w-md w-full rounded-3xl bg-slate-950/90 border border-slate-800 p-8 text-center space-y-5 shadow-2xl">
          <div className="mx-auto size-16 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Lock className="size-8" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-black text-white">Sign In to View Your Profile</h1>
            <p className="text-xs sm:text-sm text-slate-400">
              Sign in to access your personal MedTrail scholar profile, permanent Championship badges, and privacy controls.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => navigate({ to: "/login" })}
              className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer"
            >
              Sign In
            </button>
            <Link
              to="/championship"
              className="flex-1 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold text-xs text-center"
            >
              View Championship
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const championBadge = badges.find((b) => b.variant === "champion" || b.officialRank === 1);

  return (
    <div className="min-h-screen bg-[#07090F] text-slate-100 py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Top Breadcrumb */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-400 font-mono">
            <Link to="/" className="hover:text-white transition">
              Home
            </Link>
            <span>/</span>
            <Link to="/championship" className="hover:text-amber-300 transition">
              Championship
            </Link>
            <span>/</span>
            <span className="text-amber-300 font-bold">My Profile</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyPublicUrl}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 transition cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-amber-400" />
              Copy Public Link
            </button>
            <Link
              to="/profile/$userId"
              params={{ userId: user.id }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-bold text-amber-300 transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Public View
            </Link>
          </div>
        </div>

        {/* Profile Identity Hero */}
        <section className="rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900/95 via-[#0B0F19] to-slate-950 p-6 sm:p-8 shadow-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="flex items-center gap-5">
              <ProfileAvatar
                name={profile?.fullName || fullName || "MedTrail Scholar"}
                avatarUrl={profile?.avatarUrl || avatarUrl}
                isChampion={Boolean(championBadge)}
                size="xl"
              />
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                    {profile?.fullName || "MedTrail Scholar"}
                  </h1>
                  {championBadge ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[11px] font-mono font-bold">
                      <Crown className="w-3 h-3" />
                      Season 1 Champion
                    </span>
                  ) : profile?.isFinalist ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-600 text-slate-200 text-[11px] font-mono font-bold">
                      <Award className="w-3 h-3 text-amber-400" />
                      Top 10 Finalist
                    </span>
                  ) : null}
                </div>

                <p className="text-xs font-mono text-slate-400">{profile?.email || user.email}</p>

                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-300">
                  {profile?.college && (
                    <span className="inline-flex items-center gap-1.5">
                      <GraduationCap className="w-3.5 h-3.5 text-amber-400" />
                      {profile.college}
                    </span>
                  )}
                  {profile?.batch && (
                    <span className="inline-flex items-center gap-1.5 text-slate-400">
                      <Layers className="w-3.5 h-3.5 text-slate-400" />
                      {profile.batch}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-center">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono font-bold border ${
                  isPublic
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-slate-800 border-slate-700 text-slate-300"
                }`}
              >
                {isPublic ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                {isPublic ? "Public Profile Active" : "Private Profile"}
              </span>
            </div>
          </div>
        </section>

        {/* PERMANENT ACHIEVEMENTS & OFFICIAL DIGITAL BADGES SECTION */}
        <section className="rounded-3xl border border-amber-500/30 bg-gradient-to-b from-[#121014] via-[#0B0E14] to-slate-950 p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-widest text-amber-400">
                <Trophy className="w-4 h-4" />
                Permanent Achievements
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                Official MedTrail Digital Badges
              </h2>
              <p className="text-xs text-slate-400">
                Verified accolades permanently bound to your MedTrail account across all seasons.
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-slate-900 border border-slate-700 text-xs font-mono text-slate-300 self-start sm:self-center">
              {badges.length} Verified {badges.length === 1 ? "Badge" : "Badges"}
            </span>
          </div>

          {badges.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/60 p-8 text-center space-y-3">
              <div className="mx-auto size-12 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-400">
                <Award className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-200">No Official Championship Badges Yet</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Official MedTrail Championship Top 10 Finalist and Champion digital badges are issued exclusively by MedTrailSR upon verified competition completion.
              </p>
              <Link
                to="/championship"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 hover:text-amber-200 underline pt-1"
              >
                Explore Season 1 Championship Archive
              </Link>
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
                    className={`text-left rounded-2xl border p-5 sm:p-6 transition-all duration-300 hover:-translate-y-1 cursor-pointer flex flex-col sm:flex-row items-center gap-5 ${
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
                        {isChamp ? "Season 1 Champion Badge" : "Season 1 Finalist Badge"}
                      </div>
                      <h3 className="text-base font-black text-white leading-tight">
                        {badge.title} — {badge.subtitle}
                      </h3>
                      <div className="text-xs font-mono text-slate-300">
                        Official Rank:{" "}
                        <span className="text-amber-300 font-bold">Rank #{badge.officialRank}</span>
                      </div>
                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1 text-[11px] text-slate-400">
                        <span>Issuer: {badge.issuer}</span>
                        <span>&bull;</span>
                        <span>{formatBadgeAwardDate(badge.awardedAt)}</span>
                      </div>
                      <div className="text-[11px] font-semibold text-amber-300/90 pt-0.5">
                        Click to inspect verified credential &rarr;
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* PROFILE DETAILS & PRIVACY SETTINGS FORM */}
        <section className="rounded-3xl border border-slate-800 bg-slate-950/90 p-6 sm:p-8 shadow-xl space-y-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-widest text-slate-400">
              <User className="w-4 h-4 text-amber-400" />
              Profile &amp; Public Visibility Controls
            </div>
            <h2 className="text-xl font-black text-white">Identity &amp; Privacy Settings</h2>
            <p className="text-xs text-slate-400">
              Control what visitors see on your public MedTrail profile link. Official Championship badges can only be issued by MedTrailSR administration.
            </p>
          </div>

          <form onSubmit={handleSave} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300">Display Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  maxLength={120}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white focus:outline-none focus:border-amber-500/70"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300">
                  Profile Photo URL <span className="text-slate-500">(optional https://)</span>
                </label>
                <input
                  type="url"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white focus:outline-none focus:border-amber-500/70"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Academic Bio</label>
              <textarea
                rows={3}
                maxLength={300}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="MBBS student, clinical interests, achievements..."
                className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white focus:outline-none focus:border-amber-500/70"
              />
            </div>

            {/* Privacy Switches */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <label className="flex items-start gap-3 p-4 rounded-2xl bg-slate-900/70 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="mt-0.5 accent-amber-400"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-white">Public Profile</div>
                  <div className="text-[11px] text-slate-400">
                    Allow visitors to view your profile and verified badges.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-4 rounded-2xl bg-slate-900/70 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCollege}
                  onChange={(e) => setShowCollege(e.target.checked)}
                  className="mt-0.5 accent-amber-400"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-white">Show Medical College</div>
                  <div className="text-[11px] text-slate-400">
                    Display college name on Championship &amp; public profile.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-4 rounded-2xl bg-slate-900/70 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showBatch}
                  onChange={(e) => setShowBatch(e.target.checked)}
                  className="mt-0.5 accent-amber-400"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-white">Show MBBS Batch</div>
                  <div className="text-[11px] text-slate-400">
                    Display cohort batch on Championship &amp; public profile.
                  </div>
                </div>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <span className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Email addresses are always kept private and never shown publicly.
              </span>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider transition cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{saving ? "Saving..." : "Save Profile & Privacy"}</span>
              </button>
            </div>
          </form>
        </section>
      </div>

      <BadgeDetailModal badge={selectedBadge} onClose={() => setSelectedBadge(null)} />
    </div>
  );
}


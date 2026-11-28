import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  combineDateAndTime,
  formatCompetitionDate,
  formatCompetitionTime,
  formatTimeTaken,
  type LiveLeaderboardEntry,
  type PulseStatus,
} from "@/lib/competition-settings-service";
import { toast } from "sonner";
import {
  AlertCircle,
  Archive,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Crown,
  ExternalLink,
  Flame,
  Globe,
  GraduationCap,
  HelpCircle,
  Layers,
  Lock,
  Mail,
  Medal,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Scale,
  Search,
  Share2,
  Shield,
  Sparkles,
  Square,
  Trophy,
  User,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  BATCH_MAP,
  CHAMPIONSHIP_ALBUM_BADGES,
  DAILY_PULSE_TOTAL,
  EVENT_TZ,
  EVENT_TZ_ABBR,
  EVENT_TZ_OFFSET,
  HALL_OF_FAME_RECORDS,
  SEASON_ID,
  formatIST,
  getDailyPulseTimeState,
  getISTDateString,
  registerChampionshipParticipant,
  startPulseSessionAtomic,
  submitPulseAttemptAtomicSecure,
  fetchStudentExistingAttempt,
  checkStudentChampionshipRegistration,
  DEFAULT_PULSE_TIMER_SECONDS,
  type LiveOpsState,
  type PulseSetRecord,
  type PulseAttemptRecord,
  type PassportBadge,
  type PulseQuestion,
  type SeasonStatus,
  type TimeWindowState,
} from "@/lib/championship-service";
import { useAntiCheatTelemetry } from "@/lib/anti-cheat-service";
import { CollegeSelect } from "@/components/ui/college-select";
import { EditRegistrationDialog } from "@/components/championship/edit-registration-dialog";
import {
  fetchLiveOpsState,
} from "@/lib/pulse-admin-service";
import {
  DEFAULT_HALL_OF_FAME,
  type HallOfFameData,
} from "@/lib/super-admin-service";
import { fetchLeaderboardForCurrentPulse, type LeaderboardStudentEntry } from "@/lib/leaderboard-engine";
import { subscribeToPulseLeaderboard } from "@/lib/pulse-service";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/auth-context";
import trophyImg from "@/assets/championship-trophy.jpg";
import hoodieImg from "@/assets/championship-hoodie.jpg";
// Grand Finale Format B — isolated, no shared state with Daily Pulse
import { FinaleRapidFireModal } from "@/components/championship/finale-rapid-fire-modal";
import {
  DEFAULT_FINALE_CODE,
  FINALE_MAX_SCORE,
  getPublicFinaleArchives,
  getPublicFinaleFinalResults,
  getPublicFinaleLeaderboard,
  getPublicFinaleRoster,
  getPublicFinaleStatus,
  getPublicHallOfFame,
  subscribeToFinaleFinalAndHof,
  subscribeToFinalePublicState,
  type FinaleArchiveEntry,
  type FinaleLeaderboardEntry,
  type FinaleRosterEntry,
  type GrandFinaleFinalPublication,
  type HallOfFameRecordDB,
  type PublicFinaleStatus,
} from "@/lib/finale-service";

export const Route = createFileRoute("/championship")({
  component: RouteComponent,
});


const RULES = [
  {
    title: "3-Day Sequential Grand Finale",
    content: "The championship climax unfolds across 3 consecutive competition days. Each day features 10 server-authoritative clinical slots unlocking promptly at 7:00 PM IST.",
  },
  {
    title: "90-Second Speed & Accuracy Cap",
    content: "Each finalist must solve 10 advanced clinical scenarios within a strict 90.000-second session time limit. Submissions are atomic and server-timestamped.",
  },
  {
    title: "Cryptographic Anti-Cheating & Audit Trail",
    content: "Server-side submission verification checks latency, tab telemetry, and client integrity. Dual-approval administrative consensus governs result publication.",
  },
  {
    title: "Official Reward Hierarchy",
    content: "Rank 1 exclusively receives the Physical Obsidian Championship Trophy. Rank 2 exclusively receives the Limited Edition MedTrail Champion Hoodie. Top 10 receive Founder Badges, Elite Profile Frames, and permanent enshrinement in the Hall of Fame.",
  },
];

const TIE_BREAKERS = [
  { rank: "Tier 1", label: "Cumulative 3-Day Score", desc: "Sum of points across all three finale days (max 3,000 pts)." },
  { rank: "Tier 2", label: "Cumulative Elapsed Time", desc: "Lowest total time across all 3 days, measured to millisecond precision." },
  { rank: "Tier 3", label: "Day 3 Score", desc: "Highest individual score on the Day 3 championship decider." },
  { rank: "Tier 4", label: "Day 3 Elapsed Time", desc: "Fastest completion time on Day 3 decider." },
  { rank: "Tier 5", label: "Day 2 Score", desc: "Highest individual score on Day 2 competition." },
  { rank: "Tier 6", label: "Day 2 Elapsed Time", desc: "Fastest completion time on Day 2 competition." },
  { rank: "Tier 7", label: "Day 1 Score", desc: "Highest individual score on Day 1 competition." },
  { rank: "Tier 8", label: "Day 1 Elapsed Time", desc: "Fastest completion time on Day 1 competition." },
  { rank: "Tier 9", label: "Most Correct Answers", desc: "Highest total count of verified correct clinical responses." },
  { rank: "Tier 10", label: "Fewest Skipped Slots", desc: "Highest submission rate with fewest unanswered slots." },
];

function RouteComponent() {
  // Navigation & tabs
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"global" | "college" | "batch" | "weekly">("global");

  // Dynamic Pulse Settings ΓÇö single source of truth strictly from pulse_settings table
  const [pulseSettings, setPulseSettings] = useState<{
    competition_date: string | null;
    competition_end_date?: string | null;
    start_time: string | null;
    end_time: string | null;
    pulse_status: PulseStatus;
    results_published: boolean;
  }>({
    competition_date: null,
    competition_end_date: null,
    start_time: null,
    end_time: null,
    pulse_status: "upcoming",
    results_published: false,
  });

  const adminPulseStatus = pulseSettings.pulse_status;
  const [dynamicPulseStatus, setDynamicPulseStatus] = useState<PulseStatus>("upcoming");
  const effectivePulseStatus: PulseStatus = dynamicPulseStatus;
  const competitionIsLive = effectivePulseStatus === "live";
  const resultsPublished = pulseSettings.results_published;

  const [currentISTTime, setCurrentISTTime] = useState<string>(() => {
    return new Date().toLocaleTimeString("en-IN", {
      timeZone: EVENT_TZ,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }) + " IST";
  });

  const seasonStartUTC = useMemo(
    () => combineDateAndTime(pulseSettings.competition_date, pulseSettings.start_time),
    [pulseSettings.competition_date, pulseSettings.start_time]
  );
  const seasonEndUTC = useMemo(
    () =>
      combineDateAndTime(
        pulseSettings.competition_end_date || pulseSettings.competition_date,
        pulseSettings.end_time
      ),
    [
      pulseSettings.competition_end_date,
      pulseSettings.competition_date,
      pulseSettings.end_time,
    ]
  );
  const seasonStartDisplay = useMemo(
    () => formatCompetitionDate(pulseSettings.competition_date),
    [pulseSettings.competition_date]
  );
  const seasonEndDisplay = useMemo(
    () =>
      formatCompetitionDate(
        pulseSettings.competition_end_date || pulseSettings.competition_date
      ),
    [pulseSettings.competition_end_date, pulseSettings.competition_date]
  );
  const seasonStartTimeDisplay = useMemo(
    () => formatCompetitionTime(pulseSettings.start_time),
    [pulseSettings.start_time]
  );
  const seasonEndTimeDisplay = useMemo(
    () => formatCompetitionTime(pulseSettings.end_time),
    [pulseSettings.end_time]
  );

  // Format B Grand Finale state (isolated from Daily Pulse pulse_settings)
  const [finalePublicState, setFinalePublicState] = useState<PublicFinaleStatus | null>(null);
  const [finaleRoster, setFinaleRoster] = useState<FinaleRosterEntry[]>([]);
  const [finaleLeaderboard, setFinaleLeaderboard] = useState<FinaleLeaderboardEntry[]>([]);
  const [finaleArchives, setFinaleArchives] = useState<FinaleArchiveEntry[]>([]);
  const [finaleFinalResults, setFinaleFinalResults] = useState<GrandFinaleFinalPublication | null>(null);
  const [hallOfFameRecords, setHallOfFameRecords] = useState<HallOfFameRecordDB[]>([]);

  const finalEventTargetUTC = useMemo(() => {
    if (seasonStartUTC && !isNaN(seasonStartUTC.getTime())) {
      return seasonStartUTC;
    }
    return null;
  }, [seasonStartUTC]);

  const finalEventDisplay = useMemo(() => {
    if (!finalEventTargetUTC) return null;
    return finalEventTargetUTC.toLocaleDateString("en-IN", {
      timeZone: EVENT_TZ,
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }, [finalEventTargetUTC]);

  const finalEventTimeDisplay = useMemo(() => {
    if (!finalEventTargetUTC) return null;
    return (
      finalEventTargetUTC.toLocaleTimeString("en-IN", {
        timeZone: EVENT_TZ,
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }) + " IST"
    );
  }, [finalEventTargetUTC]);

  const [searchQuery, setSearchQuery] = useState("");
  const [myPerformance, setMyPerformance] = useState<LeaderboardStudentEntry | null>(null);
  const [liveElapsed, setLiveElapsed] = useState({
    hours: 0,
    minutes: 0,
    seconds: 0,
    formatted: "00:00:00",
  });

  // Modals & Notifications
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [isPassportOpen, setIsPassportOpen] = useState(false);
  const [isQuizOpen, setIsQuizOpen] = useState(false);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [showShareToast, setShowShareToast] = useState(false);
  // Grand Finale Format B modal (isolated from Daily Pulse)
  const [isFinaleModalOpen, setIsFinaleModalOpen] = useState(false);

  // Authentication context
  const { user } = useAuth();

  // Registration state (Requirement 3)
  const [registered, setRegistered] = useState(false);
  const [regName, setRegName] = useState("");
  const [regCollege, setRegCollege] = useState("");
  const [regCollegeId, setRegCollegeId] = useState<string | null>(null);
  const [regBatch, setRegBatch] = useState<string>("2026 Batch ΓåÆ Freshers");
  const [regPassportId, setRegPassportId] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [isSubmittingReg, setIsSubmittingReg] = useState(false);
  const [regSuccessMsg, setRegSuccessMsg] = useState("");
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);

  // Auto-open Edit Registration Dialog if ?editRegistration=true query param is present or custom event fired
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

  // Pre-fill user profile if authenticated
  useEffect(() => {
    if (user?.email && !regEmail) {
      setRegEmail(user.email);
    }
    if (user?.user_metadata?.full_name && !regName) {
      setRegName(user.user_metadata.full_name);
    }
  }, [user]);

  // Check if current user is already registered in Supabase championship_registrations on load
  useEffect(() => {
    let emailToCheck = user?.email || regEmail;
    if (!emailToCheck) {
      try {
        const saved = localStorage.getItem("medtrail_my_championship_reg");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed.email) emailToCheck = parsed.email;
        }
      } catch {}
    }
    if (!emailToCheck && !user?.id) return;

    async function checkServerRegistration() {
      try {
        const check = await checkStudentChampionshipRegistration(emailToCheck);
        if (check.isRegistered && check.registration) {
          const r = check.registration;
          setRegName(r.full_name);
          setRegCollege(r.medical_college);
          setRegCollegeId(r.medical_college_id || null);
          setRegBatch(r.batch || "2026 Batch ΓåÆ Freshers");
          setRegPassportId(r.passport_id || "");
          setRegEmail(r.email);
          setRegistered(true);
          setRegSuccessMsg("Registration Confirmed. You're officially participating in MedTrail Championship Season 1.");
        } else {
          // Feature B Requirement: A profile or login alone DOES NOT count as championship registration
          setRegistered(false);
        }
      } catch {
        // Fallback to direct query
        try {
          const { data, error } = await supabase
            .from("championship_registrations")
            .select("*")
            .ilike("email", emailToCheck)
            .maybeSingle();

          if (data && !error && (data as any).approval_status !== "removed") {
            setRegName(data.full_name);
            setRegCollege(data.medical_college);
            setRegCollegeId(data.medical_college_id || null);
            setRegBatch(data.batch || "2026 Batch ΓåÆ Freshers");
            setRegPassportId(data.passport_id || "");
            setRegEmail(data.email);
            setRegistered(true);
            setRegSuccessMsg("Registration Confirmed. You're officially participating in MedTrail Championship Season 1.");
          } else {
            setRegistered(false);
          }
        } catch {}
      }
    }
    checkServerRegistration();
  }, [user?.email, user?.id, regEmail]);

  // Live Leaderboard Data strictly from championship_pulse_attempts
  const [leaderboard, setLeaderboard] = useState<LiveLeaderboardEntry[]>([]);
  const [collegeRankings, setCollegeRankings] = useState<any[]>([]);
  const [batchRankings, setBatchRankings] = useState<any[]>([]);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(false);

  // Admin-managed Daily Pulse State
  const [liveOps, setLiveOps] = useState<LiveOpsState | null>(null);

  useEffect(() => {
    async function syncLiveOps() {
      try {
        const ops = await fetchLiveOpsState();
        setLiveOps(ops);
      } catch {}
    }
    syncLiveOps();

    const channel = supabase
      .channel("live_ops_student_channel")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "championship_live_ops" },
        (payload: any) => {
          if (payload?.new) {
            setLiveOps(payload.new as LiveOpsState);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);
  const [publishedPulseSet, setPublishedPulseSet] = useState<PulseSetRecord | null>(null);
  const [isLoadingPulse] = useState(false);
  const [hasAttemptedToday, setHasAttemptedToday] = useState(false);
  const [todayAttempt, setTodayAttempt] = useState<PulseAttemptRecord | null>(null);
  const [todayQuestions, setTodayQuestions] = useState<PulseQuestion[]>([]);
  const [timeWindowState, setTimeWindowState] = useState<TimeWindowState>({
    status: "before_7pm",
    countdownSeconds: 0,
    label: "Synchronizing Schedule...",
    opensAtIST: "Synchronizing...",
  });

  // Authoritative Hall of Fame fallback only while initial DB fetch settles
  const [hallOfFame] = useState<HallOfFameData>(() => DEFAULT_HALL_OF_FAME);

  // Unique identifier for the student (Auth user ID > Email > Guest Persistent Token)
  const getEffectiveStudentId = useCallback(() => {
    if (user?.id) return user.id;
    if (user?.email) return `email:${user.email.toLowerCase()}`;
    if (regEmail.trim()) return `email:${regEmail.trim().toLowerCase()}`;
    if (typeof window === "undefined") return "guest_server";
    let guestId = localStorage.getItem("medtrail_pulse_guest_id");
    if (!guestId) {
      guestId = "guest_" + Math.random().toString(36).substring(2, 11);
      localStorage.setItem("medtrail_pulse_guest_id", guestId);
    }
    return guestId;
  }, [user, regEmail]);

  // Quiz execution state
  const [currentQIndex, setCurrentQIndex] = useState(0);
  const [userAnswers, setUserAnswers] = useState<number[]>([]);
  const [quizFinished, setQuizFinished] = useState(false);
  const [quizStartTime, setQuizStartTime] = useState<number>(0);
  const [quizResult, setQuizResult] = useState<{ score: number; accuracy: number; xp: number } | null>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [hasSubmittedAnswer, setHasSubmittedAnswer] = useState(false);

  // Authoritative Anti-Cheat Session State
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isStartingSession, setIsStartingSession] = useState<boolean>(false);
  const [reviewExplanations, setReviewExplanations] = useState<
    Record<number, { correctIndex: number; correctAnswer: string; explanation: string }>
  >({});

  // Mount Passive Telemetry Hook (Active ONLY during exam session)
  useAntiCheatTelemetry({
    sessionId: activeSessionId,
    active: isQuizOpen && !quizFinished,
    onWarning: (msg) => toast.warning(msg, { duration: 3000 }),
  });

  // Pulse Countdown Timer (Configurable 60s per pulse) - Declared after quiz state to prevent TDZ ReferenceErrors
  const [timerSecondsLeft, setTimerSecondsLeft] = useState<number>(DEFAULT_PULSE_TIMER_SECONDS);
  const selectedOptionRef = useRef<number | null>(null);
  const currentQIndexRef = useRef<number>(0);
  const hasSubmittedAnswerRef = useRef<boolean>(false);
  const isQuizOpenRef = useRef<boolean>(false);
  const handleSubmitQuestionRef = useRef<(autoOption?: number | null) => Promise<void>>(() => Promise.resolve());

  useEffect(() => {
    selectedOptionRef.current = selectedOption;
  }, [selectedOption]);

  useEffect(() => {
    currentQIndexRef.current = currentQIndex;
  }, [currentQIndex]);

  useEffect(() => {
    hasSubmittedAnswerRef.current = hasSubmittedAnswer;
  }, [hasSubmittedAnswer]);

  useEffect(() => {
    isQuizOpenRef.current = isQuizOpen;
  }, [isQuizOpen]);

  // Overall Season countdown & launch state (Requirement 4 & 5)
  const [seasonRemaining, setSeasonRemaining] = useState({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    status: "pre" as SeasonStatus,
    isLive: false,
    label: "LIVE PULSE BEGINS",
  });

  // Load existing registration from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem("medtrail_my_championship_reg");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.fullName) {
          setRegName(parsed.fullName);
          setRegCollege(parsed.medicalCollege || "");
          setRegCollegeId(parsed.medicalCollegeId || null);
          setRegBatch(parsed.batch || "2026 Batch ΓåÆ Freshers");
          setRegPassportId(parsed.passportId || "");
          setRegEmail(parsed.email || "");
          setRegistered(true);
          setRegSuccessMsg("Registration Confirmed. You're officially participating in MedTrail Championship Season 1.");
        }
      }
    } catch {
      // Ignore
    }
  }, []);

  // Pulse slots preview structure for pre-start display (no questions, answers, or keys leaked)
  const PULSE_SLOT_PREVIEWS = useMemo(() => [
    { slot: 1, subject: "Anatomy", category: "1st MBBS", xp: 50, points: 50 },
    { slot: 2, subject: "Physiology", category: "1st MBBS", xp: 50, points: 50 },
    { slot: 3, subject: "Biochemistry", category: "1st MBBS", xp: 50, points: 50 },
    { slot: 4, subject: "Pathology", category: "2nd MBBS", xp: 50, points: 50 },
    { slot: 5, subject: "General Pulse", category: "Clinical Vignette", xp: 50, points: 50 },
  ], []);

  // Check student's attempt status safely without exposing questions or answer keys before exam start
  const loadTodayPulse = useCallback(async () => {
    try {
      const todayIST = getISTDateString();

      // Always reset attempt state first when loading to avoid stale state carrying over
      setHasAttemptedToday(false);
      setTodayAttempt(null);

      // Restore any post-submission explanations or questions cached for today
      try {
        const savedExpl = sessionStorage.getItem(`medtrail_pulse_expl_${todayIST}`);
        if (savedExpl) {
          setReviewExplanations(JSON.parse(savedExpl));
        }
        const savedQ = sessionStorage.getItem(`medtrail_pulse_questions_${todayIST}`);
        if (savedQ) {
          setTodayQuestions(JSON.parse(savedQ));
        }
      } catch {
        // Ignore storage read errors
      }

      const dbUserId = user?.id || null;
      const dbUserEmail = user?.email || regEmail || null;

      if (dbUserId || dbUserEmail) {
        try {
          const remoteCheck = await fetchStudentExistingAttempt({
            userId: dbUserId,
            userEmail: dbUserEmail,
            pulseDate: todayIST,
          });

          if (remoteCheck.hasSubmitted && remoteCheck.attempt) {
            const attempt = remoteCheck.attempt;
            setHasAttemptedToday(true);
            setTodayAttempt(attempt);
            if (attempt.answers && Array.isArray(attempt.answers)) {
              setUserAnswers(attempt.answers);
            }
            setQuizResult({
              score: Number(attempt.score ?? 0),
              accuracy: Number(attempt.accuracy ?? 0),
              xp: Number(attempt.xp ?? attempt.xp_earned ?? 0),
            });
          } else {
            // Local fallback check strictly scoped to today
            const studentId = getEffectiveStudentId();
            const rawAttempts = localStorage.getItem("medtrail_pulse_attempts_v2");
            if (rawAttempts) {
              const attempts = JSON.parse(rawAttempts);
              const attempt =
                attempts[`${todayIST}_${dbUserId || dbUserEmail}`] ||
                attempts[`${todayIST}_${studentId}`];
              if (attempt) {
                setHasAttemptedToday(true);
                setTodayAttempt(attempt);
                if (attempt.answers && Array.isArray(attempt.answers)) {
                  setUserAnswers(attempt.answers);
                }
                setQuizResult({
                  score: Number(attempt.score ?? 0),
                  accuracy: Number(attempt.accuracy ?? 0),
                  xp: Number(attempt.xp ?? attempt.xp_earned ?? 0),
                });
              }
            }
          }
        } catch (checkErr) {
          console.warn("[Student Pulse] Check attempt error:", checkErr);
        }
      }
    } catch (err) {
      console.warn("[Student Pulse] loadTodayPulse warning:", err);
    }
  }, [getEffectiveStudentId, user?.id, user?.email, regEmail]);

  // Load pulse questions on mount
  useEffect(() => {
    loadTodayPulse();
  }, [loadTodayPulse]);

  // 1 & 2. Supabase Realtime Subscription on pulse_settings table (Single Source of Truth)
  useEffect(() => {
    let isMounted = true;

    // Initial fetch from pulse_settings
    async function initPulseSettings() {
      try {
        const { data, error } = await supabase
          .from("pulse_settings")
          .select("competition_date, competition_end_date, start_time, end_time, pulse_status, results_published")
          .limit(1)
          .maybeSingle();

        if (isMounted && !error && data) {
          setPulseSettings({
            competition_date: data.competition_date ?? null,
            competition_end_date: (data as any).competition_end_date ?? null,
            start_time: data.start_time ?? null,
            end_time: data.end_time ?? null,
            pulse_status: (data.pulse_status as PulseStatus) || "upcoming",
            results_published: Boolean(data.results_published),
          });
        }
      } catch (err) {
        console.warn("[Student Pulse] Initial fetch warning:", err);
      }
    }

    initPulseSettings();

    // Fetch Format B Grand Finale sanitized state, roster, leaderboard, session archives, final Top 5 & persistent Hall of Fame
    async function loadFinaleMetadata() {
      try {
        const [statusRes, rosterRes, lbRes, archiveRes, finalPubRes, hofRes] = await Promise.all([
          getPublicFinaleStatus(DEFAULT_FINALE_CODE),
          getPublicFinaleRoster(),
          getPublicFinaleLeaderboard(DEFAULT_FINALE_CODE),
          getPublicFinaleArchives(),
          getPublicFinaleFinalResults("SEASON_1"),
          getPublicHallOfFame(),
        ]);
        if (isMounted) {
          setFinalePublicState(statusRes);
          setFinaleRoster(rosterRes);
          setFinaleLeaderboard(lbRes);
          setFinaleArchives(archiveRes);
          setFinaleFinalResults(finalPubRes);
          setHallOfFameRecords(hofRes);
        }
      } catch (e) {
        console.warn("[Pulse Final] Format B fetch note:", e);
      }
    }

    loadFinaleMetadata();
    const unsubFinale = subscribeToFinalePublicState(DEFAULT_FINALE_CODE, () => {
      loadFinaleMetadata();
    });
    const unsubFinalResults = subscribeToFinaleFinalAndHof(() => {
      loadFinaleMetadata();
    });

    // 2. Subscribe to "pulse_settings" using Supabase Realtime ("postgres_changes" on UPDATE)
    const channel = supabase
      .channel("student_pulse_realtime_sync")
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "pulse_settings",
        },
        (payload: any) => {
          // 3. On receiving an UPDATE, immediately refresh the local pulse state
          if (payload?.new && isMounted) {
            const row = payload.new;
            setPulseSettings({
              competition_date: row.competition_date ?? null,
              competition_end_date: row.competition_end_date ?? null,
              start_time: row.start_time ?? null,
              end_time: row.end_time ?? null,
              pulse_status: (row.pulse_status as PulseStatus) || "upcoming",
              results_published: Boolean(row.results_published),
            });
          }
        }
      )
      .subscribe((status, err) => {
        if (err) {
          console.warn("[Student Pulse] Realtime subscription status:", status, err);
        }
      });

    return () => {
      isMounted = false;
      unsubFinale();
      unsubFinalResults();
      supabase.removeChannel(channel);
    };
  }, [user?.id]);

  // Synchronized dynamic leaderboard loaded strictly from championship_pulse_attempts
  const loadLeaderboard = useCallback(async () => {
    setLoadingLeaderboard(true);
    try {
      const studentId = getEffectiveStudentId();
      const res = await fetchLeaderboardForCurrentPulse({
        pulseSetId: publishedPulseSet?.id,
        pulseDate: publishedPulseSet?.pulse_date || getISTDateString(),
        currentUserEmail: user?.email || regEmail,
        currentUserId: user?.id || studentId,
        participantId: studentId,
        isAdmin: false, // Student Public view strictly receives Top 5
      });

      // Requirement 1 & 5: Public leaderboard contains only Top 5
      setLeaderboard(res.entries.slice(0, 5));
      // Requirement 2: Private personal rank card data for the logged-in student
      setMyPerformance(res.currentUserEntry || null);
      setCollegeRankings(res.collegeRankings);
      setBatchRankings(res.batchRankings);
    } catch (err) {
      console.warn("[Student Leaderboard] load warning:", err);
    } finally {
      setLoadingLeaderboard(false);
    }
  }, [publishedPulseSet?.id, publishedPulseSet?.pulse_date, user?.email, user?.id, regEmail, getEffectiveStudentId]);

  useEffect(() => {
    loadLeaderboard();

    // Real-time subscription to championship_pulse_attempts updates
    const unsubscribe = subscribeToPulseLeaderboard(() => {
      loadLeaderboard();
    });

    return () => {
      unsubscribe();
    };
  }, [loadLeaderboard]);

  // Watch dynamic synchronized countdown and current IST clock every second
  useEffect(() => {
    const updateTimeState = () => {
      const now = new Date();
      const start = seasonStartUTC;
      const end = seasonEndUTC;

      // Dynamic Live IST Clock updating every second
      const formattedIST =
        now.toLocaleTimeString("en-IN", {
          timeZone: EVENT_TZ,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: true,
        }) + " IST";
      setCurrentISTTime(formattedIST);

      // Dynamic automatic status transition without refresh: Upcoming ΓåÆ LIVE ΓåÆ ENDED
      let currentStatus: PulseStatus = "upcoming";
      if (adminPulseStatus === "paused") {
        currentStatus = "paused";
      } else if (adminPulseStatus === "ended") {
        currentStatus = "ended";
      } else if (end && now.getTime() >= end.getTime()) {
        currentStatus = "ended";
      } else if (adminPulseStatus === "live" || (start && now.getTime() >= start.getTime())) {
        currentStatus = "live";
      } else {
        currentStatus = "upcoming";
      }

      setDynamicPulseStatus(currentStatus);

      if (currentStatus === "live") {
        // 1. Elapsed time during LIVE (counting up since start)
        const elapsedMs = start ? Math.max(0, now.getTime() - start.getTime()) : 0;
        const elHours = Math.floor(elapsedMs / (1000 * 60 * 60));
        const elMinutes = Math.floor((elapsedMs / (1000 * 60)) % 60);
        const elSeconds = Math.floor((elapsedMs / 1000) % 60);
        setLiveElapsed({
          hours: elHours,
          minutes: elMinutes,
          seconds: elSeconds,
          formatted: `${String(elHours).padStart(2, "0")}:${String(elMinutes).padStart(2, "0")}:${String(elSeconds).padStart(2, "0")}`,
        });

        // 2. Concludes in (counting down until end)
        const diff = end ? Math.max(0, end.getTime() - now.getTime()) : 0;
        const days = Math.floor(diff / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const minutes = Math.floor((diff / (1000 * 60)) % 60);
        const seconds = Math.floor((diff / 1000) % 60);

        setTimeWindowState({
          status: "active_pulse",
          countdownSeconds: Math.floor(diff / 1000),
          label: "Pulse Active & Live Now",
          opensAtIST: "LIVE NOW",
        });

        setSeasonRemaining({
          days,
          hours,
          minutes,
          seconds,
          status: "live",
          isLive: true,
          label: "Pulse Concludes In",
        });
        return;
      }

      if (currentStatus === "paused") {
        setTimeWindowState({
          status: "before_7pm",
          countdownSeconds: 0,
          label: "Pulse Paused by Admin",
          opensAtIST: "PAUSED",
        });
        setSeasonRemaining({
          days: 0,
          hours: 0,
          minutes: 0,
          seconds: 0,
          status: "pre",
          isLive: false,
          label: "PULSE PAUSED",
        });
        return;
      }

      if (currentStatus === "ended") {
        setTimeWindowState({
          status: "day_ended",
          countdownSeconds: 0,
          label: "Today's Pulse Ended",
          opensAtIST: "ENDED",
        });
        setSeasonRemaining({
          days: 0,
          hours: 0,
          minutes: 0,
          seconds: 0,
          status: "ended",
          isLive: false,
          label: "Pulse Ended",
        });
        return;
      }

      // Default: "upcoming"
      if (start) {
        const diff = Math.max(0, start.getTime() - now.getTime());
        const days = Math.floor(diff / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const minutes = Math.floor((diff / (1000 * 60)) % 60);
        const seconds = Math.floor((diff / 1000) % 60);

        setTimeWindowState({
          status: "before_7pm",
          countdownSeconds: Math.floor(diff / 1000),
          label: "Live Pulse Begins In",
          opensAtIST: seasonStartTimeDisplay || "Scheduled Window",
        });
        setSeasonRemaining({
          days,
          hours,
          minutes,
          seconds,
          status: "pre",
          isLive: false,
          label: "LIVE PULSE BEGINS",
        });
      } else {
        setTimeWindowState({
          status: "before_7pm",
          countdownSeconds: 0,
          label: "Live Pulse Schedule TBA",
          opensAtIST: "TBA",
        });
        setSeasonRemaining({
          days: 0,
          hours: 0,
          minutes: 0,
          seconds: 0,
          status: "pre",
          isLive: false,
          label: "LIVE PULSE BEGINS",
        });
      }
    };

    updateTimeState();
    const interval = setInterval(updateTimeState, 1000);
    return () => clearInterval(interval);
  }, [adminPulseStatus, seasonStartUTC, seasonEndUTC, seasonStartTimeDisplay]);

  // Filter public leaderboard (strictly limited to Top 5)
  const filteredLeaderboard = useMemo(() => {
    const top5 = leaderboard.slice(0, 5);
    if (!searchQuery.trim()) return top5;
    const q = searchQuery.toLowerCase();
    return top5.filter(
      (p) =>
        (p.display_name && p.display_name.toLowerCase().includes(q)) ||
        (p.institution && p.institution.toLowerCase().includes(q))
    );
  }, [leaderboard, searchQuery]);

  // Handle registration submission (Connect to public.championship_registrations)
  const handleRegisterSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    // Requirement 1: Registration Lock check
    if (liveOps && liveOps.registration_open === false) {
      toast.error("Registration is currently closed by Administration. No new registrations are being accepted.");
      return;
    }

    const effectiveEmail = (user?.email && user.email.trim()) ? user.email.trim() : regEmail.trim();
    if (!regName.trim() || !regCollege.trim() || !effectiveEmail) {
      toast.error("Please fill in all required fields: Full Name, Medical College, and Email.");
      return;
    }

    setIsSubmittingReg(true);
    console.log("[LIVE OPS REGISTER START]", {
      userId: user?.id || null,
      pulseId: publishedPulseSet?.id || `pulse_${getISTDateString()}`,
      pulseDate: getISTDateString(),
    });
    try {
      const result = await registerChampionshipParticipant({
        fullName: regName.trim(),
        medicalCollege: regCollege.trim(),
        medicalCollegeId: regCollegeId || undefined,
        batch: regBatch,
        passportId: regPassportId.trim() || undefined,
        email: effectiveEmail,
      });

      console.log("[LIVE OPS REGISTER RESULT]", {
        success: result.success,
        errorCode: result.error ? "REG_FAIL" : null,
        errorMessage: result.message || null,
      });

      // Prevent duplicate registration using the same email
      if (result.alreadyRegistered) {
        toast.error("This email is already registered for Season 1.");
        if (result.passportId || result.data?.passport_id) {
          setRegPassportId(result.passportId || result.data.passport_id);
        }
        setRegistered(true);
        setRegSuccessMsg("Registration Confirmed. You're officially participating in MedTrail Championship Season 1.");
        setIsRegisterOpen(false);
        navigate({ to: "/championship" });
        setTimeout(() => {
          const el = document.getElementById("registration");
          if (el) el.scrollIntoView({ behavior: "smooth" });
        }, 150);
        return;
      }

      if (!result.success) {
        if (result.requiresAuth) {
          toast.error(result.message);
          navigate({ to: "/login" });
          return;
        }
        toast.error(result.message || "Registration failed. Please try again.");
        return;
      }

      // After successful insert:
      const confirmedPassportId = result.passportId || result.data?.passport_id || regPassportId;
      setRegPassportId(confirmedPassportId);
      setRegistered(true);
      setRegSuccessMsg("Registration Confirmed. You're officially participating in MedTrail Championship Season 1.");
      setIsRegisterOpen(false);
      toast.success("Registration Confirmed! You're officially participating in MedTrail Championship Season 1.");

      navigate({ to: "/championship" });
      setTimeout(() => {
        const el = document.getElementById("registration");
        if (el) {
          el.scrollIntoView({ behavior: "smooth" });
        }
      }, 150);
    } catch (err: any) {
      console.error("Registration submission error:", err);
      toast.error(err?.message || "Registration failed. Please check your network and try again.");
    } finally {
      setIsSubmittingReg(false);
    }
  };

  // Start Pulse Quiz (Strict Authoritative Anti-Cheat Session Handshake)
  const startPulseQuiz = async () => {
    // FEATURE B Requirement: Only registered students can attempt Pulse
    if (!registered) {
      toast.error("You must register for the MedTrailSR Championship before attempting Pulse.");
      setIsRegisterOpen(true);
      setTimeout(() => {
        const el = document.getElementById("registration");
        if (el) el.scrollIntoView({ behavior: "smooth" });
      }, 100);
      return;
    }

    if (!user?.id) {
      toast.error("Please sign in to take the official championship Pulse.");
      return;
    }

    // Requirement 9: pulse_status alone controls whether submissions are open or closed
    // Requirement 8: results_published controls visibility only
    if (adminPulseStatus === "paused") {
      toast.warning("Pulse is currently paused by Administration. Submissions on hold.");
      return;
    }
    if (adminPulseStatus === "ended") {
      toast.info("Today's Pulse session has concluded.");
      return;
    }
    if (adminPulseStatus !== "live") {
      toast.info(
        `Today's Pulse opens at ${seasonStartTimeDisplay || "scheduled start time"}. Countdown is in progress.`
      );
      return;
    }

    // 2. Students can only attempt once per day
    if (hasAttemptedToday) {
      toast.info("You have already completed today's official Pulse attempt! Loading faculty explanations...");
      setIsReviewModalOpen(true);
      return;
    }

    if (isStartingSession) return;
    setIsStartingSession(true);

    try {
      const todayStr = getISTDateString();
      // Server-authoritative session handshake
      const sessionRes = await startPulseSessionAtomic(todayStr);

      if (!sessionRes.success) {
        if (sessionRes.notRegistered) {
          setRegistered(false);
          setIsRegisterOpen(true);
          toast.error(sessionRes.message || "Registration required before attempting Pulse.");
          return;
        }
        if (sessionRes.alreadySubmitted) {
          setHasAttemptedToday(true);
          toast.error("You have already completed this Pulse. 1 attempt permitted.");
          setIsReviewModalOpen(true);
          return;
        }
        toast.error(sessionRes.message || "Could not initialize secure exam session. Please try again.");
        return;
      }

      if (!sessionRes.sessionId || !sessionRes.questions || sessionRes.questions.length !== 5) {
        toast.error("Invalid session initialized by server. Expected exactly 5 questions.");
        return;
      }

      setActiveSessionId(sessionRes.sessionId);
      setTodayQuestions(sessionRes.questions as PulseQuestion[]);

      const initialLimit = sessionRes.questions[0]?.time_limit_seconds || DEFAULT_PULSE_TIMER_SECONDS;
      setTimerSecondsLeft(initialLimit);
      setCurrentQIndex(0);
      setUserAnswers([]);
      setQuizFinished(false);
      setQuizResult(null);
      setSelectedOption(null);
      setHasSubmittedAnswer(false);
      hasSubmittedAnswerRef.current = false;
      setQuizStartTime(Date.now());
      setIsQuizOpen(true);
    } catch (err: any) {
      toast.error("Failed to start session: " + (err.message || "Network error"));
    } finally {
      setIsStartingSession(false);
    }
  };

  const handleSelectOption = (idx: number) => {
    if (hasSubmittedAnswerRef.current || hasAttemptedToday) return;
    setSelectedOption(idx);
  };

  const handleSubmitQuestion = async (autoOption?: number | null) => {
    if (hasAttemptedToday) {
      toast.error("You have already submitted this Pulse. Only 1 attempt is permitted.");
      return;
    }
    if (adminPulseStatus === "paused") {
      toast.warning("Pulse is currently paused by Administration. Submissions on hold.");
      return;
    }
    if (adminPulseStatus === "ended") {
      toast.info("Today's Pulse session has concluded.");
      return;
    }
    if (adminPulseStatus !== "live") {
      toast.info("Today's Pulse session is not live. Submissions are closed.");
      return;
    }

    if (hasSubmittedAnswerRef.current) return;

    // Defensively accept ONLY number, null, or undefined (ignore any React/DOM events)
    const cleanAutoOption =
      typeof autoOption === "number" && !Number.isNaN(autoOption)
        ? autoOption
        : autoOption === null
        ? null
        : undefined;

    // Determine final choice (autoOption on timeout or manual selectedOption)
    const finalChoice = cleanAutoOption !== undefined ? cleanAutoOption : selectedOption;
    if (finalChoice === null || finalChoice === undefined) return;

    // -1 denotes timed out / unanswered question; otherwise guarantee integer
    const answerToRecord =
      typeof finalChoice === "number" && !Number.isNaN(finalChoice)
        ? Math.floor(finalChoice)
        : -1;
    hasSubmittedAnswerRef.current = true;
    setHasSubmittedAnswer(true);

    if (answerToRecord === -1) {
      toast.warning(`Time expired on Pulse Slot ${currentQIndex + 1}! Advancing...`, { duration: 2500 });
    }

    const newAnswers = [...userAnswers, answerToRecord];
    setUserAnswers(newAnswers);

    const isLast = currentQIndex === todayQuestions.length - 1;

    setTimeout(async () => {
      if (isLast) {
        // Guard: require authenticated user to persist to DB
        // Non-authenticated users cannot have their attempt stored with a valid UUID
        if (!user?.id) {
          toast.error("Please log in to submit your Pulse attempt and appear on the leaderboard.");
          hasSubmittedAnswerRef.current = false;
          setHasSubmittedAnswer(false);
          return;
        }

        // FEATURE B Requirement: Only registered students can submit Pulse attempts
        if (!registered) {
          toast.error("You must register for the MedTrailSR Championship before attempting Pulse.");
          hasSubmittedAnswerRef.current = false;
          setHasSubmittedAnswer(false);
          setIsQuizOpen(false);
          setIsRegisterOpen(true);
          return;
        }

        const cleanNumericAnswers = newAnswers.map((a) =>
          typeof a === "number" && !Number.isNaN(a) ? Math.floor(a) : -1
        );

        if (!activeSessionId) {
          toast.error("Active exam session ID missing. Please refresh and try again.");
          hasSubmittedAnswerRef.current = false;
          setHasSubmittedAnswer(false);
          return;
        }

        const todayStr = getISTDateString();
        const dbUserId = user.id;
        const studentEmail = user.email || regEmail || null;

        console.log("[PULSE SECURE SUBMIT START]", {
          sessionId: activeSessionId,
          userId: dbUserId,
          answersCount: cleanNumericAnswers.length,
        });

        // Authoritative submission to Supabase: server evaluates score, XP, accuracy & standings
        const submitRes = await submitPulseAttemptAtomicSecure({
          sessionId: activeSessionId,
          answers: cleanNumericAnswers,
        });

        console.log("[PULSE SECURE RESULT]", {
          success: submitRes?.success,
          alreadySubmitted: submitRes?.alreadySubmitted,
          attemptId: submitRes?.attemptId,
          score: submitRes?.score,
        });

        // 1. If already submitted, lock the UI and block further attempts
        if (submitRes.alreadySubmitted) {
          setHasAttemptedToday(true);
          setQuizFinished(true);
          toast.error("You have already submitted this Pulse. Only 1 attempt is permitted.");
          return;
        }

        // 2. If submission failed, DO NOT mark completed. Reset state so student can retry.
        if (!submitRes.success) {
          hasSubmittedAnswerRef.current = false;
          setHasSubmittedAnswer(false);
          toast.error(submitRes.message || "Failed to submit Pulse. Please try again.");
          return;
        }

        // 3. ONLY when success === true:
        setHasAttemptedToday(true);
        setQuizFinished(true);

        const finalScore = submitRes.score ?? 0;
        const finalAccuracy = submitRes.accuracy ?? 0;
        const finalXP = submitRes.xp ?? 0;

        setQuizResult({
          score: finalScore,
          accuracy: finalAccuracy,
          xp: finalXP,
        });

        // Store authoritative explanations returned by the server post-submission
        if (submitRes.explanations && Array.isArray(submitRes.explanations)) {
          const explMap: Record<number, { correctIndex: number; correctAnswer: string; explanation: string }> = {};
          const letterMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
          submitRes.explanations.forEach((item, arrIdx) => {
            const rawSlot = typeof item.slot === "number" ? item.slot : arrIdx;
            const cIndex = typeof item.correct_answer === "string" ? (letterMap[item.correct_answer.trim().toUpperCase()] ?? -1) : -1;
            const entry = {
              correctIndex: cIndex,
              correctAnswer: item.correct_answer,
              explanation: item.explanation || "",
            };
            explMap[rawSlot] = entry;
            explMap[arrIdx] = entry;
            if (rawSlot >= 1) {
              explMap[rawSlot - 1] = entry;
            }
          });
          setReviewExplanations(explMap);
          try {
            sessionStorage.setItem(`medtrail_pulse_expl_${todayStr}`, JSON.stringify(explMap));
            sessionStorage.setItem(`medtrail_pulse_questions_${todayStr}`, JSON.stringify(todayQuestions));
          } catch {
            // Ignore storage write issues
          }
        }

        toast.success("Pulse submitted successfully! Leaderboard & standings updated.");

        // Cache attempt record locally for instant UI restoration across reloads
        try {
          const attemptRecord: PulseAttemptRecord = {
            id: submitRes.attemptId || `att-${todayStr}-${dbUserId}`,
            pulse_date: todayStr,
            user_id: dbUserId,
            score: finalScore,
            accuracy: finalAccuracy,
            xp_earned: finalXP,
            answers: cleanNumericAnswers,
            completed_at: submitRes.submittedAt || new Date().toISOString(),
          };
          const rawAttempts = localStorage.getItem("medtrail_pulse_attempts_v2");
          const localAttempts = JSON.parse(rawAttempts || "{}");
          localAttempts[`${todayStr}_${dbUserId}`] = attemptRecord;
          if (studentEmail) {
            localAttempts[`${todayStr}_${studentEmail}`] = attemptRecord;
          }
          localStorage.setItem("medtrail_pulse_attempts_v2", JSON.stringify(localAttempts));
          setTodayAttempt(attemptRecord);
        } catch (e) {
          console.error("Failed to record student pulse attempt locally:", e);
        }

        // Immediately refetch leaderboard & standings
        await loadLeaderboard();
      } else {
        const nextIdx = currentQIndex + 1;
        const nextLimit = todayQuestions[nextIdx]?.time_limit_seconds || DEFAULT_PULSE_TIMER_SECONDS;
        setTimerSecondsLeft(nextLimit);
        setCurrentQIndex(nextIdx);
        setSelectedOption(null);
        setHasSubmittedAnswer(false);
        hasSubmittedAnswerRef.current = false;
      }
    }, 1100);
  };

  useEffect(() => {
    handleSubmitQuestionRef.current = handleSubmitQuestion;
  });

  // Reset timer on question switch or when quiz opens
  useEffect(() => {
    if (!isQuizOpen || quizFinished) return;
    const limit = todayQuestions[currentQIndex]?.time_limit_seconds || DEFAULT_PULSE_TIMER_SECONDS;
    setTimerSecondsLeft(limit);
  }, [currentQIndex, isQuizOpen, quizFinished, todayQuestions]);

  // Pulse Countdown Timer interval (Counts down 1 second at a time; auto-submits on 0)
  useEffect(() => {
    if (!isQuizOpen || quizFinished || hasSubmittedAnswer) return;
    if (adminPulseStatus === "paused") return;

    const interval = setInterval(() => {
      setTimerSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          handleSubmitQuestionRef.current(selectedOptionRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isQuizOpen, quizFinished, hasSubmittedAnswer, adminPulseStatus, currentQIndex]);

  const handleShare = () => {
    if (navigator.share) {
      navigator
        .share({
          title: "PULSE FINAL — MedTrail Championship Season 1",
          text: "Join me in the MedTrail Season 1 Championship! Rise Through Every Pulse.",
          url: window.location.href,
        })
        .catch(() => {});
    } else {
      navigator.clipboard.writeText(window.location.href);
      setShowShareToast(true);
      setTimeout(() => setShowShareToast(false), 3000);
    }
  };

  const formatCountdown = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 relative overflow-x-hidden selection:bg-blue-600 selection:text-white">
      {/* Dynamic Background Mesh & Glowing Ambient Effects */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute -top-40 -left-40 w-96 h-96 bg-blue-600/15 rounded-full blur-[140px] animate-pulse" />
        <div className="absolute top-1/4 -right-40 w-[30rem] h-[30rem] bg-indigo-600/15 rounded-full blur-[160px]" />
        <div className="absolute top-2/3 left-1/3 w-80 h-80 bg-amber-500/10 rounded-full blur-[130px]" />
        <div className="absolute inset-0 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:28px_28px] opacity-25" />
      </div>

      {/* Share Toast */}
      {showShareToast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-5 py-3 rounded-2xl bg-slate-900/95 border border-blue-500/40 text-blue-200 text-sm shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-4">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>Championship invite URL copied to clipboard!</span>
        </div>
      )}

      {/* Sticky Quick Nav Bar */}
      <nav className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-xl px-4 sm:px-8 py-3.5 flex items-center justify-between shadow-lg">
        <div className="flex items-center gap-3 sm:gap-4">
          <Link
            to="/"
            className="flex items-center gap-2 text-slate-400 hover:text-white transition-colors text-xs font-semibold tracking-wide uppercase"
          >
            <span>&larr; Back</span>
          </Link>
          <div className="h-4 w-px bg-slate-800" />
          <div className="flex items-center gap-2">
            <span className="text-amber-400 font-extrabold text-sm tracking-wider flex items-center gap-1.5">
              <Trophy className="w-4 h-4" /> MEDTRAIL
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px] font-black uppercase border border-amber-500/40 tracking-wider">
              PULSE FINAL • S1 GRAND FINALE
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setIsPassportOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-300 transition-all cursor-pointer shadow-sm"
          >
            <Award className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Founder</span> Badges
          </button>

          <button
            onClick={handleShare}
            className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
            title="Share Championship"
          >
            <Share2 className="w-3.5 h-3.5" />
          </button>

          {registered ? (
            <div className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-semibold text-xs">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Enrolled</span>
            </div>
          ) : (
            <button
              onClick={() => {
                const el = document.getElementById("registration");
                if (el) el.scrollIntoView({ behavior: "smooth" });
                else setIsRegisterOpen(true);
              }}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs shadow-md shadow-blue-600/30 hover:shadow-blue-500/50 transition cursor-pointer"
            >
              <span>Register</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </nav>

      {/* Main Container */}
      <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-12 sm:space-y-16">

        {/* HERO SECTION ΓÇö EXACT 3D TROPHY PRESERVED */}
        <section className="relative rounded-3xl border border-slate-800/80 bg-gradient-to-b from-slate-900/90 via-[#0B132B]/80 to-[#070B14]/90 p-6 sm:p-10 lg:p-14 overflow-hidden shadow-2xl backdrop-blur-xl">
          <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            
            <div className="lg:col-span-7 space-y-6 text-left">
              
              {/* Requirement 5: Registration Status Badge */}
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-gradient-to-r from-amber-500/20 to-yellow-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold tracking-wider uppercase shadow-inner">
                  <Crown className="w-3.5 h-3.5 text-amber-400" />
                  SEASON 1
                </span>

                {/* Status badge ΓÇö driven by dynamic status (auto-computed + admin override) */}
                {effectivePulseStatus === "live" ? (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-red-500/20 border border-red-500/40 text-red-400 text-xs font-black tracking-wider uppercase shadow-lg shadow-red-500/20 animate-pulse">
                    <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                    ≡ƒö┤ CHAMPIONSHIP LIVE
                  </span>
                ) : effectivePulseStatus === "ended" ? (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-slate-700/60 border border-slate-600 text-slate-300 text-xs font-black tracking-wider uppercase">
                    ≡ƒÅü SEASON ENDED
                  </span>
                ) : effectivePulseStatus === "paused" ? (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-400 text-xs font-black tracking-wider uppercase">
                    ΓÅ╕∩╕Å PULSE PAUSED
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 text-xs font-black tracking-wider uppercase shadow-lg shadow-emerald-500/20">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    ≡ƒƒó UPCOMING / REGISTRATION OPEN
                  </span>
                )}

                {/* Dynamic Live IST Clock */}
                <span className="text-xs text-slate-300 flex items-center gap-1.5 font-mono px-3 py-1 rounded-full bg-slate-900/80 border border-slate-700/60">
                  <Clock className="w-3.5 h-3.5 text-blue-400 animate-pulse" />
                  <span className="text-amber-300 font-bold">{currentISTTime}</span>
                  <span className="text-slate-400 hidden sm:inline">&bull; Asia/Kolkata (IST)</span>
                </span>
              </div>

              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-mono font-bold tracking-widest uppercase">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  SEASON 1 GRAND FINALE
                </div>
                <h1 className="text-4xl sm:text-6xl lg:text-7xl font-black tracking-tight text-white leading-[1.05]">
                  PULSE <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-200 bg-clip-text text-transparent drop-shadow-sm">FINAL</span>
                </h1>
                <p className="text-xl sm:text-2xl font-bold text-amber-200/90 tracking-wide">
                  The Final Showdown of MedTrail Championship Season 1
                </p>
                <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
                  The ultimate 3-day arena where India's top medical minds collide. 10 finalists, 2 reserves, 10 high-yield clinical decision slots daily, and the quest for sovereign championship glory.
                </p>

                {/* Quick Navigation Anchor Bar */}
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <a
                    href="#final-overview"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/60 text-xs font-semibold text-slate-300 hover:text-white transition shadow-sm"
                  >
                    <Layers className="w-3.5 h-3.5 text-blue-400" />
                    Overview
                  </a>
                  <a
                    href="#format-rules"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/60 text-xs font-semibold text-slate-300 hover:text-white transition shadow-sm"
                  >
                    <Scale className="w-3.5 h-3.5 text-indigo-400" />
                    Format & Tiebreakers
                  </a>
                  <a
                    href="#finalists"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-amber-500/30 text-xs font-semibold text-amber-300 hover:text-amber-200 transition shadow-sm"
                  >
                    <Crown className="w-3.5 h-3.5 text-amber-400" />
                    Qualified Finalists
                  </a>
                  <a
                    href="#leaderboards"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/60 text-xs font-semibold text-slate-300 hover:text-white transition shadow-sm"
                  >
                    <Trophy className="w-3.5 h-3.5 text-amber-400" />
                    Standings
                  </a>
                  <a
                    href="#rewards"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/60 text-xs font-semibold text-slate-300 hover:text-white transition shadow-sm"
                  >
                    <Award className="w-3.5 h-3.5 text-amber-400" />
                    Grand Trophy
                  </a>
                </div>
              </div>

              {/* PROMINENT LIVE COUNTDOWN TIMER BLOCK */}
              <div className="p-6 rounded-3xl bg-gradient-to-b from-slate-900/90 via-[#0B1224]/90 to-slate-950/95 border border-amber-500/30 backdrop-blur-xl shadow-2xl shadow-amber-500/5 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                      <span className="text-xs font-mono font-black tracking-widest text-amber-400 uppercase">
                        OFFICIAL GRAND FINALE COUNTDOWN
                      </span>
                    </div>
                    <div className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-amber-400" />
                      <span>{seasonRemaining.label}</span>
                    </div>
                  </div>

                  <div className="sm:text-right font-mono">
                    <div className="text-sm font-bold text-amber-300">
                      {finalEventDisplay || seasonStartDisplay || "24 November 2026"}
                    </div>
                    <div className="text-xs text-slate-400">
                      {finalEventTimeDisplay || (seasonStartUTC ? seasonStartTimeDisplay : "") || "7:00 PM IST"}
                    </div>
                  </div>
                </div>

                {/* Format B Grand Finale Lifecycle Card (Isolated from Daily Pulse pulse_settings) */}
                {finalePublicState?.status === "live" ? (
                  <div className="p-6 rounded-2xl bg-gradient-to-r from-red-950/60 via-slate-900/80 to-amber-950/60 border border-red-500/40 text-center space-y-3">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/20 text-red-400 text-xs font-bold uppercase tracking-widest border border-red-500/30">
                      <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                      GRAND FINALE SESSION #{finalePublicState.sessionNumber ?? 1} LIVE &bull; 90s RAPID FIRE
                    </div>
                    <h3 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                      THE FINAL ARENA IS OPEN
                    </h3>

                    {finalePublicState.callerIsFinalist ? (
                      finalePublicState.callerHasSubmitted ? (
                        <div className="space-y-2 pt-1">
                          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              Seat #{finalePublicState.callerSeatNumber} ({finalePublicState.callerStudentName}) &bull; Official Submission Recorded
                            </span>
                          </div>
                          <div>
                            <a
                              href="#finale-standings"
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 hover:text-amber-200 underline"
                            >
                              View Official Finale Standings
                            </a>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-xs sm:text-sm text-slate-300 font-mono">
                            Verified Seat #{finalePublicState.callerSeatNumber} &bull; {finalePublicState.callerStudentName} &bull; 10 Questions / 90s
                          </p>
                          <button
                            type="button"
                            onClick={() => setIsFinaleModalOpen(true)}
                            className="mt-1 inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-amber-600 to-yellow-600 hover:from-amber-500 hover:to-yellow-500 text-white font-black text-sm uppercase tracking-wider transition cursor-pointer shadow-lg shadow-amber-600/40"
                          >
                            <Trophy className="w-4 h-4" />
                            Enter Grand Finale Examination
                          </button>
                        </div>
                      )
                    ) : finalePublicState.callerIsTester ? (
                      <div className="space-y-2">
                        <p className="text-xs text-indigo-300 font-semibold">
                          Tester Profile Verified ({finalePublicState.callerTesterName}) &bull; Isolated from Official Standings
                        </p>
                        <button
                          type="button"
                          onClick={() => setIsFinaleModalOpen(true)}
                          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-lg shadow-indigo-600/40"
                        >
                          <Zap className="w-4 h-4" />
                          Launch Isolated Test Run ({finalePublicState.callerTestDeviceAuthorized ? "Device Approved" : "Check Device"})
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs sm:text-sm text-slate-300 font-mono">
                        The 10 approved Season 1 finalists are currently competing live.
                      </p>
                    )}
                  </div>
                ) : finalePublicState?.status === "published" ? (
                  <div className="p-6 rounded-2xl bg-gradient-to-r from-blue-950/60 via-slate-900/80 to-indigo-950/60 border border-blue-500/40 text-center space-y-3">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-bold uppercase tracking-widest border border-blue-500/30">
                      <Lock className="w-3.5 h-3.5" />
                      SESSION #{finalePublicState.sessionNumber ?? 1} PUBLISHED &bull; WAITING ROOM
                    </div>
                    <h3 className="text-xl sm:text-3xl font-black text-white tracking-tight">
                      FINALE ARENA STANDING BY
                    </h3>

                    {finalePublicState.callerIsFinalist ? (
                      <div className="space-y-2">
                        <p className="text-xs sm:text-sm text-slate-300">
                          Approved Finalist <strong>Seat #{finalePublicState.callerSeatNumber}</strong> verified. Questions remain sealed until the administrator activates <strong>Go Live</strong>.
                        </p>
                        <button
                          type="button"
                          onClick={() => setIsFinaleModalOpen(true)}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase tracking-wider transition cursor-pointer"
                        >
                          <Clock className="w-4 h-4" />
                          Open Finalist Waiting Room
                        </button>
                      </div>
                    ) : finalePublicState.callerIsTester && finalePublicState.callerTestPreLiveAllowed ? (
                      <div className="space-y-2">
                        <p className="text-xs text-indigo-300">
                          Classic Crew Pre-Live Test Environment Ready ({finalePublicState.callerTestDeviceAuthorized ? "Device Authorized" : "Authorize This Device"})
                        </p>
                        <button
                          type="button"
                          onClick={() => setIsFinaleModalOpen(true)}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs uppercase tracking-wider transition cursor-pointer shadow-lg shadow-indigo-600/30"
                        >
                          <Zap className="w-4 h-4" />
                          Launch Pre-Live Test Run
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs sm:text-sm text-slate-300">
                        The 10-question Finale bank is prepared. Live examination opens once initiated by faculty ops.
                      </p>
                    )}
                  </div>
                ) : finalePublicState?.status === "ended" ||
                  finalePublicState?.status === "closed" ||
                  finalePublicState?.status === "archived" ? (
                  <div className="p-6 rounded-2xl bg-slate-950/90 border border-amber-500/35 text-center space-y-2.5">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-xs font-bold uppercase tracking-widest border border-amber-500/30">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      SESSION #{finalePublicState.sessionNumber ?? 1}{" "}
                      {finalePublicState.status === "archived" ? "ARCHIVED" : "CONCLUDED"}
                    </div>
                    <h3 className="text-xl sm:text-2xl font-black text-white">Submissions Closed</h3>
                    <p className="text-xs text-slate-300 max-w-md mx-auto">
                      The Format B 90-second Rapid Fire Grand Finale has ended. Official standings are displayed below.
                    </p>
                    <a
                      href="#finale-standings"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider transition"
                    >
                      <Trophy className="w-4 h-4" />
                      View Official Finale Standings
                    </a>
                  </div>
                ) : (finalEventTargetUTC || seasonStartUTC) ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-4 gap-2.5 sm:gap-4">
                      {[
                        { label: "DAYS", val: seasonRemaining.days },
                        { label: "HOURS", val: seasonRemaining.hours },
                        { label: "MINUTES", val: seasonRemaining.minutes },
                        { label: "SECONDS", val: seasonRemaining.seconds },
                      ].map((unit, idx) => (
                        <div
                          key={idx}
                          className="flex flex-col items-center justify-center p-3.5 sm:p-5 rounded-2xl bg-slate-950/90 border border-amber-500/25 shadow-lg shadow-black/40 hover:border-amber-400/50 transition-colors"
                        >
                          <span className="text-2xl sm:text-4xl lg:text-5xl font-black text-white font-mono tracking-tight">
                            {String(unit.val).padStart(2, "0")}
                          </span>
                          <span className="text-[10px] sm:text-xs font-bold text-amber-300/80 tracking-widest mt-1 uppercase">
                            {unit.label}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 px-1 pt-1 font-mono">
                      <span className="flex items-center gap-1.5 text-emerald-400 font-sans font-medium">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                        Format B: 10 Questions &bull; 90s Total &bull; Roster {finaleRoster.length}/10 Verified
                      </span>
                      <span>Asia/Kolkata (IST, UTC+5:30)</span>
                    </div>

                    {finalePublicState?.callerIsTester && (
                      <div className="p-3 rounded-xl bg-indigo-500/15 border border-indigo-500/35 text-xs text-indigo-200 text-center">
                        Classic crew Tester Profile active ({finalePublicState.callerTestDeviceAuthorized ? "Device Approved" : "Device Registration Available once Published"}).
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-6 rounded-2xl bg-slate-950/80 border border-slate-800 text-center space-y-2">
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 border border-amber-500/30 text-amber-300 text-sm font-semibold">
                      <Calendar className="w-4 h-4 text-amber-400" />
                      Final Arena Schedule Standing By
                    </div>
                    <p className="text-xs text-slate-400 max-w-md mx-auto">
                      Verified finalists ({finaleRoster.length}/10) will be admitted automatically once faculty ops publish and Go Live.
                    </p>
                  </div>
                )}
              </div>

            </div>

            {/* Right Column: Existing 3D Trophy Showcase (PRESERVED) */}
            <div className="lg:col-span-5 flex flex-col items-center justify-center">
              <div className="relative group w-full max-w-sm sm:max-w-md aspect-square rounded-3xl overflow-hidden border border-amber-500/30 bg-gradient-to-b from-amber-500/10 via-slate-900/60 to-slate-950 p-3 shadow-2xl shadow-amber-500/10">
                <div className="relative w-full h-full rounded-2xl overflow-hidden bg-slate-950 flex items-center justify-center">
                  <img
                    src={trophyImg}
                    alt="MedTrail Season 1 Obsidian Trophy"
                    className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-500"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = "/championship-trophy.jpg";
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-transparent opacity-80" />
                  <div className="absolute bottom-4 left-4 right-4 p-3 rounded-xl bg-slate-900/80 backdrop-blur-md border border-amber-500/30 flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-bold tracking-widest text-amber-400 uppercase">Season 1 Grand Trophy</span>
                      <h4 className="text-sm font-bold text-white">Obsidian & Obsidian Championship Plated</h4>
                    </div>
                    <span className="px-2 py-1 rounded bg-amber-500/20 text-amber-300 font-mono text-xs font-bold border border-amber-500/40">
                      MT-S1-001
                    </span>
                  </div>
                </div>
              </div>
              <p className="text-xs text-slate-400 text-center mt-3 max-w-xs font-mono">
                Exclusive physical reward forged with natural volcanic obsidian and handcrafted championship inlay.
              </p>
            </div>

          </div>
        </section>

        {/* Requirement 3: Dedicated Championship Registration Section */}
        <section id="registration" className="rounded-3xl border border-blue-500/30 bg-gradient-to-b from-[#0F172A] via-[#0B132B] to-[#070B14] p-6 sm:p-10 lg:p-12 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative max-w-3xl mx-auto space-y-8">
            
            <div className="text-center space-y-3">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs font-bold tracking-wider uppercase">
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                OFFICIAL ENTRY PORTAL
              </div>
              <h2 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
                Season 1 Registration
              </h2>
              <p className="text-sm sm:text-base text-slate-300 max-w-xl mx-auto">
                Register your profile to represent your medical college and compete in daily pulses
                {seasonStartDisplay
                  ? ` starting ${seasonStartDisplay}${seasonStartTimeDisplay ? ` at ${seasonStartTimeDisplay}` : ""}.`
                  : ". Competition date will be announced."
                }
              </p>
            </div>

            {registered ? (
              <div className="p-8 rounded-3xl bg-slate-900/90 border border-emerald-500/40 space-y-6 shadow-2xl text-center backdrop-blur-md">
                <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-400">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                
                {/* Exact confirmation requirement: */}
                <div className="space-y-2">
                  <h3 className="text-xl sm:text-2xl font-black text-white">
                    Registration Confirmed. You're officially participating in MedTrail Championship Season 1.
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300">
                    Your profile has been saved in Supabase and registered for official Season 1 competition rankings.
                  </p>
                </div>

                {/* Confirmed Credential Card */}
                <div className="p-5 rounded-2xl bg-slate-950/80 border border-slate-800 text-left grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl mx-auto">
                  <div>
                    <span className="text-[10px] font-mono text-slate-500 uppercase">Full Name</span>
                    <div className="font-bold text-white text-base">{regName || "Dr. Competitor"}</div>
                  </div>
                  <div>
                    <span className="text-[10px] font-mono text-slate-500 uppercase">Medical College</span>
                    <div className="font-semibold text-slate-200 text-sm">{regCollege || "Medical College"}</div>
                  </div>
                  <div>
                    <span className="text-[10px] font-mono text-slate-500 uppercase">MBBS Batch</span>
                    <div className="font-mono text-blue-300 text-sm font-bold">{regBatch}</div>
                  </div>
                  <div>
                    <span className="text-[10px] font-mono text-slate-500 uppercase">Status</span>
                    <div className="font-mono text-emerald-400 text-sm font-bold flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      Active Season 1 Participant
                    </div>
                  </div>
                  {regPassportId && (
                    <div className="sm:col-span-2 pt-2 border-t border-slate-800/80">
                      <span className="text-[10px] font-mono text-slate-500 uppercase">Passport ID</span>
                      <div className="font-mono text-amber-300 text-xs">{regPassportId}</div>
                    </div>
                  )}
                  {regEmail && (
                    <div className="sm:col-span-2 pt-2 border-t border-slate-800/80">
                      <span className="text-[10px] font-mono text-slate-500 uppercase">Email</span>
                      <div className="font-mono text-slate-300 text-xs">{regEmail}</div>
                    </div>
                  )}
                  {/* FEATURE A: Edit Registration Details */}
                  <div className="sm:col-span-2 pt-3 border-t border-slate-800/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">Need to update college or admission year?</span>
                    <button
                      type="button"
                      onClick={() => setIsEditDialogOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/40 text-xs font-bold transition-all hover:scale-105 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-blue-400" />
                      <span>Edit Registration Details</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    onClick={startPulseQuiz}
                    className="px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-lg shadow-emerald-600/30 transition cursor-pointer"
                  >
                    {seasonRemaining.isLive ? "Join Today's Pulse" : "View Daily Pulses"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditDialogOpen(true)}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-blue-950/60 hover:bg-blue-900/60 text-blue-300 font-semibold text-sm border border-blue-500/40 transition cursor-pointer"
                  >
                    <Pencil className="w-4 h-4 text-blue-400" />
                    <span>Edit Registration Details</span>
                  </button>
                  <button
                    onClick={() => setIsPassportOpen(true)}
                    className="px-6 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm border border-slate-700 transition cursor-pointer"
                  >
                    View Founder Badges
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="p-6 sm:p-8 rounded-3xl bg-slate-900/80 border border-slate-800/90 shadow-2xl backdrop-blur-xl space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {/* Full Name */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-blue-400" />
                      Full Name <span className="text-red-400">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g. Dr. Aayush Sharma"
                      className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-white text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition"
                    />
                  </div>

                  {/* Medical College */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <GraduationCap className="w-3.5 h-3.5 text-blue-400" />
                      Medical College <span className="text-red-400">*</span>
                    </label>
                    <CollegeSelect
                      value={regCollege}
                      selectedCollegeId={regCollegeId || undefined}
                      onChange={(collegeName, collegeId) => {
                        setRegCollege(collegeName);
                        setRegCollegeId(collegeId || null);
                      }}
                      required
                      placeholder="Search medical college or city..."
                    />
                  </div>

                  {/* Batch (2023ΓÇô2026) ΓÇö Requirement 2 exact mapping */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-blue-400" />
                      Batch (2023ΓÇô2026) <span className="text-red-400">*</span>
                    </label>
                    <select
                      value={regBatch}
                      onChange={(e) => setRegBatch(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-white text-sm focus:outline-none focus:border-blue-500 transition"
                    >
                      <option value="2026 Batch ΓåÆ Freshers">2026 Batch ΓåÆ Freshers</option>
                      <option value="2025 Batch ΓåÆ 1st Year MBBS">2025 Batch ΓåÆ 1st Year MBBS</option>
                      <option value="2024 Batch ΓåÆ 2nd Year MBBS">2024 Batch ΓåÆ 2nd Year MBBS</option>
                      <option value="2023 Batch ΓåÆ 3rd Year MBBS">2023 Batch ΓåÆ 3rd Year MBBS</option>
                    </select>
                  </div>

                  {/* Email */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-blue-400" />
                      Email <span className="text-red-400">*</span>
                    </label>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="e.g. doctor@college.edu.in"
                      className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-white text-sm focus:outline-none focus:border-blue-500 transition"
                    />
                  </div>

                  {/* Passport ID (optional) */}
                  <div className="sm:col-span-2 space-y-1.5">
                    <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <Award className="w-3.5 h-3.5 text-amber-400" />
                      Passport ID (optional)
                    </label>
                    <input
                      type="text"
                      value={regPassportId}
                      onChange={(e) => setRegPassportId(e.target.value)}
                      placeholder="e.g. MT-2026-XXXX (Optional)"
                      className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-white text-sm focus:outline-none focus:border-blue-500 transition"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  {liveOps?.registration_open === false ? (
                    <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-center space-y-2">
                      <div className="flex items-center justify-center gap-2 text-rose-300 font-bold text-xs uppercase tracking-wider">
                        <Lock className="w-4 h-4 text-rose-400" />
                        <span>Registration Closed by Administration</span>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        New competitor registrations have been locked for this event. Verified participants can continue to compete.
                      </p>
                    </div>
                  ) : (
                    <button
                      type="submit"
                      disabled={isSubmittingReg}
                      className="w-full py-4 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-sm tracking-wide shadow-xl shadow-blue-600/30 hover:shadow-blue-500/50 transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {isSubmittingReg ? (
                        <>
                          <Clock className="w-4 h-4 animate-spin" />
                          <span>Registering with Supabase...</span>
                        </>
                      ) : (
                        <>
                          <Trophy className="w-4 h-4 text-amber-300" />
                          <span>Confirm Season 1 Registration</span>
                          <ChevronRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  )}
                  <p className="text-[11px] text-center text-slate-400 mt-3">
                    Stored in Supabase. By confirming, you agree to official MedTrail Season 1 competition terms and fair play rules.
                  </p>
                </div>
              </form>
            )}
          </div>
        </section>

        {/* 2. GRAND FINALE ARCHITECTURE & OVERVIEW */}
        <section id="final-overview" className="space-y-6 pt-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-400 uppercase tracking-widest">
                <Crown className="w-4 h-4 text-amber-400" />
                Tournament Structure
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-1">
                PULSE FINAL: Arena Overview
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl">
                The pinnacle of MedTrail Championship Season 1. A 3-day sequential clinical test engineered strictly for the top 10 qualified medical students in India.
              </p>
            </div>

            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-900/90 border border-amber-500/30 text-amber-300 font-mono text-xs font-bold shadow-md">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>7:00 PM – 8:00 PM IST Daily</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl bg-gradient-to-b from-slate-900/90 to-slate-950 border border-slate-800 hover:border-amber-500/40 transition-colors shadow-lg space-y-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Calendar className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">3 Consecutive Days</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                November 24, 25 &amp; 26, 2026. Each day features an exclusive 1-hour synchronized competition window.
              </p>
              <div className="text-[11px] font-mono text-amber-300/80 pt-1">
                Days 1 &amp; 2: Core MBBS &bull; Day 3: Climax
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-gradient-to-b from-slate-900/90 to-slate-950 border border-slate-800 hover:border-amber-500/40 transition-colors shadow-lg space-y-3">
              <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400">
                <Clock className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">90-Second Time Cap</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                10 clinical slots daily. Finalists race against a 90.000-second session countdown to maximize accuracy and reaction speed.
              </p>
              <div className="text-[11px] font-mono text-blue-300/80 pt-1">
                100 pts per correct answer (1,000 pts/day)
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-gradient-to-b from-slate-900/90 to-slate-950 border border-slate-800 hover:border-amber-500/40 transition-colors shadow-lg space-y-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                <Users className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">10 Finalists + 2 Reserves</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Strict seat allocation. The 10 verified finalists compete in sovereign slots, with 2 standby reserves on standby.
              </p>
              <div className="text-[11px] font-mono text-indigo-300/80 pt-1">
                Sealed Roster &bull; Seats 1–10 &amp; Reserves 1–2
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-gradient-to-b from-slate-900/90 to-slate-950 border border-slate-800 hover:border-amber-500/40 transition-colors shadow-lg space-y-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Shield className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">Cryptographic Security</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Lockstep advisory locks, server-side timing validation, tab telemetry, and 2-person administrative consensus.
              </p>
              <div className="text-[11px] font-mono text-emerald-300/80 pt-1">
                Audited &amp; Reconciled Offline
              </div>
            </div>
          </div>
        </section>

        {/* 3. COMPETITION FORMAT & 10-TIER TIEBREAKERS */}
        <section id="format-rules" className="space-y-6 pt-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-indigo-400 uppercase tracking-widest">
                <Scale className="w-4 h-4 text-indigo-400" />
                Deterministic Scoring Protocol
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-1">
                Rules &amp; 10-Tier Tiebreak Hierarchy
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl">
                Every millisecond matters. Rankings are determined mathematically through the championship's strict tiebreak hierarchy.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-4">
              <div className="p-6 rounded-3xl bg-slate-900/80 border border-slate-800 space-y-4">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-400" />
                  Championship Code &amp; Conduct
                </h3>
                <ul className="space-y-3 text-xs text-slate-300">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><strong>Server Authoritative Timing:</strong> The session timer runs strictly on the database engine. Local browser clock manipulation has zero effect.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><strong>Sequential Slot Lockstep:</strong> Finalists must submit or skip slot actions in ascending order. Jumping ahead or out-of-order ingress is blocked.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><strong>Dual Approval Publication:</strong> Daily standings require two independent administrator signatures before official leaderboard release.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><strong>Immutable Results:</strong> Once published, official standings are permanently sealed with database-level immutability triggers.</span>
                  </li>
                </ul>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="p-6 rounded-3xl bg-slate-900/80 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <Scale className="w-4 h-4 text-indigo-400" />
                    10-Tier Tiebreak Progression
                  </h3>
                  <span className="text-[10px] font-mono text-slate-400 uppercase tracking-widest">
                    Fail-Closed Protocol
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {TIE_BREAKERS.map((tb, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-slate-950/80 border border-slate-800/80 hover:border-indigo-500/40 transition-colors flex items-start gap-3"
                    >
                      <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[10px] font-mono font-bold border border-indigo-500/30 shrink-0">
                        {tb.rank}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{tb.label}</div>
                        <div className="text-[11px] text-slate-400 leading-tight mt-0.5">{tb.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. QUALIFIED FINALISTS & RESERVES */}
        <section id="finalists" className="space-y-6 pt-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-400 uppercase tracking-widest">
                <Crown className="w-4 h-4 text-amber-400" />
                Arena Roster
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-1">
                Approved Grand Finale Finalists
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl">
                The 10 verified finalists competing in Season 1 Grand Finale (Format B · 10 Questions · 90s Rapid Fire).
              </p>
            </div>

            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
              <span>{finaleRoster.length > 0 ? `Official Roster Sealed (${finaleRoster.length}/10)` : "Syncing Approved Roster"}</span>
            </div>
          </div>

          {/* Official Season 1 Grand Finale Cumulative Final Top 5 & Champion (Published from Supabase) */}
          {finaleFinalResults?.published && finaleFinalResults.standings.length > 0 && (
            <div
              id="finale-final-results"
              className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-slate-900 via-[#14101d] to-slate-950 border border-amber-500/45 space-y-6 shadow-2xl"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-mono font-bold uppercase tracking-widest">
                    <Crown className="w-3.5 h-3.5 text-amber-400" />
                    Official Season 1 Final Results &bull; Sessions {finaleFinalResults.sessionsIncluded.join(", ")}
                  </div>
                  <h3 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                    {finaleFinalResults.competitionTitle}
                  </h3>
                  {finaleFinalResults.publishedAt && (
                    <p className="text-xs text-slate-400 font-mono">
                      Published: {new Date(finaleFinalResults.publishedAt).toLocaleString("en-IN")}
                    </p>
                  )}
                </div>
                <span className="px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-mono font-bold">
                  FINAL TOP 5 SEALED
                </span>
              </div>

              {/* Prominent Rank #1 Winner Spotlight */}
              {finaleFinalResults.winnerName && (
                <div className="p-5 sm:p-6 rounded-2xl bg-gradient-to-r from-amber-500/20 via-yellow-500/10 to-amber-500/5 border border-amber-400/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg shadow-amber-500/10">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-amber-500 to-yellow-300 text-slate-950 flex items-center justify-center shadow-lg shrink-0">
                      <Crown className="w-7 h-7" />
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-mono font-bold uppercase tracking-widest text-amber-300">
                        Rank #1 &bull; Grand Finale Champion
                      </div>
                      <div className="text-2xl font-black text-white">{finaleFinalResults.winnerName}</div>
                      {(finaleFinalResults.winnerCollege || finaleFinalResults.winnerBatch) && (
                        <div className="text-xs text-slate-300">
                          {finaleFinalResults.winnerCollege}
                          {finaleFinalResults.winnerBatch ? ` · ${finaleFinalResults.winnerBatch}` : ""}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-left sm:text-right shrink-0">
                    <div className="text-3xl font-black font-mono text-amber-300">
                      {(finaleFinalResults.winnerScore ?? 1900).toLocaleString()}
                    </div>
                    <div className="text-[11px] font-mono uppercase tracking-wider text-amber-200/80">
                      Cumulative Points
                    </div>
                  </div>
                </div>
              )}

              {/* Top 5 Standings Table */}
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/60">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-950 text-slate-400 uppercase font-mono text-[10px] border-b border-slate-800">
                    <tr>
                      <th className="py-3 px-4">Rank</th>
                      <th className="py-3 px-4">Finalist</th>
                      <th className="py-3 px-4">College</th>
                      <th className="py-3 px-4 text-right">Total Points</th>
                      <th className="py-3 px-4 text-right">Distinction</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {finaleFinalResults.standings.map((row) => (
                      <tr
                        key={row.rank}
                        className={row.isWinner ? "bg-amber-500/10" : "hover:bg-slate-900/50 transition"}
                      >
                        <td className="py-3.5 px-4 font-mono font-black text-amber-400">#{row.rank}</td>
                        <td className="py-3.5 px-4 font-bold text-white flex items-center gap-2">
                          {row.isWinner && <Crown className="w-4 h-4 text-amber-400 shrink-0" />}
                          <span>{row.studentName}</span>
                        </td>
                        <td className="py-3.5 px-4 text-slate-300">{row.college || "Approved Finalist"}</td>
                        <td className="py-3.5 px-4 text-right font-mono font-black text-emerald-400">
                          {row.totalScore.toLocaleString()} PTS
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {row.isWinner ? (
                            <span className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 font-mono text-[10px] font-bold">
                              GRAND FINALE CHAMPION
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 font-mono text-[10px]">
                              FINAL TOP 5
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Approved Finalists Grid (Seats 1–10 exclusively from get_public_finale_roster) */}
          <div className="space-y-4">
            <div className="text-xs font-mono font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
              <Crown className="w-3.5 h-3.5 text-amber-400" />
              Championship Finalists (Seats 1–10)
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {finaleRoster.map((f) => (
                <div
                  key={f.seatNumber}
                  className="p-4 rounded-2xl bg-gradient-to-b from-slate-900/90 to-slate-950 border border-amber-500/25 hover:border-amber-400/50 transition-colors shadow-lg space-y-2 relative overflow-hidden"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-300 text-xs font-mono font-black border border-amber-500/40 flex items-center justify-center">
                      #{f.seatNumber}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold border border-emerald-500/30 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      Verified
                    </span>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-white truncate" title={f.studentName}>
                      {f.studentName}
                    </h4>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5" title={f.college}>
                      {f.college}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[10px] font-mono text-slate-400">
                    <span>Seat {f.seatNumber}</span>
                    <span className="text-amber-300">{f.batch}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Official Grand Finale Standings (Format B) */}
          {(finaleLeaderboard.length > 0 ||
            finalePublicState?.status === "live" ||
            finalePublicState?.status === "ended" ||
            finalePublicState?.status === "archived" ||
            finalePublicState?.status === "closed") && (
            <div id="finale-standings" className="p-6 rounded-3xl bg-slate-900/80 border border-amber-500/30 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-[11px] font-mono font-bold uppercase tracking-widest text-amber-400 flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5" />
                    Official Format B Results &bull; Session #{finalePublicState?.sessionNumber ?? 1}
                  </div>
                  <h3 className="text-xl font-black text-white">Grand Finale Standings</h3>
                </div>
                <span className="px-3 py-1 rounded-full bg-slate-800 border border-slate-700 text-xs font-mono text-slate-300">
                  Max {FINALE_MAX_SCORE.toLocaleString()} pts &bull; Tiebreak: Accuracy &amp; Time
                </span>
              </div>

              {finaleLeaderboard.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">
                  No official finalist submissions recorded yet for Session #{finalePublicState?.sessionNumber ?? 1}. Test runs are strictly excluded.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="bg-slate-950 text-slate-400 uppercase font-mono text-[10px] border-b border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Rank</th>
                        <th className="py-2.5 px-3">Seat</th>
                        <th className="py-2.5 px-3">Finalist</th>
                        <th className="py-2.5 px-3">College</th>
                        <th className="py-2.5 px-3">Score</th>
                        <th className="py-2.5 px-3">Accuracy</th>
                        <th className="py-2.5 px-3">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {finaleLeaderboard.map((lb) => (
                        <tr key={lb.seatNumber}>
                          <td className="py-2.5 px-3 font-mono font-black text-amber-400">#{lb.rank}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-400">Seat #{lb.seatNumber}</td>
                          <td className="py-2.5 px-3 font-semibold text-white">{lb.studentName}</td>
                          <td className="py-2.5 px-3">{lb.college}</td>
                          <td className="py-2.5 px-3 font-mono font-bold text-emerald-400">
                            {lb.score} / {FINALE_MAX_SCORE}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-blue-300">{lb.accuracy}%</td>
                          <td className="py-2.5 px-3 font-mono">{Number(lb.elapsedSeconds).toFixed(2)}s</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {finaleArchives.length > 0 && (
            <div id="finale-archives" className="p-6 rounded-3xl bg-slate-900/60 border border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Archive className="w-4 h-4 text-slate-400" />
                  <h3 className="text-base font-black text-white">Previous Finale Session Archives</h3>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  {finaleArchives.length} archived {finaleArchives.length === 1 ? "session" : "sessions"}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {finaleArchives.map((arch) => (
                  <div
                    key={arch.id ?? arch.finaleCode}
                    className="rounded-2xl bg-slate-950/70 border border-slate-800 p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-400">
                          Session #{arch.sessionNumber}
                        </span>
                        <h4 className="text-sm font-bold text-white truncate">{arch.title}</h4>
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {arch.submissionCount} submissions
                      </span>
                    </div>
                    {arch.standings.length > 0 ? (
                      <div className="space-y-1 text-xs">
                        {arch.standings.slice(0, 3).map((row) => (
                          <div key={`${arch.finaleCode}-${row.seatNumber}`} className="flex items-center justify-between text-slate-300">
                            <span className="truncate">
                              <span className="font-mono text-amber-400 mr-1.5">#{row.rank}</span>
                              {row.studentName}
                            </span>
                            <span className="font-mono text-emerald-400 shrink-0">
                              {row.score} pts ({Number(row.elapsedSeconds).toFixed(1)}s)
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">No official submissions recorded in this session.</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 3. REAL-TIME LEADERBOARD TABS */}
        <section id="leaderboards" className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-blue-400 uppercase tracking-widest">
                <Trophy className="w-4 h-4 text-amber-400" />
                Official Season 1 Standings
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-1">
                Championship Leaderboards
              </h2>
            </div>

            {/* Search Box */}
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search doctor, college, batch..."
                className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
              />
            </div>
          </div>

          {/* Results Published Notice (from competition settings) OR Legacy Freeze Notice */}
          {resultsPublished ? (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
                <span><strong>Official Final Results Published:</strong> Season 1 standings are live. Badges awarded to top finishers.</span>
              </div>
              <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-xs font-bold border border-emerald-500/40 shrink-0">OFFICIAL</span>
            </div>
          ) : (liveOps?.is_leaderboard_frozen || liveOps?.results_declared) ? (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 shadow-lg shadow-amber-500/10">
              <div className="flex items-center gap-2.5">
                <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
                <span>
                  <strong>Official Final Results Declared &amp; Leaderboard Frozen:</strong> Season 1 standings are permanently locked. Digital accolades and badges have been awarded.
                </span>
              </div>
              <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 font-mono text-xs font-bold border border-amber-500/40 shrink-0">
                LOCKED &amp; FROZEN
              </span>
            </div>
          ) : null}

          {/* 4 Tabs: Global, College, Batch, Weekly */}
          <div className="flex items-center gap-2 border-b border-slate-800 overflow-x-auto pb-1">
            {[
              { id: "global", label: "Individual Ranking", icon: Users },
              { id: "college", label: "College Ranking", icon: GraduationCap },
              { id: "batch", label: "MBBS Batch Ranking", icon: Layers },
              { id: "weekly", label: "Weekly Format", icon: Calendar },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex items-center gap-2 px-4 py-3 font-semibold text-xs rounded-t-xl transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? "bg-slate-900 border-t-2 border-x border-slate-800 border-t-blue-500 text-white shadow-sm"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/40"
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? "text-blue-400" : "text-slate-500"}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: INDIVIDUAL RANKING (TOP 5 PUBLIC + PRIVATE PERSONAL PERFORMANCE) */}
          {activeTab === "global" && (
            <div className="space-y-6">
              {/* Leaderboard loading */}
              {loadingLeaderboard && (
                <div className="flex items-center justify-center gap-3 py-8 text-slate-400 text-sm">
                  <Clock className="w-5 h-5 animate-spin text-blue-400" />
                  Loading live leaderboardΓÇª
                </div>
              )}

              {/* No entries yet */}
              {!loadingLeaderboard && filteredLeaderboard.length === 0 && (
                <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center space-y-2">
                  <div className="text-4xl">≡ƒÅå</div>
                  <h3 className="text-base font-bold text-white">No Submissions Recorded</h3>
                  <p className="text-xs text-slate-400">
                    Official rankings will compute and appear dynamically as verified pulse submissions are recorded.
                  </p>
                </div>
              )}

              {/* Top 5 Leaderboard header & Real-time Indicator */}
              {!loadingLeaderboard && filteredLeaderboard.length > 0 && (
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                    <span>Top 5 Public Leaderboard &bull; Realtime updates</span>
                  </div>
                  <span className="text-[10px] text-amber-400 font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20">
                    Showing Top 5 Ranked Students
                  </span>
                </div>
              )}

              {/* Top 3 Podium Cards */}
              {!loadingLeaderboard && filteredLeaderboard.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
                  {filteredLeaderboard.slice(0, 3).map((student, idx) => {
                    const medalColors = [
                      "from-amber-500/20 via-yellow-500/10 to-transparent border-amber-500/40 text-amber-300",
                      "from-slate-400/20 via-slate-400/10 to-transparent border-slate-400/40 text-slate-200",
                      "from-amber-700/20 via-amber-700/10 to-transparent border-amber-700/40 text-amber-500",
                    ];
                    return (
                      <div
                        key={student.participant_id}
                        className={`p-5 rounded-2xl border bg-gradient-to-b ${medalColors[idx]} relative overflow-hidden backdrop-blur-md ${
                          student.is_current_user ? "ring-2 ring-blue-500/60 ring-offset-1 ring-offset-slate-950" : ""
                        }`}
                      >
                        {student.is_current_user && (
                          <div className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-blue-500/30 border border-blue-500/50 text-blue-300 text-[9px] font-bold uppercase tracking-wider">You</div>
                        )}
                        <div className="flex items-start justify-between">
                          <div className="w-10 h-10 rounded-xl bg-slate-900/90 border border-slate-700 flex items-center justify-center font-mono font-black text-base">
                            #{idx + 1}
                          </div>
                          <span className="text-[11px] font-mono font-bold text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
                            {(student.score ?? 0).toLocaleString()} PTS
                          </span>
                        </div>

                        <div className="mt-4 space-y-1">
                          <h4 className="text-base font-bold text-white truncate">{student.display_name}</h4>
                          <p className="text-xs text-slate-300 truncate">{student.institution}</p>
                        </div>

                        <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-slate-800/80 text-center text-xs">
                          <div>
                            <div className="text-[10px] text-slate-400 font-mono">Accuracy</div>
                            <div className="font-bold text-emerald-400 mt-0.5">{student.accuracy}%</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400 font-mono">Time</div>
                            <div className="font-bold text-blue-300 mt-0.5">{formatTimeTaken(student.time_taken_seconds ?? 0)}</div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Requirement 1: Top 5 Public Standings Table */}
              {!loadingLeaderboard && filteredLeaderboard.length > 0 && (
                <div className="space-y-2">
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/40 overflow-hidden shadow-xl">
                    <div className="p-3.5 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <Crown className="w-4 h-4 text-amber-400" />
                        <span className="font-mono font-bold text-white uppercase tracking-wider text-[11px]">
                          TOP 5 OFFICIAL PUBLIC STANDINGS
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono">
                        Showing Top 5 Only &bull; Ranks Below #5 Hidden
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-950/80 text-slate-400 font-mono uppercase text-[10px] border-b border-slate-800">
                          <tr>
                            <th className="py-3 px-4">Rank</th>
                            <th className="py-3 px-4">Participant</th>
                            <th className="py-3 px-4">Medical College</th>
                            <th className="py-3 px-4 text-center">Accuracy</th>
                            <th className="py-3 px-4 text-center">Time Taken</th>
                            <th className="py-3 px-4 text-right">Score</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 font-sans">
                          {filteredLeaderboard.slice(0, 5).map((student) => (
                            <tr
                              key={student.participant_id}
                              className={`transition-colors ${
                                student.is_current_user
                                  ? "bg-blue-500/10 border-l-2 border-blue-500 hover:bg-blue-500/15"
                                  : "hover:bg-slate-800/40"
                              }`}
                            >
                              <td className="py-3 px-4 font-mono font-bold text-slate-300">
                                <span className={`inline-block w-6 text-center ${
                                  student.rank === 1
                                    ? "text-amber-400 font-black"
                                    : student.rank === 2
                                    ? "text-slate-300 font-black"
                                    : student.rank === 3
                                    ? "text-amber-600 font-black"
                                    : "text-slate-400"
                                }`}>
                                  #{student.rank}
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2">
                                  <div className="font-semibold text-white">{student.display_name}</div>
                                  {student.is_current_user && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-blue-500/20 border border-blue-500/40 text-blue-300 text-[9px] font-bold">YOU</span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500 sm:hidden">{student.institution}</div>
                              </td>
                              <td className="py-3 px-4 text-slate-300">{student.institution ?? "ΓÇö"}</td>
                              <td className="py-3 px-4 text-center font-mono text-emerald-400 font-semibold">{student.accuracy}%</td>
                              <td className="py-3 px-4 text-center font-mono text-blue-300 font-semibold">{formatTimeTaken(student.time_taken_seconds ?? 0)}</td>
                              <td className="py-3 px-4 text-right font-mono font-bold text-white">{(student.score ?? 0).toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="text-center py-1">
                    <span className="text-[11px] font-mono text-slate-500">
                      ≡ƒöÆ Under Championship Privacy Rules, only the Top 5 ranked students are displayed publicly. All ranks below #5 remain private.
                    </span>
                  </div>
                </div>
              )}

              {/* ΓöÇΓöÇ REQUIREMENT 2: PERSONAL RANK CARD (PRIVATE) ΓöÇΓöÇ */}
              {(user || regEmail || hasAttemptedToday) && (
                <div className="mt-6 p-6 rounded-2xl bg-gradient-to-r from-blue-950/60 via-slate-900/90 to-indigo-950/60 border border-blue-500/40 shadow-xl backdrop-blur-md relative overflow-hidden">
                  <div className="absolute top-0 right-0 -mr-10 -mt-10 w-36 h-36 rounded-full bg-blue-500/10 blur-2xl pointer-events-none" />
                  
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-blue-500/20 pb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400 font-bold shrink-0">
                        <User className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-base font-black text-white">Your Performance</h4>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-blue-500/20 border border-blue-500/40 text-blue-300">
                            PRIVATE
                          </span>
                          {myPerformance && myPerformance.rank <= 5 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/20 border border-amber-500/40 text-amber-300">
                              Γ¡É TOP 5 QUALIFIER
                            </span>
                          )}
                          {registered && (
                            <button
                              type="button"
                              onClick={() => setIsEditDialogOpen(true)}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 transition cursor-pointer"
                              title="Edit College or Batch"
                            >
                              <Pencil className="w-2.5 h-2.5" />
                              <span>Edit Details</span>
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {myPerformance?.display_name || regName || user?.user_metadata?.full_name || "Doctor"} &bull; Verified Championship Participant
                        </p>
                      </div>
                    </div>

                    {(myPerformance || hasAttemptedToday) && (
                      <div className="flex items-center gap-2 self-start sm:self-center">
                        <span className="text-xs text-slate-400 font-mono">Your Rank:</span>
                        <span className="text-xl sm:text-2xl font-black font-mono text-amber-400 bg-amber-500/10 px-3 py-1 rounded-xl border border-amber-500/30">
                          {myPerformance ? `#${myPerformance.rank}` : "Recorded"}
                        </span>
                      </div>
                    )}
                  </div>

                  {myPerformance ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-4 pt-1 font-mono text-center">
                      {/* 1. Your Rank */}
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider">Your Rank</div>
                        <div className="text-lg font-black text-amber-400 mt-1">
                          #{myPerformance.rank}
                        </div>
                      </div>

                      {/* 2. Your Score */}
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider">Your Score</div>
                        <div className="text-lg font-black text-white mt-1">
                          {(myPerformance.score ?? 0).toLocaleString()} <span className="text-xs text-amber-300 font-normal">PTS</span>
                        </div>
                      </div>

                      {/* 3. Accuracy */}
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider">Accuracy</div>
                        <div className="text-lg font-black text-emerald-400 mt-1">
                          {myPerformance.accuracy}%
                        </div>
                      </div>

                      {/* 4. Completion Time */}
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider">Completion Time</div>
                        <div className="text-lg font-black text-blue-300 mt-1">
                          {formatTimeTaken(myPerformance.time_taken_seconds ?? 0)}
                        </div>
                      </div>

                      {/* 5. College */}
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 sm:col-span-2 lg:col-span-1 text-left sm:text-center">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider flex items-center justify-between">
                          <span>College</span>
                          {registered && (
                            <button
                              type="button"
                              onClick={() => setIsEditDialogOpen(true)}
                              className="text-blue-400 hover:text-blue-300 text-[10px] cursor-pointer"
                              title="Edit College"
                            >
                              <Pencil className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                        <div className="text-xs font-bold text-slate-200 mt-1 truncate" title={myPerformance.institution}>
                          {myPerformance.institution || "Medical College"}
                        </div>
                      </div>

                      {/* 6. Batch */}
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 sm:col-span-1 text-left sm:text-center">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider flex items-center justify-between">
                          <span>Batch</span>
                          {registered && (
                            <button
                              type="button"
                              onClick={() => setIsEditDialogOpen(true)}
                              className="text-blue-400 hover:text-blue-300 text-[10px] cursor-pointer"
                              title="Edit Batch"
                            >
                              <Pencil className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                        <div className="text-xs font-bold text-blue-300 mt-1 truncate" title={myPerformance.batch}>
                          {myPerformance.batch || "MBBS Batch"}
                        </div>
                      </div>
                    </div>
                  ) : hasAttemptedToday && todayAttempt ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-4 pt-1 font-mono text-center">
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider">Your Rank</div>
                        <div className="text-lg font-black text-amber-400 mt-1">
                          Recorded
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider">Your Score</div>
                        <div className="text-lg font-black text-white mt-1">
                          {todayAttempt.score} <span className="text-xs text-amber-300 font-normal">PTS</span>
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider">Accuracy</div>
                        <div className="text-lg font-black text-emerald-400 mt-1">
                          {todayAttempt.accuracy}%
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider">Completion Time</div>
                        <div className="text-lg font-black text-blue-300 mt-1">
                          {formatTimeTaken(todayAttempt.time_taken_seconds ?? 0)}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 sm:col-span-2 lg:col-span-1 text-left sm:text-center">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider">College</div>
                        <div className="text-xs font-bold text-slate-200 mt-1 truncate">
                          {regCollege || "Medical College"}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 sm:col-span-1 text-left sm:text-center">
                        <div className="text-[10px] text-slate-400 font-sans uppercase tracking-wider">Batch</div>
                        <div className="text-xs font-bold text-blue-300 mt-1 truncate">
                          {regBatch || "2026 Batch ΓåÆ Freshers"}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                      <span className="text-slate-400 text-center sm:text-left">
                        You haven't submitted today's Pulse yet. Complete today's pulse to receive your rank, official score, accuracy, and completion metrics.
                      </span>
                      <button
                        onClick={startPulseQuiz}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shrink-0 cursor-pointer"
                      >
                        Take Today's Pulse
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: COLLEGE RANKINGS (FULLY VISIBLE) */}
          {activeTab === "college" && (
            <div className="space-y-4">
              {collegeRankings.length === 0 ? (
                <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center space-y-2">
                  <div className="text-4xl">≡ƒÅ¢∩╕Å</div>
                  <h3 className="text-base font-bold text-white">No College Submissions Recorded</h3>
                  <p className="text-xs text-slate-400">Institutional standings will calculate dynamically once verified pulse attempts are recorded.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {collegeRankings.map((c) => (
                    <div
                      key={c.name || c.college}
                      className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 hover:border-blue-500/40 transition-all flex flex-col justify-between space-y-4"
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          <span className={`w-8 h-8 rounded-xl font-mono text-sm font-black flex items-center justify-center ${
                            c.rank === 1 ? "bg-amber-500/20 text-amber-300 border border-amber-500/40" : "bg-slate-800 text-slate-300 border border-slate-700"
                          }`}>
                            #{c.rank}
                          </span>
                          <div>
                            <h4 className="text-base font-bold text-white">{c.name || c.college}</h4>
                            <span className="text-xs text-slate-400">{c.city || "Medical Institution"}</span>
                          </div>
                        </div>
                        <span className="font-mono text-xs font-bold text-emerald-400">{c.movement || "ΓÇó 0"}</span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-slate-800/60">
                        <div className="p-2 rounded-xl bg-slate-950/60">
                          <div className="text-[10px] text-slate-400">Enrolled</div>
                          <div className="font-mono text-xs font-bold text-white mt-0.5">{c.activeStudents || c.participantsCount || 0}</div>
                        </div>
                        <div className="p-2 rounded-xl bg-slate-950/60">
                          <div className="text-[10px] text-slate-400">Avg Score</div>
                          <div className="font-mono text-xs font-bold text-amber-400 mt-0.5">{c.avgScore || 0}</div>
                        </div>
                        <div className="p-2 rounded-xl bg-slate-950/60">
                          <div className="text-[10px] text-slate-400">Accuracy</div>
                          <div className="font-mono text-xs font-bold text-emerald-400 mt-0.5">{c.avgAccuracy || "0%"}</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: BATCH RANKINGS ΓÇö Requirement 2 Mapping */}
          {activeTab === "batch" && (
            <div className="space-y-4">
              {!resultsPublished ? (
                <div className="p-8 rounded-2xl bg-gradient-to-b from-slate-900/80 to-slate-950 border border-slate-700/60 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-slate-800/60 border border-slate-700 flex items-center justify-center mx-auto">
                    <Layers className="w-7 h-7 text-amber-400" />
                  </div>
                  <h3 className="text-xl font-black text-white">MBBS Batch Standings</h3>
                  <p className="text-sm text-slate-400 max-w-md mx-auto">
                    Batch-wise rankings across 2026, 2025, 2024, and 2023 MBBS cohorts will be unlocked once official results are declared.
                  </p>
                  <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-slate-800 border border-slate-700 text-xs font-mono text-amber-300">
                    <Clock className="w-3.5 h-3.5" />
                    Awaiting admin result publication
                  </div>
                </div>
              ) : (
                <>
                  <div className="p-4 rounded-2xl bg-blue-950/30 border border-blue-500/30 text-xs text-blue-200 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      <strong>Official Batch Classification:</strong> 2026 Batch (Freshers), 2025 Batch (1st Year MBBS), 2024 Batch (2nd Year MBBS), and 2023 Batch (3rd Year MBBS).
                    </span>
                  </div>

                  {batchRankings.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center space-y-2">
                      <div className="text-4xl">≡ƒôÜ</div>
                      <h3 className="text-base font-bold text-white">No Batch Submissions Recorded</h3>
                      <p className="text-xs text-slate-400">MBBS cohort standings will calculate dynamically once verified pulse attempts are recorded.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {batchRankings.map((b) => (
                        <div
                          key={b.batch || b.batchName}
                          className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 hover:border-blue-500/40 transition-all flex flex-col justify-between space-y-4"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                              <span className={`w-8 h-8 rounded-xl font-mono text-sm font-black flex items-center justify-center ${
                                b.rank === 1 ? "bg-amber-500/20 text-amber-300 border border-amber-500/40" : "bg-slate-800 text-slate-300 border border-slate-700"
                              }`}>
                                #{b.rank}
                              </span>
                              <div>
                                <h4 className="text-base font-bold text-white">{b.batch || b.batchName}</h4>
                                <span className="text-xs text-blue-400 font-medium">{(b.enrolled || b.participantsCount || 0)} Doctors Enrolled</span>
                              </div>
                            </div>
                            <span className="px-2.5 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs font-mono font-bold">
                              {b.pulseCompletionRate || "100%"}
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-slate-800/60">
                            <div className="p-2 rounded-xl bg-slate-950/60">
                              <div className="text-[10px] text-slate-400">Total Score</div>
                              <div className="font-mono text-xs font-bold text-white mt-0.5">{(b.totalScore ?? 0).toLocaleString()}</div>
                            </div>
                            <div className="p-2 rounded-xl bg-slate-950/60">
                              <div className="text-[10px] text-slate-400">Avg Accuracy</div>
                              <div className="font-mono text-xs font-bold text-emerald-400 mt-0.5">{b.avgAccuracy || "ΓÇö"}</div>
                            </div>
                            <div className="p-2 rounded-xl bg-slate-950/60">
                              <div className="text-[10px] text-slate-400">Avg Score</div>
                              <div className="font-mono text-xs font-bold text-amber-400 mt-0.5 truncate">{(b.avgScore ?? 0).toLocaleString()}</div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 4: WEEKLY FORMAT */}
          {activeTab === "weekly" && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {[
                { week: 1, title: "Foundational Pulses", status: "Unlocked", progress: "7 / 7 Active" },
                { week: 2, title: "Clinical Diagnostics", status: "Locks until Oct 4", progress: "0 / 7 Pulses" },
                { week: 3, title: "Therapeutics & High-Yield", status: "Locks until Oct 11", progress: "0 / 7 Pulses" },
                { week: 4, title: "The Grand Championship Run", status: "Finale Week", progress: "0 / 9 Pulses" },
              ].map((w) => (
                <div
                  key={w.week}
                  className={`p-5 rounded-2xl border ${
                    w.week === 1 ? "bg-blue-950/30 border-blue-500/40" : "bg-slate-900/30 border-slate-800/60 opacity-70"
                  } space-y-3`}
                >
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-amber-400 font-bold">WEEK {w.week}</span>
                    <span className="text-slate-400">{w.status}</span>
                  </div>
                  <h4 className="text-base font-bold text-white">{w.title}</h4>
                  <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-gradient-to-r from-blue-500 to-emerald-400 h-full rounded-full"
                      style={{ width: w.week === 1 ? "100%" : "0%" }}
                    />
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
                    <span>Progress</span>
                    <span className="text-white font-bold">{w.progress}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 4. FOUNDER REWARDS & EXCLUSIVE MERCHANDISE */}
        <section className="space-y-8">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-400 uppercase tracking-widest">
              <Crown className="w-4 h-4 text-amber-400" />
              Physical & Digital Accolades
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-1">
              Season 1 Founder Rewards
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Rank 1 wins the physical Obsidian Championship Trophy. Rank 2 wins the Limited Edition Champion Hoodie.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* 1st Place Trophy Showcase */}
            <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-b from-amber-500/10 via-slate-900/80 to-slate-950 border border-amber-500/40 shadow-2xl space-y-6 relative overflow-hidden group">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-xs font-bold border border-amber-500/40 uppercase tracking-wider">
                  <Crown className="w-3.5 h-3.5" /> RANK 1 REWARD
                </span>
                <span className="text-xs font-mono text-amber-400 font-bold">Physical Craft</span>
              </div>

              <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-amber-500/20 shadow-inner flex items-center justify-center">
                <img
                  src={trophyImg}
                  alt="MedTrail Trophy"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = "/championship-trophy.jpg";
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-transparent to-transparent" />
                <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between">
                  <div>
                    <h3 className="text-lg font-black text-white">The Obsidian & Obsidian Championship Trophy</h3>
                    <p className="text-xs text-amber-300/80 font-mono">Trophy ID: MT-S1-001</p>
                  </div>
                  <span className="px-3 py-1 rounded-xl bg-amber-500 text-slate-950 text-xs font-black shadow-lg shadow-amber-500/30">
                    1 of 1
                  </span>
                </div>
              </div>

              <ul className="space-y-2 text-xs text-slate-300 leading-relaxed font-sans">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                  Hand-delivered custom engraved stone with the champion's name and college.
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                  Permanent Hall of Fame enshrining across all MedTrail platforms.
                </li>
              </ul>
            </div>

            {/* 2nd Place Hoodie Showcase */}
            <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-b from-blue-500/10 via-slate-900/80 to-slate-950 border border-blue-500/40 shadow-2xl space-y-6 relative overflow-hidden group">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-bold border border-blue-500/40 uppercase tracking-wider">
                  <Medal className="w-3.5 h-3.5" /> RANK 2 REWARD
                </span>
                <span className="text-xs font-mono text-blue-400 font-bold">Limited Edition</span>
              </div>

              <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-blue-500/20 shadow-inner flex items-center justify-center">
                <img
                  src={hoodieImg}
                  alt="MedTrail Champion Hoodie"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = "/championship-hoodie.jpg";
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-transparent to-transparent" />
                <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between">
                  <div>
                    <h3 className="text-lg font-black text-white">MedTrail Champion Founder Hoodie</h3>
                    <p className="text-xs text-blue-300/80 font-mono">Item ID: MT-H-S1-002</p>
                  </div>
                  <span className="px-3 py-1 rounded-xl bg-blue-600 text-white text-xs font-black shadow-lg shadow-blue-500/30">
                    Rank 2 Exclusive
                  </span>
                </div>
              </div>

              <ul className="space-y-2 text-xs text-slate-300 leading-relaxed font-sans">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />
                  Heavyweight 450 GSM French Terry cotton with gold embossed MedTrail emblem.
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />
                  Custom tailored sleeve embroidery with competitor's handle and rank.
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* 5. HALL OF FAME ΓÇö Requirement 1 */}
        <section className="rounded-3xl border border-amber-500/30 bg-gradient-to-r from-slate-950 via-[#10172A] to-slate-950 p-6 sm:p-10 space-y-6 shadow-2xl relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300 text-xl font-bold">
                ≡ƒÅå
              </div>
              <div>
                <span className="text-xs font-mono font-bold tracking-widest text-amber-400 uppercase">Permanent Archive</span>
                <h3 className="text-2xl font-black text-white">MedTrail Hall of Fame</h3>
              </div>
            </div>
            <span className="px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-xs font-mono font-bold text-amber-300">
              IMMUTABLE RECORD
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Persistent Supabase Hall of Fame Champions */}
            {(hallOfFameRecords.length > 0 ? hallOfFameRecords : [
              {
                id: hallOfFame.id,
                seasonId: hallOfFame.season_id,
                seasonTitle: hallOfFame.season_title,
                competitionName: "MedTrail Championship Season 1",
                achievement: hallOfFame.status,
                rank: 1,
                championName: hallOfFame.champion_name,
                college: hallOfFame.college,
                batch: hallOfFame.batch,
                trophyId: hallOfFame.trophy_id,
                winnerPhoto: hallOfFame.winner_photo,
                status: hallOfFame.status,
                finalScore: hallOfFame.final_score,
                accuracyPct: hallOfFame.accuracy_pct,
                streakDays: hallOfFame.streak_days,
                sessionsIncluded: [2, 3, 4],
                editionYear: 2026,
                isPublished: true,
                publishedAt: null,
                updatedAt: hallOfFame.updated_at,
              },
            ]).map((entry) => (
              <div
                key={entry.id}
                className="p-6 rounded-2xl bg-slate-900/80 border border-amber-500/40 space-y-4 relative overflow-hidden shadow-xl backdrop-blur-md"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-bold text-amber-400">
                    {entry.competitionName} &bull; {entry.seasonId} ({entry.editionYear})
                  </span>
                  <span className="px-2.5 py-1 rounded-full font-mono text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0">
                    Trophy: {entry.trophyId}
                  </span>
                </div>

                <div className="flex items-center gap-4">
                  {entry.winnerPhoto ? (
                    <img
                      src={entry.winnerPhoto}
                      alt={entry.championName}
                      className="w-16 h-16 rounded-2xl object-cover border-2 border-amber-500 shadow-lg shadow-amber-500/30"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-amber-500 via-yellow-400 to-amber-600 flex items-center justify-center text-slate-950 font-black text-xl shadow-lg shadow-amber-500/30">
                      {entry.championName.slice(0, 3).toUpperCase()}
                    </div>
                  )}
                  <div className="space-y-1">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-amber-400 font-bold">
                      Rank #{entry.rank} &bull; {entry.achievement}
                    </div>
                    <h4 className="text-xl font-black text-white">{entry.championName}</h4>
                    <div className="text-xs text-slate-300">
                      {entry.college}
                      {entry.batch ? ` · ${entry.batch}` : ""}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold">
                        <Crown className="w-3 h-3 text-amber-400" />
                        {entry.achievement}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-mono">
                        Sessions {entry.sessionsIncluded.join(", ")}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200/90 leading-relaxed">
                  <strong>Permanent Inscription:</strong> {entry.championName} ({entry.college || "Season 1 Champion"}) recorded as {entry.achievement} with {entry.finalScore.toLocaleString()} cumulative points across Sessions {entry.sessionsIncluded.join(", ")}.
                  {entry.publishedAt && (
                    <span className="block text-[11px] font-mono text-amber-300/80 mt-1">
                      Published: {new Date(entry.publishedAt).toLocaleString("en-IN")}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-center font-mono">
                  <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
                    <div className="text-[10px] text-slate-400 font-sans">Rank / Score</div>
                    <div className="font-bold text-xs text-amber-300 mt-0.5 truncate">
                      #{entry.rank} · {entry.finalScore.toLocaleString()} PTS
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
                    <div className="text-[10px] text-slate-400 font-sans">Season</div>
                    <div className="font-bold text-xs text-white mt-0.5">{entry.seasonId}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
                    <div className="text-[10px] text-slate-400 font-sans">Status</div>
                    <div className="font-bold text-[11px] text-emerald-300 mt-0.5 truncate">{entry.status}</div>
                  </div>
                </div>
              </div>
            ))}

            {/* Upcoming Season 2 Slot */}
            <div className="p-6 rounded-2xl bg-slate-900/40 border border-dashed border-slate-800 flex flex-col items-center justify-center text-center space-y-3">
              <span className="text-3xl">ΓÅ│</span>
              <h4 className="text-base font-bold text-slate-300">Season 2 ΓÇö Winter 2026</h4>
              <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
                The next sovereign champion will be permanently inscribed into the Hall of Fame upon the conclusion of Season 2.
              </p>
              <span className="px-3 py-1 rounded-full bg-slate-800/80 border border-slate-700 text-[11px] font-mono text-slate-400">
                Trophy ID: MT-S2-001 (Locked)
              </span>
            </div>
          </div>
        </section>

        {/* 6. RULES & FAIR PLAY SECTION */}
        <section className="rounded-3xl border border-slate-800 bg-slate-900/40 p-6 sm:p-10 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white">Official Championship Code & Rules</h3>
              <p className="text-xs text-slate-400">Policy Version: S1-v1.0 &bull; Ethical play & transparency guarantee</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {RULES.map((rule, idx) => (
              <div key={idx} className="p-5 rounded-2xl bg-slate-950/60 border border-slate-800/80 space-y-2">
                <h4 className="text-sm font-bold text-blue-200 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-blue-400" />
                  {rule.title}
                </h4>
                <p className="text-xs text-slate-400 leading-relaxed">{rule.content}</p>
              </div>
            ))}
          </div>
        </section>

      </main>

      {/* POPUP MODAL: Interactive Pulse Quiz */}
      {isQuizOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-xl rounded-3xl bg-slate-900 border border-blue-500/40 p-6 sm:p-8 space-y-6 shadow-2xl relative">
            <button
              onClick={() => setIsQuizOpen(false)}
              className="absolute top-5 right-5 p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            {!quizFinished ? (
              <div className="space-y-5">
                {/* Header: Slot + Real-Time 60s Pulse Countdown Timer + Points */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-blue-400 uppercase tracking-wider">
                        Daily Pulse Slot {currentQIndex + 1} of {todayQuestions.length}
                      </span>
                      {adminPulseStatus === "paused" && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          Paused
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Pulse Countdown Timer Pill */}
                      <div
                        className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-bold border transition-all duration-300 ${
                          timerSecondsLeft <= 10
                            ? "bg-rose-500/20 text-rose-300 border-rose-500/50 animate-pulse shadow-sm shadow-rose-500/30"
                            : timerSecondsLeft <= 20
                            ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                            : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                        }`}
                        title="Pulse Countdown Timer (60s Limit)"
                      >
                        <Clock
                          className={`w-3.5 h-3.5 ${
                            timerSecondsLeft <= 10
                              ? "text-rose-400 animate-pulse"
                              : timerSecondsLeft <= 20
                              ? "text-amber-400"
                              : "text-emerald-400"
                          }`}
                        />
                        <span>
                          {Math.floor(timerSecondsLeft / 60).toString().padStart(2, "0")}:{(timerSecondsLeft % 60).toString().padStart(2, "0")}
                        </span>
                      </div>

                      <span className="px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-amber-500/10 border border-amber-500/30 text-amber-300">
                        {todayQuestions[currentQIndex]?.points ?? todayQuestions[currentQIndex]?.xp ?? 50} Pts
                      </span>
                    </div>
                  </div>

                  {/* Visual Progress Bar */}
                  {(() => {
                    const currentQ = todayQuestions[currentQIndex];
                    const qDuration = currentQ?.time_limit_seconds || DEFAULT_PULSE_TIMER_SECONDS;
                    const pct = Math.max(0, Math.min(100, (timerSecondsLeft / qDuration) * 100));
                    return (
                      <div className="w-full space-y-1">
                        <div className="w-full h-1.5 bg-slate-800/80 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-1000 ease-linear rounded-full ${
                              timerSecondsLeft <= 10
                                ? "bg-gradient-to-r from-rose-600 to-red-500 animate-pulse"
                                : timerSecondsLeft <= 20
                                ? "bg-gradient-to-r from-amber-500 to-yellow-400"
                                : "bg-gradient-to-r from-cyan-500 to-emerald-400"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        {timerSecondsLeft <= 10 && !hasSubmittedAnswer && (
                          <div className="flex items-center justify-between text-[10px] font-mono text-rose-400 font-semibold px-0.5 animate-pulse">
                            <span>ΓÜí Final seconds!</span>
                            <span>Auto-submitting in {timerSecondsLeft}s</span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-mono font-bold text-slate-400 uppercase">
                    {todayQuestions[currentQIndex]?.subject || "Medical"} &bull; {todayQuestions[currentQIndex]?.category || "Pulse"}
                  </span>
                  <h3 className="text-lg font-bold text-white leading-relaxed">
                    {todayQuestions[currentQIndex]?.question || "Clinical vignette loading..."}
                  </h3>
                </div>

                {hasAttemptedToday && (
                  <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center gap-2.5 text-amber-300 text-xs font-medium">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 text-amber-400" />
                    <span>You have already submitted this Pulse.</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  {(todayQuestions[currentQIndex]?.options || []).map((opt, optIdx) => {
                    const isSelected = selectedOption === optIdx;

                    let btnClass = "border-slate-800 bg-slate-950/70 hover:border-blue-500/50 text-slate-200";
                    if (hasSubmittedAnswer && isSelected) {
                      btnClass = "border-blue-500 bg-blue-600/30 text-white font-semibold shadow-inner";
                    } else if (isSelected) {
                      btnClass = "border-blue-500 bg-blue-600/20 text-white font-semibold";
                    }

                    return (
                      <button
                        key={optIdx}
                        disabled={hasAttemptedToday || hasSubmittedAnswer}
                        onClick={() => handleSelectOption(optIdx)}
                        className={`w-full p-4 rounded-xl border text-left text-xs sm:text-sm font-medium transition flex items-center justify-between ${
                          hasAttemptedToday ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                        } ${btnClass}`}
                      >
                        <span>{opt}</span>
                        {hasSubmittedAnswer && isSelected && <CheckCircle2 className="w-4 h-4 text-blue-400" />}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2">
                  <button
                    disabled={hasAttemptedToday || selectedOption === null || hasSubmittedAnswer}
                    onClick={() => handleSubmitQuestion()}
                    className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs uppercase tracking-wider transition"
                  >
                    {hasAttemptedToday
                      ? "You have already submitted this Pulse"
                      : currentQIndex === todayQuestions.length - 1
                      ? "Submit Final Pulse"
                      : "Confirm Answer &rarr;"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-center space-y-6 py-4">
                <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-400">
                  <Trophy className="w-8 h-8" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-2xl font-black text-white">Today's Pulse Complete!</h3>
                  <p className="text-xs text-slate-400">
                    Attempt verified by server-side anti-tamper telemetry and recorded in Supabase.
                  </p>
                </div>

                {resultsPublished ? (
                  <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center font-mono">
                    <div>
                      <div className="text-[10px] text-slate-400 font-sans">Score</div>
                      <div className="text-lg font-bold text-amber-400 mt-0.5">+{quizResult?.score}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 font-sans">Accuracy</div>
                      <div className="text-lg font-bold text-emerald-400 mt-0.5">{quizResult?.accuracy}%</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 font-sans">XP Earned</div>
                      <div className="text-lg font-bold text-blue-400 mt-0.5">+{quizResult?.xp}</div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center space-y-2">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-800 text-amber-300 text-xs font-mono">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Results & Faculty Explanations Awaiting Release</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      To preserve championship integrity, official rankings, final scores, and detailed faculty solutions remain sealed until the administrator declares official results.
                    </p>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  {resultsPublished && (
                    <button
                      onClick={() => {
                        setIsQuizOpen(false);
                        setIsReviewModalOpen(true);
                      }}
                      className="flex-1 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs tracking-wider uppercase transition cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/30"
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>View Explanations</span>
                    </button>
                  )}
                  <button
                    onClick={() => setIsQuizOpen(false)}
                    className="flex-1 py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs tracking-wider uppercase transition cursor-pointer"
                  >
                    Return to Board
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* POPUP MODAL: Pulse Explanations & Results Review */}
      {isReviewModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-2xl rounded-3xl bg-slate-900 border border-emerald-500/40 p-6 sm:p-8 space-y-6 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setIsReviewModalOpen(false)}
              className="absolute top-5 right-5 p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">Today's Pulse &bull; Faculty Explanations</h3>
                <p className="text-xs text-slate-400">
                  Official clinical explanations authored by MedTrail Faculty &bull; Date: {publishedPulseSet?.pulse_date || getISTDateString()}
                </p>
              </div>
            </div>

            {/* Performance summary if student attempted */}
            {resultsPublished && (todayAttempt || quizResult) && (
              <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center font-mono">
                <div>
                  <div className="text-[10px] text-slate-400 font-sans">Score</div>
                  <div className="text-lg font-bold text-amber-400 mt-0.5">
                    +{todayAttempt?.score ?? quizResult?.score ?? 0} Pts
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-sans">Accuracy</div>
                  <div className="text-lg font-bold text-emerald-400 mt-0.5">
                    {todayAttempt?.accuracy ?? quizResult?.accuracy ?? 0}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-sans">XP Earned</div>
                  <div className="text-lg font-bold text-blue-400 mt-0.5">
                    +{todayAttempt?.xp_earned ?? quizResult?.xp ?? 0} XP
                  </div>
                </div>
              </div>
            )}

            {!resultsPublished ? (
              <div className="p-8 rounded-2xl bg-slate-950 border border-slate-800 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-800 flex items-center justify-center mx-auto text-amber-400">
                  <Clock className="w-6 h-6" />
                </div>
                <h4 className="text-base font-bold text-white">Faculty Solutions & Answer Keys Sealed</h4>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Detailed question solutions, faculty clinical rationales, and official answer keys will unlock
                  once official results are published by the admin in Result Control.
                </p>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-xs font-mono text-amber-300">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Awaiting Admin Result Publication</span>
                </div>
              </div>
            ) : (
              /* 5 Questions Review List */
              <div className="space-y-4">
              {todayQuestions.map((q, qIdx) => {
                const userChoice = userAnswers[qIdx] !== undefined ? userAnswers[qIdx] : null;
                const serverExpl = reviewExplanations[qIdx] || reviewExplanations[q.slot] || reviewExplanations[qIdx + 1];
                const resolvedCorrectIndex = serverExpl?.correctIndex !== undefined && serverExpl.correctIndex !== -1
                  ? serverExpl.correctIndex
                  : (typeof q.correctIndex === "number" ? q.correctIndex : -1);
                const isCorrect = userChoice !== null && userChoice !== -1 && resolvedCorrectIndex !== -1 && userChoice === resolvedCorrectIndex;
                const explanationText = serverExpl?.explanation || q.explanation || "";

                return (
                  <div
                    key={q.id || qIdx}
                    className="p-5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                          Q{qIdx + 1}
                        </span>
                        <span className="font-semibold text-blue-400">{q.subject}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-slate-400">+{q.xp} XP</span>
                        {userChoice !== null && (
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                              isCorrect
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                : userChoice === -1
                                ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                                : "bg-red-500/20 text-red-300 border border-red-500/30"
                            }`}
                          >
                            {isCorrect
                              ? `Correct (+${q.points || 50} Pts)`
                              : userChoice === -1
                              ? "Timed Out (0 Pts)"
                              : "Incorrect"}
                          </span>
                        )}
                      </div>
                    </div>

                    <h4 className="text-sm font-semibold text-white leading-relaxed">
                      {q.question}
                    </h4>

                    {/* Options Breakdown */}
                    <div className="space-y-1.5">
                      {q.options.map((opt, optIdx) => {
                        const optLetter = ["A", "B", "C", "D"][optIdx];
                        const isThisCorrect = resolvedCorrectIndex !== -1 && resolvedCorrectIndex === optIdx;
                        const isThisUserPick = userChoice !== -1 && userChoice === optIdx;

                        let style = "bg-slate-900/60 border-slate-800 text-slate-300";
                        if (isThisCorrect) {
                          style = "bg-emerald-950/40 border-emerald-500/60 text-emerald-200 font-semibold";
                        } else if (isThisUserPick && !isThisCorrect) {
                          style = "bg-red-950/40 border-red-500/50 text-red-300 line-through";
                        }

                        return (
                          <div
                            key={optIdx}
                            className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${style}`}
                          >
                            <span className="flex items-center gap-2">
                              <span className="font-mono font-bold text-slate-400">{optLetter}.</span>
                              <span>{opt}</span>
                            </span>
                            <span className="text-[10px] font-mono shrink-0">
                              {isThisCorrect && (
                                <span className="text-emerald-400 font-bold flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Correct
                                </span>
                              )}
                              {isThisUserPick && !isThisCorrect && (
                                <span className="text-red-400 font-bold">Your choice</span>
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Faculty Explanation */}
                    {explanationText ? (
                      <div className="p-3.5 rounded-xl bg-blue-950/30 border border-blue-500/30 space-y-1 text-xs text-blue-200">
                        <div className="font-bold flex items-center gap-1.5 text-blue-300 text-[11px] uppercase tracking-wide">
                          <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                          Faculty Explanation
                        </div>
                        <p className="leading-relaxed text-slate-300">{explanationText}</p>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            )}

            <div className="pt-2">
              <button
                onClick={() => setIsReviewModalOpen(false)}
                className="w-full py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs uppercase tracking-wider transition cursor-pointer"
              >
                Close Explanations
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POPUP MODAL: Founder Badges Album */}
      {isPassportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-2xl rounded-3xl bg-slate-900 border border-amber-500/30 p-6 sm:p-8 space-y-6 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setIsPassportOpen(false)}
              className="absolute top-5 right-5 p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300 font-bold">
                ≡ƒÅà
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">Season 1 Founder Badges</h3>
                <p className="text-xs text-slate-400">Rare passport accolades unlockable during Season 1</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {CHAMPIONSHIP_ALBUM_BADGES.map((b) => (
                <div key={b.id} className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-2xl">{b.icon}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-amber-500/10 text-amber-300 border border-amber-500/20">
                      {b.rarity}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-white">{b.title}</h4>
                  <p className="text-xs text-slate-400">{b.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* POPUP MODAL: Quick Register Modal */}
      {isRegisterOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-lg rounded-3xl bg-slate-900 border border-blue-500/30 p-6 sm:p-8 space-y-6 shadow-2xl relative">
            <button
              onClick={() => setIsRegisterOpen(false)}
              className="absolute top-5 right-5 p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="text-center space-y-1">
              <span className="text-xs font-mono font-bold text-amber-400 uppercase tracking-widest">Season 1 Portal</span>
              <h3 className="text-2xl font-black text-white">Season 1 Registration</h3>
              <p className="text-xs text-slate-400">Enter competitor details to be registered into Supabase</p>
            </div>

            <form onSubmit={handleRegisterSubmit} className="space-y-4 text-xs font-sans">
              <div className="space-y-1">
                <label className="text-slate-300 font-semibold">Full Name *</label>
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="e.g. Dr. Aayush Sharma"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-blue-500 transition"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-300 font-semibold">Medical College *</label>
                <CollegeSelect
                  value={regCollege}
                  selectedCollegeId={regCollegeId || undefined}
                  onChange={(collegeName, collegeId) => {
                    setRegCollege(collegeName);
                    setRegCollegeId(collegeId || null);
                  }}
                  required
                  placeholder="Search medical college or city..."
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-300 font-semibold">Batch (2023ΓÇô2026) *</label>
                <select
                  value={regBatch}
                  onChange={(e) => setRegBatch(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-blue-500 transition"
                >
                  <option value="2026 Batch ΓåÆ Freshers">2026 Batch ΓåÆ Freshers</option>
                  <option value="2025 Batch ΓåÆ 1st Year MBBS">2025 Batch ΓåÆ 1st Year MBBS</option>
                  <option value="2024 Batch ΓåÆ 2nd Year MBBS">2024 Batch ΓåÆ 2nd Year MBBS</option>
                  <option value="2023 Batch ΓåÆ 3rd Year MBBS">2023 Batch ΓåÆ 3rd Year MBBS</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-slate-300 font-semibold">Email *</label>
                <input
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="e.g. doctor@college.edu.in"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-blue-500 transition"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-300 font-semibold">Passport ID (optional)</label>
                <input
                  type="text"
                  value={regPassportId}
                  onChange={(e) => setRegPassportId(e.target.value)}
                  placeholder="e.g. MT-2026-XXXX (Optional)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-blue-500 transition"
                />
              </div>

              {liveOps?.registration_open === false ? (
                <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-center space-y-1">
                  <div className="flex items-center justify-center gap-1.5 text-rose-300 font-bold text-xs uppercase tracking-wider">
                    <Lock className="w-3.5 h-3.5 text-rose-400" />
                    <span>Registration Closed</span>
                  </div>
                  <p className="text-[10px] text-slate-400">
                    New sign-ups have been locked by administration.
                  </p>
                </div>
              ) : (
                <button
                  type="submit"
                  disabled={isSubmittingReg}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs uppercase tracking-wider transition cursor-pointer shadow-lg shadow-blue-600/30 disabled:opacity-50"
                >
                  {isSubmittingReg ? "Registering with Supabase..." : "Confirm Registration"}
                </button>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Edit Registration Details Dialog */}
      <EditRegistrationDialog
        isOpen={isEditDialogOpen}
        onClose={() => setIsEditDialogOpen(false)}
        currentCollege={regCollege}
        currentCollegeId={regCollegeId}
        currentBatch={regBatch}
        studentName={regName || user?.user_metadata?.full_name}
        studentEmail={user?.email || regEmail}
        onSuccess={(updated) => {
          setRegCollege(updated.college);
          setRegCollegeId(updated.collegeId || null);
          setRegBatch(updated.batch);
          loadLeaderboard();
        }}
      />

      {/* Grand Finale Format B — Isolated Rapid Fire Modal */}
      <FinaleRapidFireModal
        isOpen={isFinaleModalOpen}
        onClose={() => setIsFinaleModalOpen(false)}
        finaleCode={DEFAULT_FINALE_CODE}
        onCompleted={() => {
          Promise.all([
            getPublicFinaleStatus(DEFAULT_FINALE_CODE),
            getPublicFinaleLeaderboard(DEFAULT_FINALE_CODE),
            getPublicFinaleArchives(),
          ])
            .then(([statusRes, lbRes, archiveRes]) => {
              setFinalePublicState(statusRes);
              setFinaleLeaderboard(lbRes);
              setFinaleArchives(archiveRes);
            })
            .catch(() => {});
        }}
      />
    </div>
  );
}

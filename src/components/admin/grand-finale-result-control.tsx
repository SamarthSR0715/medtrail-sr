/**
 * grand-finale-result-control.tsx
 * Dedicated Super Admin Grand Finale Result Control Deck (Format B Cumulative Top 5 + Hall of Fame).
 *
 * Strictly isolated from Daily Pulse Result Control (result-control.tsx).
 * Publishes atomically via admin_publish_grand_finale_final_results_atomic().
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  CheckCircle2,
  Crown,
  FileCheck2,
  History,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  APPROVED_SEASON_1_FINAL_TOP_5,
  fetchFinaleFinalControlState,
  publishGrandFinaleFinalResultsAtomic,
  type GrandFinaleFinalControlState,
} from "@/lib/finale-service";

const REQUIRED_CONFIRM_PHRASE = "PUBLISH SEASON 1 FINAL RESULTS";

export function GrandFinaleResultControl() {
  const [state, setState] = useState<GrandFinaleFinalControlState | null>(null);
  const [loading, setLoading] = useState(true);
  const [validated, setValidated] = useState(false);
  const [validationMessages, setValidationMessages] = useState<string[]>([]);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [ackChecked, setAckChecked] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchFinaleFinalControlState();
      setState(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const rosterByName = useMemo(() => {
    const map = new Map<
      string,
      { seatNumber: number; studentName: string; college: string; batch: string; accountLinked: boolean }
    >();
    (state?.roster || []).forEach((r) => {
      map.set(r.studentName.trim().toLowerCase(), r);
    });
    return map;
  }, [state?.roster]);

  const previewRows = useMemo(() => {
    if (state?.isPublished && state.publication && state.publication.standings.length > 0) {
      return state.publication.standings;
    }
    return APPROVED_SEASON_1_FINAL_TOP_5.map((row) => {
      const matched = rosterByName.get(row.student_name.trim().toLowerCase());
      return {
        rank: row.rank,
        seatNumber: matched?.seatNumber ?? 0,
        studentName: matched?.studentName ?? row.student_name,
        college: matched?.college ?? "Verified Grand Finale Finalist",
        batch: matched?.batch ?? "2024 Batch → 2nd Year MBBS",
        totalScore: row.total_score,
        isWinner: row.rank === 1,
      };
    });
  }, [state, rosterByName]);

  const handleValidate = () => {
    const errors: string[] = [];

    if (!state?.success) {
      errors.push(
        state?.error ||
          "Database schema not yet ready. Run migration 20261128_grand_finale_final_publication_and_hof.sql in Supabase first."
      );
    }
    if (state?.isPublished) {
      errors.push("Season 1 Grand Finale Final Results are already published and permanently sealed.");
    }
    if ((state?.sessionsAudit || []).length < 3) {
      errors.push(
        `Expected archived Sessions 2, 3, and 4 in championship_finale_archives; found ${(state?.sessionsAudit || []).length}.`
      );
    }
    if (previewRows.length !== 5) {
      errors.push(`Expected 5 approved Top 5 finalists; found ${previewRows.length}.`);
    }
    for (let i = 0; i < previewRows.length; i++) {
      const r = previewRows[i];
      if (!r || r.rank !== i + 1) {
        errors.push(`Invalid rank sequence at position ${i + 1}.`);
      }
      if (!r?.seatNumber || r.seatNumber < 1 || r.seatNumber > 10) {
        errors.push(`Finalist "${r?.studentName || "Unknown"}" is not matched to an approved roster seat.`);
      }
    }
    const winner = previewRows[0];
    if (!winner || winner.studentName.toLowerCase() !== "vedant mural" || winner.totalScore !== 1900) {
      errors.push("Rank 1 winner check failed: expected Vedant mural with 1900 points.");
    }

    if (errors.length > 0) {
      setValidated(false);
      setValidationMessages(errors);
      toast.error(errors[0] || "Validation check failed.");
      return;
    }

    setValidated(true);
    setValidationMessages([
      "All 5 approved finalists matched to official 10-seat roster.",
      "Archived Sessions 2, 3, and 4 verified intact in championship_finale_archives.",
      "Rank 1 winner verified: Vedant mural (1,900 pts) — ready for atomic publication + Hall of Fame inscription.",
    ]);
    toast.success("All Grand Finale publication validations passed!");
  };

  const handlePublish = async () => {
    if (confirmPhrase.trim().toUpperCase() !== REQUIRED_CONFIRM_PHRASE) {
      toast.error(`Type "${REQUIRED_CONFIRM_PHRASE}" to confirm publication.`);
      return;
    }
    if (!ackChecked) {
      toast.error("Please check the permanent publication confirmation box.");
      return;
    }

    setPublishing(true);
    try {
      const res = await publishGrandFinaleFinalResultsAtomic({
        seasonId: "SEASON_1",
        standings: APPROVED_SEASON_1_FINAL_TOP_5,
        confirmation: confirmPhrase.trim(),
      });

      if (!res.success) {
        toast.error(res.error || "Failed to publish Grand Finale final results.");
        return;
      }

      toast.success(
        res.alreadyPublished
          ? `Already published earlier (${res.winnerName} crowned). No duplicate records created.`
          : `Season 1 Grand Finale Results PUBLISHED! Champion ${res.winnerName} enshrined in Hall of Fame.`
      );
      setShowConfirmModal(false);
      setConfirmPhrase("");
      setAckChecked(false);
      await loadState();
    } finally {
      setPublishing(false);
    }
  };

  const isPublished = Boolean(state?.isPublished);
  const pub = state?.publication;

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header Card */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-slate-900 via-[#12101a] to-slate-950 border border-amber-500/35 shadow-2xl space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 font-mono text-[11px] font-bold uppercase tracking-wider">
                <Trophy className="w-3.5 h-3.5" />
                Grand Finale Result Control
              </span>
              {isPublished ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono text-[11px] font-bold">
                  <Lock className="w-3 h-3" />
                  PUBLISHED &amp; SEALED
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/20 border border-blue-500/40 text-blue-300 font-mono text-[11px] font-bold">
                  <FileCheck2 className="w-3 h-3" />
                  READY FOR PUBLICATION PREVIEW
                </span>
              )}
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              MedTrail Championship Season 1 — Grand Finale
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
              Isolated Grand Finale cumulative publication deck (Sessions 2, 3, and 4). Atomically publishes the approved Top 5 standings and inscribes Rank #1 into the persistent Supabase Hall of Fame without affecting Daily Pulse Result Control.
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={loadState}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-50 self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-amber-400" : ""}`} />
            <span>Refresh DB State</span>
          </button>
        </div>

        {/* Publication Status Bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4 border-t border-slate-800/80">
          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Competition Scope</div>
            <div className="text-sm font-black text-white">Sessions 2, 3 &amp; 4 (3-Day Cumulative)</div>
            <div className="text-[11px] text-slate-400">
              {(state?.sessionsAudit || []).length} / 3 session archives verified in DB
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/70 border border-amber-500/30 space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400">Official Season 1 Winner</div>
            <div className="text-sm font-black text-white flex items-center gap-1.5">
              <Crown className="w-4 h-4 text-amber-400" />
              <span>{pub?.winnerName || "Vedant mural"}</span>
            </div>
            <div className="text-[11px] text-emerald-400 font-mono font-bold">
              {pub?.winnerScore ?? 1900} Total Points · Grand Finale Champion
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Publication Audit</div>
            {isPublished && pub ? (
              <>
                <div className="text-xs font-mono font-bold text-emerald-300 truncate">
                  By: {pub.publishedByEmail || "Super Admin"}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  {pub.publishedAt ? new Date(pub.publishedAt).toLocaleString("en-IN") : "Published"}
                </div>
              </>
            ) : (
              <>
                <div className="text-xs font-bold text-amber-300">Not Published Yet</div>
                <div className="text-[11px] text-slate-400">Validate &amp; confirm to seal standings</div>
              </>
            )}
          </div>
        </div>

        {!state?.success && state?.error && (
          <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-rose-100">Database RPC Notice</div>
              <div className="mt-0.5">{state.error}</div>
            </div>
          </div>
        )}
      </div>

      {/* Approved Top 5 Leaderboard Preview */}
      <div className="rounded-3xl bg-slate-900/70 border border-slate-800 overflow-hidden shadow-xl">
        <div className="px-6 py-4 bg-slate-950/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" />
              <span>Approved Final Cumulative Top 5 Leaderboard</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Official Super Admin-approved standings across Session 2, Session 3, and Session 4
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-[11px] font-mono font-bold text-amber-300">
            {isPublished ? "LIVE ON CHAMPIONSHIP PAGE" : "ADMIN PREVIEW"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400 font-mono uppercase text-[10px] border-b border-slate-800">
              <tr>
                <th className="py-3 px-4">Rank</th>
                <th className="py-3 px-4">Seat</th>
                <th className="py-3 px-4">Finalist</th>
                <th className="py-3 px-4">College &amp; Batch</th>
                <th className="py-3 px-4 text-right">Total Score</th>
                <th className="py-3 px-4 text-right">Designation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {previewRows.map((row) => (
                <tr
                  key={row.rank}
                  className={row.isWinner ? "bg-amber-500/10" : "hover:bg-slate-800/40 transition"}
                >
                  <td className="py-3.5 px-4 font-mono font-black text-amber-400">#{row.rank}</td>
                  <td className="py-3.5 px-4 font-mono text-slate-400">
                    {row.seatNumber > 0 ? `Seat #${row.seatNumber}` : "—"}
                  </td>
                  <td className="py-3.5 px-4 font-bold text-white flex items-center gap-2">
                    {row.isWinner && <Crown className="w-4 h-4 text-amber-400 shrink-0" />}
                    <span>{row.studentName}</span>
                  </td>
                  <td className="py-3.5 px-4 text-slate-300">
                    <div>{row.college}</div>
                    <div className="text-[10px] text-slate-500">{row.batch}</div>
                  </td>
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
                        TOP 5 FINALIST
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Validation & Atomic Publication Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 p-6 rounded-3xl bg-slate-900/70 border border-slate-800 space-y-4">
          <h3 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Publication Validation &amp; Atomic Release</span>
          </h3>

          {validationMessages.length > 0 && (
            <div
              className={`p-3.5 rounded-2xl border text-xs space-y-1 ${
                validated
                  ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-200"
                  : "bg-rose-500/10 border-rose-500/35 text-rose-200"
              }`}
            >
              {validationMessages.map((msg, i) => (
                <div key={i} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{msg}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={isPublished || loading}
              onClick={handleValidate}
              className="px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-bold uppercase tracking-wider transition cursor-pointer disabled:opacity-40 inline-flex items-center gap-2"
            >
              <FileCheck2 className="w-4 h-4 text-cyan-400" />
              <span>1. Validate Approved Results</span>
            </button>

            <button
              type="button"
              disabled={isPublished || !validated || publishing}
              onClick={() => setShowConfirmModal(true)}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-lg shadow-amber-500/25 disabled:opacity-40 inline-flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isPublished ? "Already Published (Immutable)" : "2. Publish Final Results & Hall of Fame"}</span>
            </button>
          </div>

          <p className="text-[11px] text-slate-400">
            Publication executes inside a single serialized PostgreSQL transaction, blocks duplicate Season 1 publications via unique constraints and immutability triggers, and keeps historical Sessions 2–4 archives intact.
          </p>
        </div>

        {/* Sessions Audit & Hall of Fame Sync Status */}
        <div className="lg:col-span-5 p-6 rounded-3xl bg-slate-900/70 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
            <History className="w-4 h-4 text-blue-400" />
            <span>Audit Trail (Sessions 2, 3, 4 &amp; Manual Corrections)</span>
          </h3>

          <div className="space-y-2 text-xs">
            {(state?.sessionsAudit || []).map((s) => (
              <div
                key={s.sessionNumber}
                className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between"
              >
                <div>
                  <span className="font-mono font-bold text-amber-400">Session #{s.sessionNumber}</span>
                  <div className="text-[10px] font-mono text-slate-500 truncate max-w-[200px]">{s.finaleCode}</div>
                </div>
                <span className="text-[11px] font-mono text-emerald-300">
                  {s.submissionCount} sub · {s.standingsCount} ranked
                </span>
              </div>
            ))}

            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px] text-slate-300 space-y-1">
              <div className="font-bold text-amber-300">Session 2 Approved Adjustments Recorded:</div>
              <div>• Siddhi Rote (#6): 800 pts · 90.00s</div>
              <div>• Athrva Yashwant (#8): 200 pts · 90.00s</div>
            </div>

            {state?.hallOfFame && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-200">
                <strong>Hall of Fame DB Synced:</strong> {state.hallOfFame.championName} ·{" "}
                {state.hallOfFame.achievement} ({state.hallOfFame.finalScore} pts)
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-amber-500/45 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="w-11 h-11 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                <Crown className="w-5 h-5" />
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xl font-black text-white">Confirm Final Publication</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                This permanently publishes the approved Season 1 Top 5 Grand Finale leaderboard (Rank #1 Winner: <strong className="text-amber-300">Vedant mural · 1,900 pts</strong>) and inscribes the winner into the persistent Supabase Hall of Fame.
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-mono text-amber-300">
                Type <strong>{REQUIRED_CONFIRM_PHRASE}</strong> to confirm:
              </label>
              <input
                type="text"
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                placeholder={REQUIRED_CONFIRM_PHRASE}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={ackChecked}
                onChange={(e) => setAckChecked(e.target.checked)}
                className="mt-0.5 rounded border-slate-700 bg-slate-950"
              />
              <span>
                I confirm these 5 official scores are final and irreversible once published.
              </span>
            </label>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="flex-1 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={publishing || confirmPhrase.trim().toUpperCase() !== REQUIRED_CONFIRM_PHRASE || !ackChecked}
                onClick={handlePublish}
                className="flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase cursor-pointer disabled:opacity-40"
              >
                {publishing ? "Publishing..." : "Publish Now"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


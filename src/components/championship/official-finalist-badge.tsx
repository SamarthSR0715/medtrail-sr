import { useId, useState } from "react";
import { Calendar, CheckCircle2, ShieldCheck, X } from "lucide-react";

export type BadgeVariant = "champion" | "finalist";

export interface DigitalBadgeData {
  id?: string;
  seasonId: string;
  badgeCode: string;
  variant: BadgeVariant;
  officialRank: number;
  qualificationSeat?: number | null;
  title: string;
  subtitle: string;
  competitionName: string;
  awardTitle?: string;
  achievementLabel: string;
  description: string;
  issuer: string;
  awardedAt: string | null;
  sourceReference?: string;
  recipientName?: string;
  recipientCollege?: string;
  recipientBatch?: string;
}

export function formatBadgeAwardDate(iso: string | null | undefined): string {
  if (!iso) return "Official Season 1 Publication";
  try {
    return new Date(iso).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export function ProfileAvatar({
  name,
  avatarUrl,
  isChampion = false,
  size = "md",
}: {
  name: string;
  avatarUrl?: string | null | undefined;
  isChampion?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const initials = (name || "MS")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("") || "MS";

  const sizeCls =
    size === "xl"
      ? "size-20 sm:size-24 text-2xl rounded-3xl"
      : size === "lg"
      ? "size-16 text-lg rounded-2xl"
      : size === "sm"
      ? "size-10 text-xs rounded-xl"
      : "size-12 text-sm rounded-2xl";

  const ringCls = isChampion
    ? "border-2 border-amber-400/80 shadow-lg shadow-amber-500/20"
    : "border border-slate-700/80";

  if (avatarUrl && avatarUrl.trim() && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeCls} ${ringCls} object-cover bg-slate-900 shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeCls} ${ringCls} shrink-0 flex items-center justify-center font-black tracking-tight ${
        isChampion
          ? "bg-gradient-to-br from-amber-300 via-amber-500 to-yellow-700 text-slate-950"
          : "bg-gradient-to-br from-slate-800 via-slate-900 to-black text-slate-200"
      }`}
      aria-label={name}
    >
      {initials}
    </div>
  );
}

/**
 * Custom heirloom-grade SVG Digital Achievement Badge for MedTrail Championship Season 1.
 * Two distinct visual editions:
 *  - 'champion' (Rank 1): Obsidian core with burnished imperial gold shield, trophy & crown motif.
 *  - 'finalist' (Ranks 2-10): Obsidian core with brushed metallic silver crest, subtle gold accents, & laurel wreath.
 */
export function OfficialFinalistBadge({
  variant = "finalist",
  officialRank,
  size = "md",
  className = "",
}: {
  variant?: BadgeVariant;
  officialRank: number;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const isChampion = variant === "champion" || officialRank === 1;

  const pxSize =
    size === "xs"
      ? 56
      : size === "sm"
      ? 88
      : size === "lg"
      ? 220
      : 148;

  const rimGradId = `rim_${uid}`;
  const obsidianGradId = `obs_${uid}`;
  const innerGlowId = `glow_${uid}`;
  const metalTextGradId = `txt_${uid}`;
  const topArcId = `arcTop_${uid}`;
  const botArcId = `arcBot_${uid}`;

  const rankLabel = `RANK #${officialRank}`;

  return (
    <svg
      width={pxSize}
      height={pxSize}
      viewBox="0 0 240 240"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={`MedTrail Championship Season 1 Top 10 Finalist Badge — ${rankLabel}`}
      className={`select-none drop-shadow-[0_12px_28px_rgba(0,0,0,0.65)] ${className}`}
    >
      <defs>
        {/* Outer metallic bevel */}
        <linearGradient id={rimGradId} x1="20" y1="15" x2="220" y2="225" gradientUnits="userSpaceOnUse">
          {isChampion ? (
            <>
              <stop offset="0%" stopColor="#FFF0B8" />
              <stop offset="28%" stopColor="#D4AF37" />
              <stop offset="55%" stopColor="#946818" />
              <stop offset="82%" stopColor="#F5D06F" />
              <stop offset="100%" stopColor="#855A10" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#F8FAFC" />
              <stop offset="26%" stopColor="#CBD5E1" />
              <stop offset="55%" stopColor="#64748B" />
              <stop offset="82%" stopColor="#E2E8F0" />
              <stop offset="100%" stopColor="#475569" />
            </>
          )}
        </linearGradient>

        {/* Obsidian charcoal core */}
        <radialGradient id={obsidianGradId} cx="50%" cy="35%" r="68%">
          <stop offset="0%" stopColor={isChampion ? "#1E1912" : "#1B2028"} />
          <stop offset="55%" stopColor="#0C0F14" />
          <stop offset="100%" stopColor="#050608" />
        </radialGradient>

        {/* Subtle metallic aura */}
        <radialGradient id={innerGlowId} cx="50%" cy="42%" r="48%">
          <stop
            offset="0%"
            stopColor={isChampion ? "#D4AF37" : "#94A3B8"}
            stopOpacity={isChampion ? "0.26" : "0.16"}
          />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>

        {/* Text metallic gradient */}
        <linearGradient id={metalTextGradId} x1="0" y1="0" x2="0" y2="1">
          {isChampion ? (
            <>
              <stop offset="0%" stopColor="#FFF4C7" />
              <stop offset="55%" stopColor="#E5B94C" />
              <stop offset="100%" stopColor="#B8862D" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="55%" stopColor="#CBD5E1" />
              <stop offset="100%" stopColor="#94A3B8" />
            </>
          )}
        </linearGradient>

        <path id={topArcId} d="M 42 120 A 78 78 0 0 1 198 120" />
        <path id={botArcId} d="M 42 124 A 78 78 0 0 0 198 124" />
      </defs>

      {/* Subtle corner shield ears for architectural silhouette */}
      <path
        d="M120 8 L142 18 L175 18 L194 42 L218 62 L218 96 L230 120 L218 144 L218 178 L194 198 L175 222 L142 222 L120 232 L98 222 L65 222 L46 198 L22 178 L22 144 L10 120 L22 96 L22 62 L46 42 L65 18 L98 18 Z"
        fill="#080A0E"
        stroke={`url(#${rimGradId})`}
        strokeWidth="2.2"
        strokeOpacity="0.85"
      />

      {/* Main Medallion Ring */}
      <circle cx="120" cy="120" r="99" fill={`url(#${rimGradId})`} />
      <circle cx="120" cy="120" r="94" fill={`url(#${obsidianGradId})`} />
      <circle cx="120" cy="120" r="94" fill={`url(#${innerGlowId})`} />

      {/* Precision hairline rings */}
      <circle
        cx="120"
        cy="120"
        r="88"
        stroke={isChampion ? "#D4AF37" : "#94A3B8"}
        strokeOpacity="0.45"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      <circle
        cx="120"
        cy="120"
        r="64"
        stroke={isChampion ? "#D4AF37" : "#D4AF37"}
        strokeOpacity={isChampion ? "0.55" : "0.35"}
        strokeWidth="1.2"
      />

      {/* Curved Perimeter Typography */}
      <text
        fill={isChampion ? "#F5D06F" : "#E2E8F0"}
        fontSize="9.2"
        fontWeight="800"
        letterSpacing="2.4"
        fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
      >
        <textPath href={`#${topArcId}`} startOffset="50%" textAnchor="middle">
          MEDTRAIL CHAMPIONSHIP
        </textPath>
      </text>

      <text
        fill={isChampion ? "#E5B94C" : "#D4AF37"}
        fontSize="8.5"
        fontWeight="800"
        letterSpacing="2.6"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
      >
        <textPath href={`#${botArcId}`} startOffset="50%" textAnchor="middle">
          {isChampion ? "SEASON 1 CHAMPION" : "MEDTRAILSR VERIFIED"}
        </textPath>
      </text>

      {/* Left & Right Laurel Wreath Branches */}
      <g stroke={isChampion ? "#F5D06F" : "#CBD5E1"} strokeWidth="1.5" strokeLinecap="round" opacity="0.92">
        {/* Left stem */}
        <path d="M84 152 C68 138 64 112 75 88" fill="none" />
        <path d="M76 144 C70 140 67 134 72 130 C77 134 79 139 76 144 Z" fill={isChampion ? "#D4AF37" : "#94A3B8"} />
        <path d="M70 130 C64 125 62 118 68 115 C73 119 74 125 70 130 Z" fill={isChampion ? "#D4AF37" : "#94A3B8"} />
        <path d="M68 114 C63 108 63 101 69 99 C73 104 73 110 68 114 Z" fill={isChampion ? "#D4AF37" : "#94A3B8"} />
        <path d="M72 99 C69 92 71 86 76 86 C79 91 77 96 72 99 Z" fill={isChampion ? "#D4AF37" : "#94A3B8"} />

        {/* Right stem */}
        <path d="M156 152 C172 138 176 112 165 88" fill="none" />
        <path d="M164 144 C170 140 173 134 168 130 C163 134 161 139 164 144 Z" fill={isChampion ? "#D4AF37" : "#94A3B8"} />
        <path d="M170 130 C176 125 178 118 172 115 C167 119 166 125 170 130 Z" fill={isChampion ? "#D4AF37" : "#94A3B8"} />
        <path d="M172 114 C177 108 177 101 171 99 C167 104 167 110 172 114 Z" fill={isChampion ? "#D4AF37" : "#94A3B8"} />
        <path d="M168 99 C171 92 169 86 164 86 C161 91 163 96 168 99 Z" fill={isChampion ? "#D4AF37" : "#94A3B8"} />
      </g>

      {/* Central Championship Emblem: Crown + Trophy (Rank 1) or Laurel Shield Crest (Ranks 2-10) */}
      {isChampion ? (
        <g transform="translate(120, 92)">
          {/* Champion Crown above Trophy */}
          <path
            d="M-16 -22 L-10 -12 L0 -26 L10 -12 L16 -22 L14 -8 L-14 -8 Z"
            fill="#F5D06F"
            stroke="#FFF4C7"
            strokeWidth="0.9"
          />
          {/* Engraved Trophy Chalice */}
          <path
            d="M-15 -4 H15 V7 C15 16 8 22 0 24 C-8 22 -15 16 -15 7 V-4 Z"
            fill={`url(#${rimGradId})`}
            stroke="#FFF4C7"
            strokeWidth="1"
          />
          {/* Trophy Handles */}
          <path d="M-15 -1 H-21 C-23 7 -19 13 -13 13" stroke="#F5D06F" strokeWidth="2.2" fill="none" />
          <path d="M15 -1 H21 C23 7 19 13 13 13" stroke="#F5D06F" strokeWidth="2.2" fill="none" />
          {/* Pedestal */}
          <path d="M-4 24 H4 L6 31 H-6 Z" fill="#D4AF37" />
          <rect x="-12" y="31" width="24" height="5" rx="2" fill="#F5D06F" />
        </g>
      ) : (
        <g transform="translate(120, 94)">
          {/* Architectural Shield Crest */}
          <path
            d="M0 -24 L20 -16 V4 C20 18 11 27 0 33 C-11 27 -20 18 -20 4 V-16 L0 -24 Z"
            fill="#11161E"
            stroke={`url(#${rimGradId})`}
            strokeWidth="2.2"
          />
          <path
            d="M0 -18 L14 -12 V3 C14 14 7 21 0 26 C-7 21 -14 14 -14 3 V-12 L0 -18 Z"
            fill="none"
            stroke="#D4AF37"
            strokeOpacity="0.65"
            strokeWidth="1"
          />
          {/* Central Caduceus/Star Medallion Mark */}
          <path
            d="M0 -9 L3 -2 L10 -2 L4.5 2.5 L6.5 9.5 L0 5.5 L-6.5 9.5 L-4.5 2.5 L-10 -2 L-3 -2 Z"
            fill="#E2E8F0"
          />
          <text
            x="0"
            y="20"
            textAnchor="middle"
            fill="#D4AF37"
            fontSize="6.5"
            fontWeight="800"
            letterSpacing="1"
            fontFamily="ui-monospace, monospace"
          >
            MT
          </text>
        </g>
      )}

      {/* Center Label: SEASON 1 */}
      <text
        x="120"
        y="141"
        textAnchor="middle"
        fill={isChampion ? "#D4AF37" : "#D4AF37"}
        fontSize="8"
        fontWeight="800"
        letterSpacing="2.4"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
      >
        SEASON 1
      </text>

      {/* Ribbon Banner for TOP 10 FINALIST */}
      <rect
        x="48"
        y="147"
        width="144"
        height="22"
        rx="6"
        fill="#080A0E"
        stroke={`url(#${rimGradId})`}
        strokeWidth="1.6"
      />
      <text
        x="120"
        y="161.5"
        textAnchor="middle"
        fill={`url(#${metalTextGradId})`}
        fontSize="10.2"
        fontWeight="900"
        letterSpacing="1.35"
        fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
      >
        TOP 10 FINALIST
      </text>

      {/* Official Rank Plate */}
      <rect
        x="82"
        y="174"
        width="76"
        height="17"
        rx="8.5"
        fill={isChampion ? "#D4AF37" : "#1E293B"}
        stroke={isChampion ? "#FFF0B8" : "#94A3B8"}
        strokeWidth="1"
      />
      <text
        x="120"
        y="185.5"
        textAnchor="middle"
        fill={isChampion ? "#090A0D" : "#F8FAFC"}
        fontSize="9"
        fontWeight="900"
        letterSpacing="1.2"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
      >
        {rankLabel}
      </text>
    </svg>
  );
}

/**
 * Interactive Modal presenting full verified official badge metadata.
 */
export function BadgeDetailModal({
  badge,
  onClose,
}: {
  badge: DigitalBadgeData | null;
  onClose: () => void;
}) {
  if (!badge) return null;

  const isChampion = badge.variant === "champion" || badge.officialRank === 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-lg rounded-3xl border p-6 sm:p-8 shadow-2xl relative overflow-hidden ${
          isChampion
            ? "bg-gradient-to-b from-[#17130B] via-[#0B0D12] to-[#06070A] border-amber-500/50"
            : "bg-gradient-to-b from-[#111622] via-[#0A0D14] to-[#06070A] border-slate-700/80"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close badge details"
          className="absolute top-5 right-5 p-2 rounded-xl bg-slate-900/90 border border-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col items-center text-center space-y-5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/90 border border-slate-700/80 text-[11px] font-mono font-bold uppercase tracking-widest text-amber-300">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            Verified Official Digital Credential
          </div>

          <div className="py-1">
            <OfficialFinalistBadge
              variant={badge.variant}
              officialRank={badge.officialRank}
              size="lg"
            />
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-mono uppercase tracking-[0.2em] text-amber-400 font-bold">
              {badge.competitionName}
            </div>
            <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              {isChampion ? "Season 1 Champion" : "Season 1 Finalist"}
            </h3>
            <p className="text-xs font-mono text-slate-300">
              Official Rank: <span className="text-amber-300 font-bold">Rank #{badge.officialRank}</span>
              {badge.recipientName ? ` · ${badge.recipientName}` : ""}
            </p>
          </div>

          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-md">
            {badge.description}
          </p>

          <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3 text-left pt-2">
            <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800/90">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Designation
              </div>
              <div className="text-xs font-bold text-white mt-0.5">
                {badge.achievementLabel}
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800/90">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Issuer
              </div>
              <div className="text-xs font-bold text-emerald-300 mt-0.5 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                {badge.issuer || "MedTrailSR"}
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800/90">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Award Date
              </div>
              <div className="text-xs font-semibold text-slate-200 mt-0.5 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-400" />
                {formatBadgeAwardDate(badge.awardedAt)}
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800/90">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Credential Code
              </div>
              <div className="text-xs font-mono font-bold text-amber-300 mt-0.5 truncate">
                {badge.badgeCode} · #{badge.officialRank}
              </div>
            </div>
          </div>

          {badge.recipientCollege && (
            <div className="w-full p-3 rounded-xl bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400">
              {badge.recipientCollege}
              {badge.recipientBatch ? ` · ${badge.recipientBatch}` : ""}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { FastForward, Film, Volume2, VolumeX } from 'lucide-react';
import { IntroMode } from './DB5Viewport';

interface BondTitleSequenceProps {
  introMode: IntroMode;
  introReplayNonce?: number;
  loading: boolean;
  loadProgress: number;
  preludeActive: boolean;
  isPlayingAudio: boolean;
  onToggleAudio: () => void;
  onSelectIntroMode?: (mode: IntroMode) => void;
  onPreludeComplete?: () => void;
  onNearingEnd?: () => void;
  onComplete: () => void;
}

type SequenceAct = 1 | 2 | 3 | 4;
type SpyscapePhase =
  | 'build'
  | 'title'
  | 'snap_plum'
  | 'cadet_blue'
  | 'swap_colors'
  | 'amber_rust'
  | 'plum_cadet'
  | 'sea_taupe'
  | 'extinguish'
  | 'exit';

const INTRO_OPTIONS: Array<{ id: IntroMode; short: string; desc: string }> = [
  { id: 'explode', short: 'A · EXPLODE', desc: 'Live 3D Side Profile & Exploded Sweep' },
  { id: 'hero', short: 'B · HERO', desc: 'Live 3D Front Grille → Wing Guns & Turntable' },
  { id: 'xray', short: 'C · X-RAY', desc: 'Live 3D Full X-Ray → Materialize' },
  { id: 'classic', short: 'D · 1964', desc: 'Classic Binder / Brownjohn / Kleinman' },
];

// Exact 007 × SPYSCAPE / 1962 Dr. No archival palette
const SPYSCAPE_COLORS = {
  black: '#000000',
  taupe: '#a29f8d',
  rustRed: '#832515',
  plum: '#774074',
  seaGreen: '#509279',
  cadetBlue: '#5396a5',
  progressRed: '#df381c',
} as const;

// The 7 small dots that survive the 60% Dr. No snap into the two asymmetric accent clusters
const TOP_RIGHT_CLUSTER = new Set([5, 6, 11, 12]);
const BOTTOM_L_CLUSTER = new Set([19, 20, 23]);
const UPPER_DOT_IDS = Array.from({ length: 18 }, (_, i) => i + 1); // Rows 1–3 (1..18)
const ROW4_DOT_IDS = [19, 20, 21, 22];
const ROW5_DOT_IDS = [23, 24, 25, 26];

const DR_NO_CHOREOGRAPHY = [
  { cx: '18%', cy: '32%', size: 84, color: '#D4AF37', delay: '0.05s', dur: '1.15s' },
  { cx: '34%', cy: '62%', size: 112, color: '#C42B2B', delay: '0.18s', dur: '1.20s' },
  { cx: '52%', cy: '26%', size: 68, color: '#38BDF8', delay: '0.30s', dur: '1.10s' },
  { cx: '66%', cy: '64%', size: 96, color: '#F4F1EA', delay: '0.12s', dur: '1.25s' },
  { cx: '80%', cy: '34%', size: 104, color: '#D4AF37', delay: '0.26s', dur: '1.15s' },
  { cx: '26%', cy: '48%', size: 58, color: '#10B981', delay: '0.42s', dur: '1.05s' },
  { cx: '72%', cy: '48%', size: 64, color: '#C42B2B', delay: '0.36s', dur: '1.10s' },
  { cx: '48%', cy: '52%', size: 124, color: '#D4AF37', delay: '0.48s', dur: '1.25s' },
];

export const BondTitleSequence: React.FC<BondTitleSequenceProps> = ({
  introMode,
  introReplayNonce = 0,
  loading,
  loadProgress,
  preludeActive,
  isPlayingAudio,
  onToggleAudio,
  onSelectIntroMode,
  onPreludeComplete,
  onNearingEnd,
  onComplete,
}) => {
  const [act, setAct] = useState<SequenceAct>(1);
  const [spyPhase, setSpyPhase] = useState<SpyscapePhase>('build');
  const [minPreludeElapsed, setMinPreludeElapsed] = useState(false);
  const [preludeMounted, setPreludeMounted] = useState(preludeActive);
  const [titleRevealed, setTitleRevealed] = useState(false);
  const [minSequenceElapsed, setMinSequenceElapsed] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);

  const onCompleteRef = useRef(onComplete);
  const onPreludeCompleteRef = useRef(onPreludeComplete);
  const onNearingEndRef = useRef(onNearingEnd);
  onCompleteRef.current = onComplete;
  onPreludeCompleteRef.current = onPreludeComplete;
  onNearingEndRef.current = onNearingEnd;

  // Reset sequence & 007 × SPYSCAPE sequential dot timeline ONLY when introMode or replay nonce changes
  useEffect(() => {
    setAct(1);
    setSpyPhase('build');
    setMinPreludeElapsed(false);
    setPreludeMounted(preludeActive);
    setTitleRevealed(false);
    setMinSequenceElapsed(false);
    setFadingOut(false);

    if (introMode === 'classic') {
      const t2 = window.setTimeout(() => setAct(2), 1450);
      const t3 = window.setTimeout(() => setAct(3), 2750);
      const tReady = window.setTimeout(() => setMinSequenceElapsed(true), 3650);
      return () => {
        window.clearTimeout(t2);
        window.clearTimeout(t3);
        window.clearTimeout(tReady);
      };
    }

    if (preludeActive) {
      // Exact choreographed timeline mirroring 007-spyscape.webflow.io/#007 (0% -> 84%)
      // 0.00s–1.95s: Sequential L->R, row-by-row reveal of dots 1..18 (taupe) & 19..26 (rust red) alongside .big-dot
      // 1.95s: Display headline racks into focus (blur(20px) -> 0) over rows 2–3
      // 2.60s: 19 dots snap off; Top-Right 2×2 turns Plum (#774074), Bottom-Center L-trio turns Sea Green (#509279)
      // 3.30s: Body dossier copy enters; both clusters interpolate to Cadet Blue (#5396a5)
      // 4.65s: Color Swap — Top-Right 2×2 -> Sea Green (#509279), Bottom-Center L-trio -> Plum (#774074)
      // 6.00s: Amber/Rust beat — Top-Right -> Taupe (#a29f8d), Bottom-Center -> Rust Red (#832515)
      // 7.35s: Plum/Cadet beat — Top-Right -> Plum (#774074), Bottom-Center -> Cadet Blue (#5396a5)
      // 8.55s: Sea/Taupe beat — Top-Right -> Cadet Blue (#5396a5), Bottom-Center -> Sea Green (#509279)
      // 9.50s: (~6.2s reading window after paragraph enters) Eligible to extinguish dots & transition into live 3D Intro A
      const tTitle = window.setTimeout(() => setSpyPhase('title'), 1950);
      const tSnap = window.setTimeout(() => setSpyPhase('snap_plum'), 2600);
      const tCadet = window.setTimeout(() => setSpyPhase('cadet_blue'), 3300);
      const tSwap = window.setTimeout(() => setSpyPhase('swap_colors'), 4650);
      const tAmber = window.setTimeout(() => setSpyPhase('amber_rust'), 6000);
      const tPlumCadet = window.setTimeout(() => setSpyPhase('plum_cadet'), 7350);
      const tSeaTaupe = window.setTimeout(() => setSpyPhase('sea_taupe'), 8550);
      const tReady = window.setTimeout(() => setMinPreludeElapsed(true), 9500);
      return () => {
        window.clearTimeout(tTitle);
        window.clearTimeout(tSnap);
        window.clearTimeout(tCadet);
        window.clearTimeout(tSwap);
        window.clearTimeout(tAmber);
        window.clearTimeout(tPlumCadet);
        window.clearTimeout(tSeaTaupe);
        window.clearTimeout(tReady);
      };
    }

    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [introMode, introReplayNonce]);

  // Synchronized Handoff Gate: once BOTH model/shaders are 100% loaded AND the color swap completes,
  // extinguish .big-dot + morph the 7 surviving dots to #000000, then lift upward (-4vh) & fade into the live 3D DB5!
  useEffect(() => {
    if (introMode === 'classic' || !preludeActive) return;
    if (!loading && minPreludeElapsed && spyPhase !== 'extinguish' && spyPhase !== 'exit') {
      setSpyPhase('extinguish');
    }
  }, [introMode, preludeActive, loading, minPreludeElapsed, spyPhase]);

  // Keep the extinguish -> exit timer in its own effect so changing spyPhase to 'extinguish' never cancels it
  useEffect(() => {
    if (spyPhase !== 'extinguish') return;
    const tExit = window.setTimeout(() => {
      setSpyPhase('exit');
      onPreludeCompleteRef.current?.();
    }, 620);
    return () => window.clearTimeout(tExit);
  }, [spyPhase]);

  // Unmount prelude curtain cleanly after the 650ms upward lift & fade finishes
  useEffect(() => {
    if (spyPhase !== 'exit') return;
    const tHide = window.setTimeout(() => {
      setPreludeMounted(false);
    }, 680);
    return () => window.clearTimeout(tHide);
  }, [spyPhase]);

  // For Live 3D Intros, start the 3D title reveal and sequence duration timer ONLY AFTER loading & prelude finish
  useEffect(() => {
    if (introMode === 'classic' || loading || preludeActive) return;
    const duration = introMode === 'hero' ? 6400 : introMode === 'explode' ? 5400 : 4600;
    const tReveal = window.setTimeout(() => setTitleRevealed(true), 120);
    const tReady = window.setTimeout(() => setMinSequenceElapsed(true), duration);
    return () => {
      window.clearTimeout(tReveal);
      window.clearTimeout(tReady);
    };
  }, [introMode, introReplayNonce, loading, preludeActive]);

  useEffect(() => {
    if (!loading && !preludeActive && minSequenceElapsed && !fadingOut) {
      setFadingOut(true);
      if (introMode === 'classic') setAct(4);
    }
  }, [loading, preludeActive, minSequenceElapsed, fadingOut, introMode]);

  useEffect(() => {
    if (!fadingOut) return;
    const tDone = window.setTimeout(() => {
      onCompleteRef.current();
    }, 550);
    return () => window.clearTimeout(tDone);
  }, [fadingOut]);

  const handleSkip = () => {
    if (loading) return;
    // During the dot prelude, clicking ENTER STUDIO launches the 3D Intro A exploding transition immediately
    // instead of killing showTitles before the 3D sweep can run.
    if (preludeActive) {
      setSpyPhase('exit');
      onPreludeCompleteRef.current?.();
      return;
    }
    setFadingOut(true);
    if (introMode === 'classic') setAct(4);
  };

  if (introMode !== 'classic') {
    const stageLabel = loading
      ? loadProgress >= 92
        ? 'CALIBRATING STUDIO SHADERS'
        : loadProgress >= 72
          ? 'ASSEMBLING Q-BRANCH RIGS'
          : 'STREAMING COACHWORK'
      : '35MM OPTICAL PRINT READY';

    const snapped =
      spyPhase === 'snap_plum' ||
      spyPhase === 'cadet_blue' ||
      spyPhase === 'swap_colors' ||
      spyPhase === 'amber_rust' ||
      spyPhase === 'plum_cadet' ||
      spyPhase === 'sea_taupe' ||
      spyPhase === 'extinguish' ||
      spyPhase === 'exit';

    const showHeadline = spyPhase !== 'build';
    const showBodyCopy =
      spyPhase === 'cadet_blue' ||
      spyPhase === 'swap_colors' ||
      spyPhase === 'amber_rust' ||
      spyPhase === 'plum_cadet' ||
      spyPhase === 'sea_taupe' ||
      spyPhase === 'extinguish' ||
      spyPhase === 'exit';

    const getDotColor = (dotNum: number): string => {
      if (spyPhase === 'extinguish' || spyPhase === 'exit') {
        return SPYSCAPE_COLORS.black;
      }
      if (TOP_RIGHT_CLUSTER.has(dotNum)) {
        if (spyPhase === 'snap_plum') return SPYSCAPE_COLORS.plum;
        if (spyPhase === 'cadet_blue') return SPYSCAPE_COLORS.cadetBlue;
        if (spyPhase === 'swap_colors') return SPYSCAPE_COLORS.seaGreen;
        if (spyPhase === 'amber_rust') return SPYSCAPE_COLORS.taupe;
        if (spyPhase === 'plum_cadet') return SPYSCAPE_COLORS.plum;
        if (spyPhase === 'sea_taupe') return SPYSCAPE_COLORS.cadetBlue;
        return SPYSCAPE_COLORS.taupe;
      }
      if (BOTTOM_L_CLUSTER.has(dotNum)) {
        if (spyPhase === 'snap_plum') return SPYSCAPE_COLORS.seaGreen;
        if (spyPhase === 'cadet_blue') return SPYSCAPE_COLORS.cadetBlue;
        if (spyPhase === 'swap_colors') return SPYSCAPE_COLORS.plum;
        if (spyPhase === 'amber_rust') return SPYSCAPE_COLORS.rustRed;
        if (spyPhase === 'plum_cadet') return SPYSCAPE_COLORS.cadetBlue;
        if (spyPhase === 'sea_taupe') return SPYSCAPE_COLORS.seaGreen;
        return SPYSCAPE_COLORS.rustRed;
      }
      return dotNum <= 18 ? SPYSCAPE_COLORS.taupe : SPYSCAPE_COLORS.rustRed;
    };

    const renderSpyDot = (dotNum: number) => {
      const survivesSnap = TOP_RIGHT_CLUSTER.has(dotNum) || BOTTOM_L_CLUSTER.has(dotNum);
      const hiddenAfterSnap = snapped && !survivesSnap;
      const delaySec = dotNum === 1 ? 0 : (dotNum - 1) * 0.072;
      const colorRippleDelay =
        snapped && survivesSnap && spyPhase !== 'extinguish' && spyPhase !== 'exit'
          ? `${(dotNum % 4) * 75}ms`
          : '0ms';

      return (
        <div
          key={dotNum}
          className="spyscape-dot"
          style={{
            backgroundColor: getDotColor(dotNum),
            transitionDelay: `${colorRippleDelay}, 0ms`,
            opacity: hiddenAfterSnap ? 0 : undefined,
            animation:
              dotNum === 1 || hiddenAfterSnap
                ? undefined
                : `spyscape-dot-in 0.11s linear ${delaySec.toFixed(3)}s both`,
          }}
        />
      );
    };

    const hairlinePct = loading ? Math.max(4, loadProgress) : 100;

    return (
      <div
        className={`fixed inset-0 z-50 flex flex-col justify-between select-none bg-transparent pointer-events-none transition-opacity duration-500 ${
          fadingOut ? 'opacity-0' : 'opacity-100'
        }`}
        aria-label="Live 3D 007 Opening Sequence"
      >
        {/* 007 × SPYSCAPE Archival Dr. No 27-Dot Sequential Grid & Optical Rack-Focus Title Prelude */}
        {(preludeActive || preludeMounted) && (
          <div
            className={`spyscape-dots-wrap z-10 ${spyPhase === 'exit' ? 'is-exiting' : ''}`}
          >
            {/* Subtle 35mm Optical Film Grain */}
            <div className="gf-film-grain-subtle pointer-events-none z-30" />

            {/* Signature 1px Vermilion (#df381c) Progress Hairlines (Top-Left & Bottom-Right) */}
            <div
              className="fixed top-0 left-0 h-[1.5px] z-40 transition-all duration-150 ease-out pointer-events-none"
              style={{ width: `${hairlinePct * 0.28}vw`, backgroundColor: SPYSCAPE_COLORS.progressRed }}
            />
            <div
              className="fixed bottom-0 right-0 h-[1.5px] z-40 transition-all duration-150 ease-out pointer-events-none"
              style={{ width: `${hairlinePct * 0.28}vw`, backgroundColor: SPYSCAPE_COLORS.progressRed }}
            />

            {/* Minimal Archival Status Telemetry (Upper-Right) */}
            <div className="fixed top-5 right-7 z-40 flex items-center gap-3 font-mono-bj text-[10px] tracking-[0.24em] uppercase text-white/55 pointer-events-none">
              <span className="hidden sm:inline">{stageLabel}</span>
              <span className="text-white/85 font-semibold">{loading ? `${loadProgress}%` : '100%'}</span>
            </div>

            {/* Asymmetric Bottom-Right 65vw 6×5 Architectural Dot Grid (26 × 10vw + 1 × 20.5vw .big-dot) */}
            <div className="spyscape-dots-block z-10 pointer-events-none" aria-hidden="true">
              {/* Rows 1–3 (Dots 1..18, Warm Taupe #a29f8d; top-right 2×2 {5,6,11,12} survives snap) */}
              {UPPER_DOT_IDS.map((id) => renderSpyDot(id))}

              {/* Rows 4–5 (Dots 19..26 Rust Red #832515 + Oversized 2× Bottom-Right .big-dot) */}
              <div className="flex flex-nowrap items-start">
                <div className="flex flex-col">
                  <div className="flex flex-nowrap">{ROW4_DOT_IDS.map((id) => renderSpyDot(id))}</div>
                  <div className="flex flex-nowrap">{ROW5_DOT_IDS.map((id) => renderSpyDot(id))}</div>
                </div>
                <div
                  className="spyscape-big-dot"
                  style={{
                    backgroundColor: SPYSCAPE_COLORS.rustRed,
                    opacity: spyPhase === 'extinguish' || spyPhase === 'exit' ? 0 : 1,
                  }}
                />
              </div>
            </div>

            {/* Colossal Condensed White Display Typography & Right-Aligned Editorial Copy (Overlapping Rows 2–3 & L-Trio) */}
            <div className="absolute top-0 left-0 z-20 flex flex-col items-end pt-[9vh] pl-[5vw] pr-[6vw] max-w-[90vw] pointer-events-none">
              {showHeadline && (
                <h1
                  className="spyscape-title-focus font-display-bj text-white uppercase font-semibold tracking-[0.02em] text-left w-full"
                  style={{
                    fontSize: 'clamp(44px, 11.2vw, 172px)',
                    lineHeight: '0.86em',
                  }}
                >
                  ASTON MARTIN DB5
                </h1>
              )}

              {showBodyCopy && (
                <div className="spyscape-copy-in w-[46vw] max-w-[540px] min-w-[260px] pt-[3vh] text-left">
                  <p className="text-[14px] sm:text-[17px] font-light leading-[1.62] tracking-[0.02em] text-white/90">
                    An interactive 3D dossier of James Bond&apos;s 1964 Aston Martin DB5 —
                    engineered by Q-Branch for special operations. Inspect the Silver Birch
                    coachwork and deploy concealed Browning wing guns, revolving number plates,
                    oil slick, and passenger ejector seat.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Upper-Left Cinema Title with Staggered Reveal (appears once 3D car is revealed) */}
        {!loading && !preludeActive && (
          <div className="fixed top-7 left-8 z-20 pointer-events-none flex items-stretch gap-3.5">
            <div
              className={`w-[2px] bg-gradient-to-b from-[#D4AF37] via-[#D4AF37]/70 to-transparent origin-top transition-transform duration-700 ease-out ${
                titleRevealed ? 'scale-y-100' : 'scale-y-0'
              }`}
            />
            <div className="text-left">
              <div
                className={`font-mono-bj text-[10px] tracking-[0.34em] uppercase text-[#D4AF37] transition-all duration-700 ease-out ${
                  titleRevealed ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-2'
                }`}
              >
                MI6 · Q-BRANCH DOSSIER // BMT 216A
              </div>
              <h2
                className={`font-display-bj text-2xl sm:text-3xl font-bold tracking-[0.2em] text-[#F4F1EA] mt-1 drop-shadow-[0_2px_14px_rgba(0,0,0,0.95)] transition-all duration-700 delay-100 ease-out ${
                  titleRevealed ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1.5'
                }`}
              >
                1964 ASTON MARTIN DB5
              </h2>
              <div
                className={`h-[1px] w-48 bg-gradient-to-r from-[#D4AF37]/65 to-transparent mt-1.5 origin-left transition-transform duration-700 delay-150 ease-out ${
                  titleRevealed ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
              <p
                className={`font-mono-bj text-[10px] tracking-[0.22em] uppercase text-[#F4F1EA]/70 mt-1.5 transition-all duration-700 delay-200 ease-out ${
                  titleRevealed ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1'
                }`}
              >
                {INTRO_OPTIONS.find((o) => o.id === introMode)?.desc}
              </p>
            </div>
          </div>
        )}

        {/* Spacer */}
        <div />

        {/* Bottom Interactive Comparison & Skip Bar (Never overlaps HUD since HUD is hidden during intro) */}
        <div className="relative z-30 flex flex-wrap items-center justify-between gap-3 px-8 pb-7 pointer-events-auto">
          <div className="flex items-center gap-1.5 bg-[#050505]/85 p-1 border border-[#F4F1EA]/15">
            {INTRO_OPTIONS.map((opt) => {
              const active = opt.id === introMode;
              return (
                <button
                  key={opt.id}
                  onClick={() => onSelectIntroMode?.(opt.id)}
                  className={`px-2 py-1 rounded-[1px] font-mono-bj text-[10px] font-bold tracking-wider transition cursor-pointer ${
                    active
                      ? 'bg-[#D4AF37] text-[#050505]'
                      : 'text-[#F4F1EA]/70 hover:text-[#F4F1EA] hover:bg-[#141416]'
                  }`}
                  title={opt.desc}
                >
                  {opt.short}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onToggleAudio}
              data-audio-toggle="true"
              className={`flex items-center gap-2 px-3 py-1.5 rounded-[1px] font-mono-bj text-[10px] font-bold uppercase tracking-[0.18em] border transition cursor-pointer ${
                isPlayingAudio
                  ? 'bg-[#D4AF37] text-[#050505] border-[#D4AF37]'
                  : 'bg-[#0a0a0c]/90 text-[#F4F1EA]/80 border-[#F4F1EA]/25 hover:border-[#D4AF37]'
              }`}
            >
              {isPlayingAudio ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{isPlayingAudio ? '007 THEME' : 'AUDIO'}</span>
            </button>

            <button
              onClick={handleSkip}
              disabled={loading}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-[1px] font-display-bj text-xs font-bold tracking-[0.18em] border transition ${
                loading
                  ? 'bg-[#0a0a0c] text-[#F4F1EA]/30 border-[#F4F1EA]/10 cursor-not-allowed'
                  : 'bg-[#0a0a0c]/90 text-[#D4AF37] border-[#D4AF37]/60 hover:bg-[#D4AF37] hover:text-[#050505] cursor-pointer'
              }`}
            >
              <span>{loading ? `LOADING ${loadProgress}%` : 'ENTER STUDIO'}</span>
              <FastForward className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Option D: Classic 2D Maurice Binder × Robert Brownjohn × Daniel Kleinman Title Sequence
  return (
    <div
      className={`fixed inset-0 z-50 overflow-hidden bg-[#050505] text-[#F4F1EA] select-none transition-all duration-700 ease-out ${
        act === 4 || fadingOut ? 'opacity-0 pointer-events-none scale-[1.08]' : 'opacity-100'
      }`}
      aria-label="007 Opening Title Sequence"
    >
      <div className="absolute inset-0 gf-projector-vignette pointer-events-none" />
      <div className="absolute inset-0 gf-film-grain opacity-85 pointer-events-none" />

      <div className="absolute top-6 left-6 w-7 h-7 border-t-2 border-l-2 border-[#D4AF37]/60 pointer-events-none" />
      <div className="absolute top-6 right-6 w-7 h-7 border-t-2 border-r-2 border-[#D4AF37]/60 pointer-events-none" />
      <div className="absolute bottom-6 left-6 w-7 h-7 border-b-2 border-l-2 border-[#D4AF37]/60 pointer-events-none" />
      <div className="absolute bottom-6 right-6 w-7 h-7 border-b-2 border-r-2 border-[#D4AF37]/60 pointer-events-none" />

      <div className="relative z-20 flex items-center justify-between px-8 pt-7 font-mono-bj text-[10px] tracking-[0.26em] uppercase text-[#F4F1EA]/55">
        <div className="flex items-center gap-2.5">
          <Film className="w-3.5 h-3.5 text-[#D4AF37]" />
          <span>EON / Q-BRANCH · 35MM OPTICAL PRINT</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[#D4AF37]">
            {act === 1
              ? 'ACT I · BINDER GUN BARREL'
              : act === 2
                ? 'ACT II · DR. NO DOTS × BROWNJOHN DB5'
                : act === 3
                  ? 'ACT III · KLEINMAN SYMBOLISM'
                  : 'ACT IV · IRIS REVEAL'}
          </span>
          <span className="text-[#F4F1EA]/35">|</span>
          <span>{loadProgress > 0 ? `${loadProgress}%` : 'INIT'}</span>
        </div>
      </div>

      <div className="relative z-10 w-full h-[calc(100%-120px)] flex flex-col items-center justify-center px-6 overflow-hidden">
        {act === 1 && (
          <div className="relative w-full h-full flex flex-col items-center justify-center">
            <div
              className="absolute w-9 h-9 rounded-full bg-[#F4F1EA] pointer-events-none"
              style={{ animation: 'binder-walk-dot 0.95s ease-in-out forwards' }}
            />
            <div
              className="relative w-[340px] h-[340px] sm:w-[440px] sm:h-[440px] flex items-center justify-center rounded-full overflow-hidden border border-[#F4F1EA]/20 shadow-[0_0_90px_rgba(0,0,0,0.95)]"
              style={{ animation: 'barrel-pan 1.35s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
            >
              <div
                className="absolute inset-0 bg-gradient-to-b from-[#C42B2B]/85 via-[#991B1B]/65 to-transparent pointer-events-none z-10"
                style={{ animation: 'blood-drip 0.65s ease-in 0.72s both' }}
              />
              <div
                className="absolute w-28 h-28 rounded-full border-4 border-[#FFF3C4] bg-[#D4AF37]/30 pointer-events-none z-20"
                style={{ animation: 'muzzle-flash-ring 1.35s ease-out forwards' }}
              />
              <svg viewBox="0 0 320 320" className="w-full h-full relative z-0">
                <defs>
                  <radialGradient id="binderBarrelShade" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#18181b" />
                    <stop offset="55%" stopColor="#09090b" />
                    <stop offset="100%" stopColor="#020203" />
                  </radialGradient>
                </defs>
                <circle cx="160" cy="160" r="158" fill="url(#binderBarrelShade)" />
                {Array.from({ length: 10 }).map((_, i) => {
                  const a = (i * 36 * Math.PI) / 180;
                  const xInner = 160 + Math.cos(a) * 62;
                  const yInner = 160 + Math.sin(a) * 62;
                  const xMid = 160 + Math.cos(a + 0.24) * 112;
                  const yMid = 160 + Math.sin(a + 0.24) * 112;
                  const xOuter = 160 + Math.cos(a + 0.44) * 158;
                  const yOuter = 160 + Math.sin(a + 0.44) * 158;
                  return (
                    <g key={i}>
                      <path
                        d={`M ${xInner} ${yInner} Q ${xMid} ${yMid} ${xOuter} ${yOuter}`}
                        fill="none"
                        stroke="#F4F1EA"
                        strokeOpacity="0.48"
                        strokeWidth="6"
                      />
                      <path
                        d={`M ${xInner} ${yInner} Q ${xMid} ${yMid} ${xOuter} ${yOuter}`}
                        fill="none"
                        stroke="#050505"
                        strokeOpacity="0.65"
                        strokeWidth="2"
                      />
                    </g>
                  );
                })}
                <circle cx="160" cy="160" r="64" fill="#050505" stroke="#F4F1EA" strokeOpacity="0.7" strokeWidth="2" />
                <text
                  x="160"
                  y="167"
                  textAnchor="middle"
                  className="font-display-bj"
                  fill="#F4F1EA"
                  fontSize="24"
                  fontWeight="700"
                  letterSpacing="6"
                >
                  007
                </text>
              </svg>
            </div>
          </div>
        )}

        {act === 2 && (
          <div className="relative w-full h-full flex flex-col items-center justify-center text-center">
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
              {DR_NO_CHOREOGRAPHY.map((dot, idx) => (
                <div
                  key={idx}
                  className="absolute rounded-full -translate-x-1/2 -translate-y-1/2 mix-blend-screen"
                  style={{
                    left: dot.cx,
                    top: dot.cy,
                    width: dot.size,
                    height: dot.size,
                    backgroundColor: dot.color,
                    animation: `dr-no-dot-pop ${dot.dur} cubic-bezier(0.22, 1, 0.36, 1) ${dot.delay} infinite`,
                  }}
                />
              ))}
            </div>
            <div className="relative z-10 max-w-3xl w-full flex flex-col items-center">
              <div className="font-mono-bj text-[10px] tracking-[0.38em] uppercase text-[#D4AF37] mb-2">
                ALBERT R. BROCCOLI &amp; HARRY SALTZMAN PRESENT
              </div>
              <div className="font-display-bj text-4xl sm:text-5xl font-bold tracking-[0.26em] gf-gold-sweep-text py-4 border-y border-[#D4AF37]/35">
                GOLDFINGER // DB5
              </div>
              <div className="font-mono-bj text-[10px] tracking-[0.32em] uppercase text-[#F4F1EA]/65 mt-4">
                DR. NO CHROMATIC MOTIF × BROWNJOHN OPTICAL TITLES
              </div>
            </div>
          </div>
        )}

        {(act === 3 || act === 4) && (
          <div className="relative max-w-2xl w-full flex flex-col items-center text-center">
            <div className="font-mono-bj text-[10px] tracking-[0.34em] uppercase text-[#D4AF37] mb-4">
              Q-BRANCH TECHNICAL DOSSIER · BMT 216A
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 w-full max-w-xl">
              {[
                { code: '01', name: 'BROWNING .30', sub: 'WING GUNS' },
                { code: '02', name: 'BORRANI HUB', sub: 'TYRE SLASHERS' },
                { code: '03', name: 'MARTIN-BAKER', sub: 'EJECTOR SEAT' },
                { code: '04', name: 'REVOLVING', sub: 'BMT 216A' },
              ].map((item) => (
                <div key={item.code} className="relative p-3 border border-[#D4AF37]/40 bg-[#08080a] text-left">
                  <div className="font-mono-bj text-[9px] text-[#D4AF37] tracking-widest">//{item.code}</div>
                  <div className="font-display-bj text-sm font-bold tracking-wider text-[#F4F1EA] mt-1">{item.name}</div>
                  <div className="font-mono-bj text-[9px] text-[#F4F1EA]/55 tracking-wider mt-0.5">{item.sub}</div>
                  <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-[#D4AF37]" />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-8 pb-7">
        <div className="flex items-center gap-1.5 bg-[#050505]/85 p-1 border border-[#F4F1EA]/15">
          {INTRO_OPTIONS.map((opt) => {
            const active = opt.id === introMode;
            return (
              <button
                key={opt.id}
                onClick={() => onSelectIntroMode?.(opt.id)}
                className={`px-2 py-1 rounded-[1px] font-mono-bj text-[10px] font-bold tracking-wider transition cursor-pointer ${
                  active
                    ? 'bg-[#D4AF37] text-[#050505]'
                    : 'text-[#F4F1EA]/70 hover:text-[#F4F1EA] hover:bg-[#141416]'
                }`}
                title={opt.desc}
              >
                {opt.short}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onToggleAudio}
            data-audio-toggle="true"
            className={`flex items-center gap-2 px-3 py-1.5 rounded-[1px] font-mono-bj text-[10px] font-bold uppercase tracking-[0.18em] border transition cursor-pointer ${
              isPlayingAudio
                ? 'bg-[#D4AF37] text-[#050505] border-[#D4AF37]'
                : 'bg-[#0a0a0c] text-[#F4F1EA]/80 border-[#F4F1EA]/25 hover:border-[#D4AF37]'
            }`}
          >
            {isPlayingAudio ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{isPlayingAudio ? '007 THEME' : 'AUDIO'}</span>
          </button>

          <button
            onClick={handleSkip}
            disabled={loading}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-[1px] font-display-bj text-xs font-bold tracking-[0.18em] border transition ${
              loading
                ? 'bg-[#0a0a0c] text-[#F4F1EA]/30 border-[#F4F1EA]/10 cursor-not-allowed'
                : 'bg-[#0a0a0c] text-[#D4AF37] border-[#D4AF37]/60 hover:bg-[#D4AF37] hover:text-[#050505] cursor-pointer'
            }`}
          >
            <span>{loading ? `LOADING ${loadProgress}%` : 'SKIP TITLES'}</span>
            <FastForward className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

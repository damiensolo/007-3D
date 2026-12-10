import React, { useEffect, useRef, useState } from 'react';
import { FastForward, Volume2, VolumeX } from 'lucide-react';
import { IntroMode } from './DB5Viewport';

interface BondTitleSequenceProps {
  introMode: IntroMode;
  introReplayNonce?: number;
  loading: boolean;
  loadProgress: number;
  preludeActive: boolean;
  isPlayingAudio: boolean;
  audioBlocked?: boolean;
  onToggleAudio: () => void;
  onSelectIntroMode?: (mode: IntroMode) => void;
  onPreludeComplete?: () => void;
  onNearingEnd?: () => void;
  onComplete: () => void;
}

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

export const BondTitleSequence: React.FC<BondTitleSequenceProps> = ({
  introMode,
  introReplayNonce = 0,
  loading,
  loadProgress,
  preludeActive,
  isPlayingAudio,
  audioBlocked = false,
  onToggleAudio,
  onSelectIntroMode,
  onPreludeComplete,
  onNearingEnd,
  onComplete,
}) => {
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
    setSpyPhase('build');
    setMinPreludeElapsed(false);
    setPreludeMounted(preludeActive);
    setTitleRevealed(false);
    setMinSequenceElapsed(false);
    setFadingOut(false);

    if (preludeActive) {
      // Continuous, overlapping 007 × SPYSCAPE dot-matrix & optical title timeline with zero dead pauses:
      // 0.00s–1.65s: Sequential L->R, row-by-row reveal of dots 1..18 (taupe) & 19..26 (rust red) alongside .big-dot
      // 0.65s: Display headline begins smooth 1.25s optical rack-focus while dots are still building
      // 1.85s: Non-cluster dots fade smoothly; Top-Right 2×2 morphs to Plum, Bottom-Center L-trio morphs to Sea Green
      // 2.25s: Body dossier copy enters smoothly; clusters glide to Cadet Blue
      // 3.20s -> 4.15s -> 5.10s -> 6.05s: Continuous 1.05s overlapping chromatic morphs (no pauses between beats)
      // 7.10s: Eligible to extinguish dots & lift into live 3D Intro A
      const tTitle = window.setTimeout(() => setSpyPhase('title'), 650);
      const tSnap = window.setTimeout(() => setSpyPhase('snap_plum'), 1850);
      const tCadet = window.setTimeout(() => setSpyPhase('cadet_blue'), 2250);
      const tSwap = window.setTimeout(() => setSpyPhase('swap_colors'), 3200);
      const tAmber = window.setTimeout(() => setSpyPhase('amber_rust'), 4150);
      const tPlumCadet = window.setTimeout(() => setSpyPhase('plum_cadet'), 5100);
      const tSeaTaupe = window.setTimeout(() => setSpyPhase('sea_taupe'), 6050);
      const tReady = window.setTimeout(() => setMinPreludeElapsed(true), 7100);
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
    if (!preludeActive) return;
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

    // Unmount prelude curtain cleanly after the 850ms upward lift & fade finishes
    useEffect(() => {
      if (spyPhase !== 'exit') return;
      const tHide = window.setTimeout(() => {
        setPreludeMounted(false);
      }, 880);
      return () => window.clearTimeout(tHide);
    }, [spyPhase]);

  // For Live 3D Intros, start the 3D title reveal and sequence duration timer ONLY AFTER loading & prelude finish
  useEffect(() => {
    if (loading || preludeActive) return;
    const duration = introMode === 'hero' ? 6400 : 5400;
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
    }
  }, [loading, preludeActive, minSequenceElapsed, fadingOut]);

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
  };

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
      const delaySec = dotNum === 1 ? 0 : (dotNum - 1) * 0.055;
      const colorRippleDelay =
        snapped && survivesSnap && spyPhase !== 'extinguish' && spyPhase !== 'exit'
          ? `${(dotNum % 4) * 65}ms`
          : '0ms';

      return (
        <div
          key={dotNum}
          className="spyscape-dot-slot"
          style={{
            animation:
              dotNum === 1
                ? undefined
                : `spyscape-dot-in 0.24s ease-out ${delaySec.toFixed(3)}s both`,
          }}
        >
          <div
            className="spyscape-dot"
            style={{
              backgroundColor: getDotColor(dotNum),
              transitionDelay: `${colorRippleDelay}, 0ms`,
              opacity: hiddenAfterSnap ? 0 : 1,
            }}
          />
        </div>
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

            {/* Colossal Condensed White Display Typography & Right-Aligned Editorial Copy (Always mounted for zero-jank GPU transition) */}
            <div className="absolute top-0 left-0 z-20 flex flex-col items-end pt-[9vh] pl-[5vw] pr-[6vw] max-w-[90vw] pointer-events-none">
              <h1
                className={`spyscape-title-focus font-display-bj text-white uppercase font-semibold tracking-[0.02em] text-left w-full ${
                  showHeadline ? 'is-visible' : ''
                }`}
                style={{
                  fontSize: 'clamp(44px, 11.2vw, 172px)',
                  lineHeight: '0.86em',
                }}
              >
                ASTON MARTIN DB5
              </h1>

              <div
                className={`spyscape-copy-in w-[46vw] max-w-[540px] min-w-[260px] pt-[3vh] text-left ${
                  showBodyCopy ? 'is-visible' : ''
                }`}
              >
                <p className="text-[14px] sm:text-[17px] font-light leading-[1.62] tracking-[0.02em] text-white/90">
                  An interactive 3D dossier of James Bond&apos;s 1964 Aston Martin DB5 —
                  engineered by Q-Branch for special operations. Inspect the Silver Birch
                  coachwork and deploy concealed Browning wing guns, revolving number plates,
                  oil slick, and passenger ejector seat.
                </p>
              </div>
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
                  : audioBlocked
                    ? 'bg-[#0a0a0c]/95 text-[#D4AF37] border-[#D4AF37] animate-pulse'
                    : 'bg-[#0a0a0c]/90 text-[#F4F1EA]/80 border-[#F4F1EA]/25 hover:border-[#D4AF37]'
              }`}
            >
              {isPlayingAudio ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{isPlayingAudio ? '007 THEME' : audioBlocked ? 'CLICK FOR AUDIO' : 'AUDIO'}</span>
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
};

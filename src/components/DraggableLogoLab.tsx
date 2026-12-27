import React, { useState } from 'react';
import { ArrowLeft, Moon, RotateCcw, Sparkles, Sun } from 'lucide-react';
import {
  DEFAULT_DRAGGABLE_LOGO_CONFIG,
  DraggableLogo,
  DraggableLogoPhysicsConfig,
  TrailStyle,
} from './DraggableLogo';

const TRAIL_STYLES: Array<{ id: TrailStyle; label: string; desc: string }> = [
  { id: 'supernova', label: 'Supernova', desc: 'Glow blur + twinkling sparkles' },
  { id: 'glow-blur', label: 'Glow Blur', desc: 'Soft radial bloom wake' },
  { id: 'sparkles', label: 'Sparkles', desc: 'Twinkling stars with mini trails' },
  { id: 'comet-ribbon', label: 'Comet Ribbon', desc: 'Continuous tapered plasma strip' },
  { id: 'afterimage', label: '3D Echoes', desc: 'Translucent tumbling 3D ghosts' },
];

interface LogoPreset {
  id: string;
  name: string;
  subtitle: string;
  faceColor: string;
  accentColor: string;
  trailHotColor: string;
  width: number;
  height: number;
  svg: string;
}

const PRESETS: LogoPreset[] = [
  {
    id: 'monolith',
    name: 'Interlock Mark',
    subtitle: 'Architectural twin-half mark (#241E20 + #FE3C01)',
    faceColor: '#241E20',
    accentColor: '#FE3C01',
    trailHotColor: '#FFB800',
    width: 172,
    height: 112,
    svg: `<svg viewBox="0 0 172 112" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 14 H76 V64 C76 80 63 92 47 92 H12 V68 H44 C49 68 52 65 52 60 V38 H12 V14 Z" />
      <path d="M96 48 C96 32 109 20 125 20 H160 V44 H128 C123 44 120 47 120 52 V74 H160 V98 H96 V48 Z" />
    </svg>`,
  },
  {
    id: 'qbranch',
    name: 'Q-Branch 007',
    subtitle: 'Satin obsidian + Aston gold extrusion',
    faceColor: '#141416',
    accentColor: '#D4AF37',
    trailHotColor: '#FFF3B0',
    width: 184,
    height: 108,
    svg: `<svg viewBox="0 0 184 108" xmlns="http://www.w3.org/2000/svg">
      <path d="M22 18 H68 C80 18 88 26 88 38 V70 C88 82 80 90 68 90 H22 C10 90 2 82 2 70 V38 C2 26 10 18 22 18 Z M26 38 V70 H64 V38 H26 Z" />
      <path d="M104 18 H180 V38 L142 90 H114 L150 38 H104 V18 Z" />
    </svg>`,
  },
  {
    id: 'prism',
    name: 'Kinetic Star',
    subtitle: 'Charcoal + electric cobalt glow',
    faceColor: '#18181b',
    accentColor: '#3B82F6',
    trailHotColor: '#93C5FD',
    width: 132,
    height: 132,
    svg: `<svg viewBox="0 0 132 132" xmlns="http://www.w3.org/2000/svg">
      <path d="M66 6 L82 50 L126 66 L82 82 L66 126 L50 82 L6 66 L50 50 Z" />
    </svg>`,
  },
];

interface DraggableLogoLabProps {
  onBackToCar?: () => void;
}

export const DraggableLogoLab: React.FC<DraggableLogoLabProps> = ({ onBackToCar }) => {
  const [presetId, setPresetId] = useState<string>('monolith');
  const [darkMode, setDarkMode] = useState<boolean>(true);
  const [config, setConfig] = useState<DraggableLogoPhysicsConfig>(
    DEFAULT_DRAGGABLE_LOGO_CONFIG
  );
  const [telemetry, setTelemetry] = useState({
    active: false,
    dragging: false,
    speed: 0,
    distance: 0,
  });

  const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];
  const effectiveFaceColor = darkMode ? '#EAE8E3' : preset.faceColor;

  const updateCfg = <K extends keyof DraggableLogoPhysicsConfig>(
    key: K,
    value: DraggableLogoPhysicsConfig[K]
  ) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div
      className={`min-h-screen w-full flex flex-col justify-between transition-colors duration-300 selection:bg-[#FE3C01]/25 ${
        darkMode
          ? 'bg-[#09090B] text-[#F4F4F5]'
          : 'bg-[#F6F5F2] text-[#1C1917]'
      }`}
    >
      {/* Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-6 pt-6 pb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onBackToCar && (
            <button
              onClick={onBackToCar}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition cursor-pointer shadow-xs ${
                darkMode
                  ? 'bg-white/5 border-white/10 text-neutral-300 hover:text-white hover:border-white/25'
                  : 'bg-white border-black/10 text-neutral-700 hover:text-black hover:border-black/25'
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to DB5
            </button>
          )}
          <span
            className={`text-xs font-mono uppercase tracking-widest ${
              darkMode ? 'text-neutral-400' : 'text-neutral-500'
            }`}
          >
            Experiment / 3D Peel &amp; Toss Logo
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Dark / Light Mode Toggle */}
          <button
            onClick={() => setDarkMode((d) => !d)}
            aria-label="Toggle dark mode"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition cursor-pointer shadow-xs ${
              darkMode
                ? 'bg-white/5 border-white/10 text-amber-300 hover:bg-white/10'
                : 'bg-white border-black/10 text-neutral-700 hover:text-black hover:border-black/25'
            }`}
          >
            {darkMode ? (
              <>
                <Sun className="w-3.5 h-3.5" />
                Light
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" />
                Dark
              </>
            )}
          </button>

          {/* Live Telemetry Pill */}
          <div
            className={`flex items-center gap-3 px-3.5 py-1.5 rounded-full border shadow-xs text-xs font-mono ${
              darkMode
                ? 'bg-white/5 border-white/10 text-neutral-200'
                : 'bg-white border-black/10 text-neutral-800'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  telemetry.dragging
                    ? 'bg-[#FE3C01] animate-pulse'
                    : telemetry.active
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
                }`}
              />
              {telemetry.dragging
                ? 'PEELING'
                : telemetry.active
                ? 'IN FLIGHT'
                : 'RESTING (2D)'}
            </span>
            <span className={darkMode ? 'text-white/15' : 'text-neutral-300'}>|</span>
            <span className={darkMode ? 'text-neutral-400' : 'text-neutral-600'}>
              {telemetry.distance}px
            </span>
            <span className={darkMode ? 'text-white/15' : 'text-neutral-300'}>|</span>
            <span className={darkMode ? 'text-neutral-400' : 'text-neutral-600'}>
              {telemetry.speed}px/s
            </span>
          </div>
        </div>
      </header>

      {/* Main Showcase Area */}
      <main className="w-full max-w-6xl mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Interactive Demo Card */}
        <div className="lg:col-span-7 flex flex-col gap-5">
          <div
            className={`rounded-3xl border p-8 sm:p-12 min-h-[380px] flex flex-col justify-between relative overflow-visible shadow-sm transition-colors duration-300 ${
              darkMode
                ? 'bg-[#121216] border-white/10 shadow-black/40'
                : 'bg-[#ECEAE4] border-black/8'
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium mb-3 ${
                    darkMode
                      ? 'bg-white/5 border-white/10 text-neutral-300'
                      : 'bg-white/80 border-black/8 text-neutral-700'
                  }`}
                >
                  <Sparkles className="w-3 h-3 text-[#FE3C01]" />
                  2D SVG → 3D Extruded WebGL
                </div>
                <h1
                  className={`text-2xl sm:text-3xl font-semibold tracking-tight ${
                    darkMode ? 'text-white' : 'text-neutral-900'
                  }`}
                >
                  Draggable logo
                </h1>
                <p
                  className={`mt-1.5 text-sm max-w-md ${
                    darkMode ? 'text-neutral-400' : 'text-neutral-600'
                  }`}
                >
                  A footer mark that peels off the page into real 3D. Grab it, feel the
                  elastic tether, and flick it across the viewport.
                </p>
              </div>
            </div>

            {/* The Logo Slot */}
            <div className="my-10 flex items-center justify-center">
              <DraggableLogo
                svgMarkup={preset.svg}
                faceColor={effectiveFaceColor}
                accentColor={preset.accentColor}
                trailHotColor={preset.trailHotColor}
                width={preset.width}
                height={preset.height}
                config={config}
                onTelemetry={setTelemetry}
              />
            </div>

            {/* Metadata Strip */}
            <div
              className={`grid grid-cols-3 gap-4 pt-5 border-t text-xs ${
                darkMode ? 'border-white/10' : 'border-black/8'
              }`}
            >
              <div>
                <div className={darkMode ? 'text-neutral-500' : 'text-neutral-500'}>
                  Surface
                </div>
                <div
                  className={`font-medium mt-0.5 ${
                    darkMode ? 'text-neutral-200' : 'text-neutral-900'
                  }`}
                >
                  Website / Footer
                </div>
              </div>
              <div>
                <div className={darkMode ? 'text-neutral-500' : 'text-neutral-500'}>
                  Technique
                </div>
                <div
                  className={`font-medium mt-0.5 ${
                    darkMode ? 'text-neutral-200' : 'text-neutral-900'
                  }`}
                >
                  SVGLoader + Spring
                </div>
              </div>
              <div>
                <div className={darkMode ? 'text-neutral-500' : 'text-neutral-500'}>
                  Preset
                </div>
                <div
                  className={`font-medium mt-0.5 ${
                    darkMode ? 'text-neutral-200' : 'text-neutral-900'
                  }`}
                >
                  {preset.name}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Physics & Preset Controls */}
        <div
          className={`lg:col-span-5 rounded-3xl border p-6 shadow-sm space-y-6 transition-colors duration-300 ${
            darkMode
              ? 'bg-[#121216] border-white/10 shadow-black/40'
              : 'bg-white border-black/8'
          }`}
        >
          <div className="flex items-center justify-between">
            <h2
              className={`text-sm font-semibold uppercase tracking-wider ${
                darkMode ? 'text-neutral-200' : 'text-neutral-800'
              }`}
            >
              Lab Controls
            </h2>
            <button
              onClick={() => setConfig(DEFAULT_DRAGGABLE_LOGO_CONFIG)}
              className={`inline-flex items-center gap-1 text-xs transition cursor-pointer ${
                darkMode
                  ? 'text-neutral-400 hover:text-white'
                  : 'text-neutral-500 hover:text-black'
              }`}
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>

          {/* Preset Picker */}
          <div className="space-y-2">
            <div
              className={`text-xs font-medium ${
                darkMode ? 'text-neutral-400' : 'text-neutral-500'
              }`}
            >
              Logo Mark
            </div>
            <div className="grid grid-cols-3 gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPresetId(p.id)}
                  className={`px-3 py-2 rounded-xl text-left border transition cursor-pointer ${
                    presetId === p.id
                      ? darkMode
                        ? 'border-white bg-white text-neutral-900'
                        : 'border-neutral-900 bg-neutral-900 text-white'
                      : darkMode
                      ? 'border-white/10 bg-white/5 hover:bg-white/10 text-neutral-200'
                      : 'border-black/10 bg-neutral-50 hover:bg-neutral-100 text-neutral-800'
                  }`}
                >
                  <div className="text-xs font-medium truncate">{p.name}</div>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-500">{preset.subtitle}</p>
          </div>

          {/* Sliders */}
          <div className="space-y-4">
            <SliderRow
              label="Tether Follow"
              value={config.tetherFollow}
              min={0.15}
              max={1}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateCfg('tetherFollow', v)}
              darkMode={darkMode}
            />
            <SliderRow
              label="Spring Return"
              value={config.springStiffness}
              min={40}
              max={220}
              step={5}
              format={(v) => `${v}`}
              onChange={(v) => updateCfg('springStiffness', v)}
              darkMode={darkMode}
            />
            <SliderRow
              label="Damping (Lower = Bouncier)"
              value={config.damping}
              min={4}
              max={24}
              step={0.5}
              format={(v) => `${v}`}
              onChange={(v) => updateCfg('damping', v)}
              darkMode={darkMode}
            />
            <SliderRow
              label="Toss Power"
              value={config.tossMultiplier}
              min={0.5}
              max={2.0}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => updateCfg('tossMultiplier', v)}
              darkMode={darkMode}
            />
            <SliderRow
              label="3D Extrusion Depth"
              value={config.extrusionDepth}
              min={4}
              max={36}
              step={2}
              format={(v) => `${v}u`}
              onChange={(v) => updateCfg('extrusionDepth', v)}
              darkMode={darkMode}
            />
          </div>

          {/* Trail Effects */}
          <div
            className={`space-y-2.5 pt-2 border-t ${
              darkMode ? 'border-white/10' : 'border-black/8'
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-xs font-medium ${
                  darkMode ? 'text-neutral-400' : 'text-neutral-500'
                }`}
              >
                Momentum Trail Effect
              </span>
              <label
                className={`inline-flex items-center gap-1.5 text-xs cursor-pointer ${
                  darkMode ? 'text-neutral-300' : 'text-neutral-700'
                }`}
              >
                <input
                  type="checkbox"
                  checked={config.enableTrail}
                  onChange={(e) => updateCfg('enableTrail', e.target.checked)}
                  className={
                    darkMode ? 'accent-white rounded' : 'accent-neutral-900 rounded'
                  }
                />
                Enabled
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {TRAIL_STYLES.map((st) => (
                <button
                  key={st.id}
                  disabled={!config.enableTrail}
                  onClick={() => updateCfg('trailStyle', st.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-left border transition cursor-pointer disabled:opacity-40 ${
                    config.trailStyle === st.id
                      ? darkMode
                        ? 'border-white bg-white text-neutral-900'
                        : 'border-neutral-900 bg-neutral-900 text-white'
                      : darkMode
                      ? 'border-white/10 bg-white/5 hover:bg-white/10 text-neutral-200'
                      : 'border-black/10 bg-neutral-50 hover:bg-neutral-100 text-neutral-800'
                  }`}
                >
                  <div className="text-[11px] font-medium truncate">{st.label}</div>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-500">
              {TRAIL_STYLES.find((s) => s.id === config.trailStyle)?.desc}
            </p>
            <SliderRow
              label="Trail Glow & Intensity"
              value={config.trailIntensity}
              min={0.4}
              max={2.0}
              step={0.1}
              format={(v) => `${v.toFixed(1)}×`}
              onChange={(v) => updateCfg('trailIntensity', v)}
              darkMode={darkMode}
            />
          </div>

          {/* Toggles */}
          <div
            className={`pt-2 border-t flex flex-wrap gap-3 ${
              darkMode ? 'border-white/10' : 'border-black/8'
            }`}
          >
            <label
              className={`inline-flex items-center gap-2 text-xs cursor-pointer ${
                darkMode ? 'text-neutral-300' : 'text-neutral-700'
              }`}
            >
              <input
                type="checkbox"
                checked={config.bounceWalls}
                onChange={(e) => updateCfg('bounceWalls', e.target.checked)}
                className={
                  darkMode ? 'accent-white rounded' : 'accent-neutral-900 rounded'
                }
              />
              Bounce off viewport edges
            </label>
          </div>
        </div>
      </main>

      {/* Mock Footer to test "comes off the footer" */}
      <footer
        className={`w-full border-t mt-8 transition-colors duration-300 ${
          darkMode
            ? 'border-white/10 bg-[#0E0E11]'
            : 'border-black/8 bg-white/60'
        }`}
      >
        <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="text-xs text-neutral-500">
            Footer Anchor Test — grab the footer mark below too, it flies over the whole
            page.
          </div>
          <DraggableLogo
            svgMarkup={preset.svg}
            faceColor={effectiveFaceColor}
            accentColor={preset.accentColor}
            trailHotColor={preset.trailHotColor}
            width={Math.round(preset.width * 0.65)}
            height={Math.round(preset.height * 0.65)}
            config={config}
          />
        </div>
      </footer>
    </div>
  );
};

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
  darkMode: boolean;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  darkMode,
}) => (
  <div className="space-y-1">
    <div className="flex justify-between text-xs">
      <span className={darkMode ? 'text-neutral-400' : 'text-neutral-600'}>{label}</span>
      <span
        className={`font-mono ${darkMode ? 'text-neutral-200' : 'text-neutral-900'}`}
      >
        {format(value)}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className={`w-full cursor-pointer ${
        darkMode ? 'accent-white' : 'accent-neutral-900'
      }`}
    />
  </div>
);

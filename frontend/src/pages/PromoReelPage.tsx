import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Captions,
  EyeOff,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Upload,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  getCueAudioUrl,
  PROMO_SCENES,
  PROMO_SUBTITLES,
  PROMO_TOTAL_DURATION,
  VoiceActorId,
} from '@/data/promoReelStoryboard';
import {
  SceneEightLaunchCta,
  SceneFivePayments,
  SceneFourResellerTeam,
  SceneOnePlatform,
  SceneSevenWhySwitch,
  SceneSixNocCompliance,
  SceneThreeFtthCutoff,
  SceneTwoNetwork,
} from '@/components/promo/PromoReelScenes';
import ThreePromoBackdrop from '@/components/promo/ThreePromoBackdrop';

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBnTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  const raw = `${mins}:${secs.toString().padStart(2, '0')}`;
  return raw.replace(/\d/g, (d) => BENGALI_DIGITS[Number(d)] ?? d);
}

// Gentle lo-fi corporate Rhodes arpeggio notes (Cmaj9 -> Am7 -> Fmaj7 -> G6)
const BG_ARPEGGIO_NOTES = [
  261.63, 329.63, 392.0, 493.88,
  220.0, 261.63, 329.63, 392.0,
  174.61, 220.0, 261.63, 329.63,
  196.0, 246.94, 293.66, 392.0,
];

export default function PromoReelPage() {
  const [elapsed, setElapsed] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [cleanRecordMode, setCleanRecordMode] = useState(false);
  const [studio16x9, setStudio16x9] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [bgMusicEnabled, setBgMusicEnabled] = useState(true);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [voiceActor, setVoiceActor] = useState<VoiceActorId>('nabanita');
  const [customAudioUrl, setCustomAudioUrl] = useState<string | null>(null);

  const lastTickRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const customAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeCueKeyRef = useRef<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const arpNoteIdxRef = useRef<number>(0);
  const lastSceneIdRef = useRef<number>(1);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const ensureAudioEngine = useCallback(() => {
    try {
      if (!audioCtxRef.current && typeof window !== 'undefined') {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          audioCtxRef.current = new Ctx();
        }
      }
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
      setAudioUnlocked(true);
    } catch {
      /* ignore Web Audio init issues */
    }
  }, []);

  const playSoftNote = useCallback((freq: number, vol: number, dur: number) => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(900, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(vol, now + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.03);
    } catch {
      /* ignore */
    }
  }, []);

  // Gentle rhythmic Rhodes arpeggio interval (no continuous buzzing drone)
  useEffect(() => {
    if (!isPlaying || isMuted || !bgMusicEnabled || !audioUnlocked) {
      return;
    }
    const timer = window.setInterval(() => {
      const freq = BG_ARPEGGIO_NOTES[arpNoteIdxRef.current % BG_ARPEGGIO_NOTES.length];
      arpNoteIdxRef.current += 1;
      playSoftNote(freq, 0.028, 0.9);
    }, 620);
    return () => window.clearInterval(timer);
  }, [audioUnlocked, bgMusicEnabled, isMuted, isPlaying, playSoftNote]);

  useEffect(() => {
    if (!isPlaying) {
      lastTickRef.current = null;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    const tick = (now: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = now;
      }
      const deltaSec = (now - lastTickRef.current) / 1000;
      lastTickRef.current = now;

      setElapsed((prev) => {
        const next = prev + deltaSec;
        if (next >= PROMO_TOTAL_DURATION) {
          setIsPlaying(false);
          return PROMO_TOTAL_DURATION;
        }
        return next;
      });

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying]);

  const handleRestart = useCallback(() => {
    ensureAudioEngine();
    activeCueKeyRef.current = null;
    arpNoteIdxRef.current = 0;
    if (voiceAudioRef.current) {
      voiceAudioRef.current.pause();
      voiceAudioRef.current.currentTime = 0;
    }
    if (customAudioRef.current) {
      customAudioRef.current.pause();
      customAudioRef.current.currentTime = 0;
    }
    setElapsed(0);
    setIsPlaying(true);
  }, [ensureAudioEngine]);

  const handleTogglePlay = useCallback(() => {
    ensureAudioEngine();
    setElapsed((prev) => {
      if (prev >= PROMO_TOTAL_DURATION) {
        activeCueKeyRef.current = null;
        return 0;
      }
      return prev;
    });
    setIsPlaying((p) => !p);
  }, [ensureAudioEngine]);

  const handleJumpScene = useCallback(
    (startTime: number) => {
      ensureAudioEngine();
      activeCueKeyRef.current = null;
      if (customAudioRef.current) {
        customAudioRef.current.currentTime = startTime;
      }
      setElapsed(startTime + 0.01);
    },
    [ensureAudioEngine]
  );

  // Keyboard shortcuts (Space = Play/Pause, R = Restart, H/Esc = Clean Record Mode, S = Subtitles, M = Mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        handleRestart();
      } else if (e.key.toLowerCase() === 'h' || e.key === 'Escape') {
        e.preventDefault();
        setCleanRecordMode((prev) => (e.key === 'Escape' ? false : !prev));
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        setShowSubtitles((prev) => !prev);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        ensureAudioEngine();
        setIsMuted((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ensureAudioEngine, handleRestart, handleTogglePlay]);

  const currentScene = useMemo(() => {
    const found = PROMO_SCENES.find((s) => elapsed >= s.start && elapsed < s.end);
    return found ?? PROMO_SCENES[PROMO_SCENES.length - 1];
  }, [elapsed]);

  const currentSubtitle = useMemo(() => {
    return PROMO_SUBTITLES.find((c) => elapsed >= c.start && elapsed < c.end) ?? null;
  }, [elapsed]);

  // Subtle scene transition chime
  useEffect(() => {
    if (currentScene.id !== lastSceneIdRef.current) {
      lastSceneIdRef.current = currentScene.id;
      if (audioUnlocked && !isMuted && bgMusicEnabled) {
        playSoftNote(587.33, 0.04, 0.55);
      }
    }
  }, [audioUnlocked, bgMusicEnabled, currentScene.id, isMuted, playSoftNote]);

  // Synced Voiceover Audio Player (Custom MP3 OR Cue-by-Cue Nabanita/Pradeep MP3)
  useEffect(() => {
    if (customAudioUrl) {
      if (voiceAudioRef.current && !voiceAudioRef.current.paused) {
        voiceAudioRef.current.pause();
      }
      if (!customAudioRef.current) {
        customAudioRef.current = new Audio(customAudioUrl);
      } else if (customAudioRef.current.src !== customAudioUrl) {
        customAudioRef.current.src = customAudioUrl;
      }
      const cAudio = customAudioRef.current;
      cAudio.muted = isMuted;
      if (!isPlaying || isMuted) {
        if (!cAudio.paused) cAudio.pause();
      } else {
        if (Math.abs(cAudio.currentTime - elapsed) > 0.8) {
          cAudio.currentTime = elapsed;
        }
        if (cAudio.paused) {
          cAudio.play().then(() => setAudioUnlocked(true)).catch(() => {});
        }
      }
      return;
    }

    if (customAudioRef.current && !customAudioRef.current.paused) {
      customAudioRef.current.pause();
    }

    if (!voiceAudioRef.current) {
      voiceAudioRef.current = new Audio();
      voiceAudioRef.current.preload = 'auto';
    }
    const audio = voiceAudioRef.current;
    audio.muted = isMuted;
    audio.volume = 1;

    if (!isPlaying || isMuted || !currentSubtitle) {
      if (!audio.paused) audio.pause();
      return;
    }

    const cueKey = `${voiceActor}-${currentSubtitle.id}`;
    if (activeCueKeyRef.current !== cueKey) {
      activeCueKeyRef.current = cueKey;
      audio.src = getCueAudioUrl(voiceActor, currentSubtitle.id);
      const cueOffset = Math.max(0, elapsed - currentSubtitle.start);
      audio.currentTime = Math.min(cueOffset, 3.5);
      audio
        .play()
        .then(() => setAudioUnlocked(true))
        .catch(() => {});
    } else if (audio.paused && audioUnlocked && !audio.ended) {
      audio.play().catch(() => {});
    }
  }, [audioUnlocked, currentSubtitle, customAudioUrl, elapsed, isMuted, isPlaying, voiceActor]);

  useEffect(() => {
    return () => {
      if (voiceAudioRef.current) {
        voiceAudioRef.current.pause();
        voiceAudioRef.current = null;
      }
      if (customAudioRef.current) {
        customAudioRef.current.pause();
        customAudioRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const handleUploadCustomVoice = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (customAudioUrl) {
      URL.revokeObjectURL(customAudioUrl);
    }
    const objUrl = URL.createObjectURL(file);
    setCustomAudioUrl(objUrl);
    ensureAudioEngine();
    setElapsed(0);
    setIsPlaying(true);
  };

  const sceneElapsed = Math.max(0, elapsed - currentScene.start);
  const progressPct = Math.min(100, (elapsed / PROMO_TOTAL_DURATION) * 100);

  const renderSceneVisual = () => {
    switch (currentScene.id) {
      case 1:
        return <SceneOnePlatform sceneElapsed={sceneElapsed} />;
      case 2:
        return <SceneTwoNetwork sceneElapsed={sceneElapsed} />;
      case 3:
        return <SceneThreeFtthCutoff sceneElapsed={sceneElapsed} />;
      case 4:
        return <SceneFourResellerTeam sceneElapsed={sceneElapsed} />;
      case 5:
        return <SceneFivePayments sceneElapsed={sceneElapsed} />;
      case 6:
        return <SceneSixNocCompliance sceneElapsed={sceneElapsed} />;
      case 7:
        return <SceneSevenWhySwitch sceneElapsed={sceneElapsed} />;
      case 8:
        return <SceneEightLaunchCta sceneElapsed={sceneElapsed} />;
      default:
        return <SceneOnePlatform sceneElapsed={sceneElapsed} />;
    }
  };

  return (
    <div
      style={{ fontFamily: "'Noto Sans Bengali', 'Inter', sans-serif" }}
      className="min-h-screen w-full bg-[#040711] text-slate-100 flex flex-col items-center justify-start sm:justify-center p-2.5 sm:p-5 select-none overflow-x-hidden overflow-y-auto"
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;500;600;700;800&display=swap');`}</style>

      {/* Main Video Stage (16:9 Broadcast Canvas or Full Viewport) */}
      <div
        onDoubleClick={() => {
          if (cleanRecordMode) setCleanRecordMode(false);
        }}
        className={`relative overflow-x-hidden overflow-y-visible md:overflow-hidden bg-[#070B14] border border-slate-800/80 shadow-[0_35px_120px_-20px_rgba(37,99,235,0.28)] flex flex-col justify-between transition-all duration-300 ${
          studio16x9
            ? 'w-full max-w-[1320px] min-h-[540px] md:min-h-0 md:aspect-video rounded-2xl sm:rounded-3xl'
            : 'w-full min-h-[calc(100vh-1rem)] md:h-[calc(100vh-1rem)] rounded-2xl'
        }`}
      >
        {/* Real Three.js Interactive 3D WebGL Telemetry Backdrop + Soft CSS Radial Fallback */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <ThreePromoBackdrop sceneId={currentScene.id} isPlaying={isPlaying} />
          <div className="absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full bg-blue-600/12 blur-[110px]" />
          <div className="absolute -bottom-32 -right-24 w-[420px] h-[420px] rounded-full bg-cyan-500/10 blur-[110px]" />
        </div>

        {/* Top Stage Header: Brand + Scene Badge + Headline */}
        <div className="relative z-10 pt-5 sm:pt-7 px-6 sm:px-10 text-center space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-4">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/90 border border-slate-700/80 text-xs font-bold text-white shadow-sm">
              <img src="/logo-icon.svg" alt="Mugdho" className="w-5 h-5 rounded-md object-contain shrink-0" />
              Mugdho
            </div>

            <motion.span
              key={currentScene.badge}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              className="px-3.5 py-1 rounded-full bg-blue-500/15 border border-blue-400/35 text-blue-300 text-xs font-semibold tracking-wide"
            >
              {currentScene.badge}
            </motion.span>

            <div className="text-xs font-mono text-slate-400 tabular-nums hidden sm:block">
              {toBnTime(elapsed)} / {toBnTime(PROMO_TOTAL_DURATION)}
            </div>
          </div>

          <AnimatePresence mode="wait">
            <motion.h1
              key={currentScene.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.4 }}
              className="text-lg sm:text-2xl lg:text-[28px] font-extrabold text-white leading-snug max-w-4xl mx-auto drop-shadow-sm"
            >
              {currentScene.headline}
            </motion.h1>
          </AnimatePresence>

          {/* One-Click Browser Audio Unlock Pill positioned cleanly without overlapping headline */}
          {!audioUnlocked && !isMuted && !cleanRecordMode && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => {
                  ensureAudioEngine();
                  handleRestart();
                }}
                className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-blue-600/95 hover:bg-blue-500 text-white text-xs font-bold shadow-lg shadow-blue-600/35 border border-blue-400/50"
              >
                <Volume2 className="w-4 h-4 shrink-0" />
                বাংলা ভয়েসওভার ও সাউন্ডসহ প্লে করুন
              </button>
            </div>
          )}
        </div>

        {/* Center Interactive Animated Scene */}
        <div className="relative z-10 flex-1 md:min-h-0 flex items-center justify-center py-3 px-2 sm:px-4">
          <AnimatePresence mode="wait">
            <motion.div
              key={currentScene.id}
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.01 }}
              transition={{ duration: 0.4 }}
              className="w-full h-full flex items-center justify-center"
            >
              {renderSceneVisual()}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Bottom Broadcast Synced Subtitle Strip */}
        <div className="relative z-10 px-3 sm:px-6 pb-4 sm:pb-7 pt-2 min-h-[56px] sm:min-h-[68px] flex items-end justify-center shrink-0">
          <AnimatePresence mode="wait">
            {showSubtitles && currentSubtitle && (
              <motion.div
                key={currentSubtitle.text}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22 }}
                className="px-4 sm:px-5 py-2 sm:py-2.5 rounded-2xl bg-slate-950/90 border border-slate-700/70 backdrop-blur-md shadow-xl max-w-3xl text-center"
              >
                <p className="text-xs sm:text-base font-semibold text-slate-100 leading-relaxed">
                  {currentSubtitle.text}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Subtle bottom 2px progress hairline inside stage even when chrome is hidden? Only show thin line when NOT in clean record mode */}
        {!cleanRecordMode && (
          <div className="relative z-20 h-1 w-full bg-slate-800/80">
            <div
              className="h-full bg-gradient-to-r from-blue-500 via-cyan-400 to-emerald-400 transition-[width] duration-75"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Studio Recording Control Dock (Completely hidden in Clean Record Mode) */}
      {!cleanRecordMode && (
        <div className="w-full max-w-[1320px] mt-3.5 rounded-2xl border border-slate-800 bg-slate-900/90 backdrop-blur-md p-3.5 sm:p-4 space-y-3 shadow-xl">
          {/* Interactive Timeline Scrub Bar */}
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-slate-300 tabular-nums w-10 text-right">
              {toBnTime(elapsed)}
            </span>
            <div
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                setElapsed(ratio * PROMO_TOTAL_DURATION);
              }}
              className="relative flex-1 h-2.5 rounded-full bg-slate-800 cursor-pointer overflow-hidden group"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="text-xs font-mono text-slate-400 tabular-nums w-10">
              {toBnTime(PROMO_TOTAL_DURATION)}
            </span>
          </div>

          {/* Scene Chapter Pills + Transport Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all active:scale-95"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? 'পজ' : elapsed >= PROMO_TOTAL_DURATION ? 'পুনরায় প্লে' : 'প্লে'}
              </button>

              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
                title="Restart (R)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                রিস্টার্ট
              </button>

              <button
                type="button"
                onClick={() => setShowSubtitles((s) => !s)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  showSubtitles
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
                title="Toggle Bengali Subtitles (S)"
              >
                <Captions className="w-3.5 h-3.5" />
                সাবটাইটেল {showSubtitles ? 'চালু' : 'বন্ধ'}
              </button>

              <button
                type="button"
                onClick={() => {
                  ensureAudioEngine();
                  setIsMuted((m) => !m);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  !isMuted
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
                title="ভয়েসওভার ও সাউন্ড মিউট/আনমিউট (M)"
              >
                {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                {isMuted ? 'মিউট' : 'ভয়েস চালু'}
              </button>

              <button
                type="button"
                onClick={() => {
                  ensureAudioEngine();
                  setBgMusicEnabled((b) => !b);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  bgMusicEnabled && !isMuted
                    ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                <Music className="w-3.5 h-3.5" />
                মিউজিক {bgMusicEnabled ? 'চালু' : 'বন্ধ'}
              </button>

              <button
                type="button"
                onClick={() => {
                  ensureAudioEngine();
                  setCustomAudioUrl(null);
                  activeCueKeyRef.current = null;
                  setVoiceActor((v) => (v === 'nabanita' ? 'pradeep' : 'nabanita'));
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-500/40 bg-blue-500/15 hover:bg-blue-500/25 text-blue-200 text-xs font-semibold transition-colors"
                title="ভয়েস পরিবর্তন করুন (নবনীতা / প্রদীপ)"
              >
                <UserCheck className="w-3.5 h-3.5" />
                ভয়েস: {customAudioUrl ? 'কাস্টম' : voiceActor === 'nabanita' ? 'নবনীতা (নারী)' : 'প্রদীপ (পুরুষ)'}
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                onChange={handleUploadCustomVoice}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
                title="আপনার নিজের রেকর্ড করা বা ElevenLabs ভয়েসওভার MP3 যুক্ত করুন"
              >
                <Upload className="w-3.5 h-3.5" />
                কাস্টম MP3
              </button>

              <button
                type="button"
                onClick={() => setStudio16x9((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
              >
                {studio16x9 ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
                {studio16x9 ? '১৬:৯ স্টুডিও' : 'ফুল ভিউ'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCleanRecordMode(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs font-bold transition-colors"
              title="শর্টকাট: H চাপুন বা স্ক্রিনে ডাবল-ক্লিক করে ফিরিয়ে আনুন"
            >
              <EyeOff className="w-3.5 h-3.5" />
              ক্লিন রেকর্ড মোড (কন্ট্রোল লুকান)
            </button>
          </div>

          {/* 8 Scene Jump Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 pt-1">
            {PROMO_SCENES.map((scene) => {
              const active = currentScene.id === scene.id;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => handleJumpScene(scene.start)}
                  className={`text-left px-3 py-2 rounded-xl border text-xs transition-all ${
                    active
                      ? 'border-blue-500/60 bg-blue-500/15 text-white shadow-sm'
                      : 'border-slate-800 bg-slate-950/60 hover:bg-slate-800/70 text-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono opacity-80">
                    <span>সিন ০{scene.id}</span>
                    <span>{scene.timeRangeLabel}</span>
                  </div>
                  <p className="font-semibold truncate mt-0.5 text-[11px]">{scene.shortTitle}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

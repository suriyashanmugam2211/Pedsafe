import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../services/api';
import type {
  HealthResponse,
  PageId,
  PedSafelySettings,
  SupportedLanguage,
  VoiceHistoryItem,
} from '../types';
import { VoiceWaveIcon } from '../components/VoiceWaveIcon';

interface VoiceAssistantPageProps {
  health: HealthResponse | null;
  settings: PedSafelySettings | null;
  voiceHistory: VoiceHistoryItem[];
  onRefreshAll: () => Promise<void>;
  onNavigate: (page: PageId) => void;
}

const PRESET_MESSAGES: Record<SupportedLanguage, Array<{ title: string; text: string }>> = {
  'ta-IN': [
    {
      title: 'Nearby vehicle',
      text: 'எச்சரிக்கை! அருகில் வாகனம் வருகிறது. தயவுசெய்து கவனமாக இருங்கள்.',
    },
    {
      title: 'Approaching from right',
      text: 'வலது பக்கத்திலிருந்து வாகனம் வருகிறது. சாலையைக் கடக்க வேண்டாம்.',
    },
    {
      title: 'Heavy traffic',
      text: 'போக்குவரத்து அதிகமாக உள்ளது. பாதுகாப்பான இடத்தில் காத்திருக்கவும்.',
    },
  ],
  'en-IN': [
    {
      title: 'Nearby vehicle',
      text: 'Warning! A vehicle is approaching nearby. Please stay alert.',
    },
    {
      title: 'Approaching from right',
      text: 'A vehicle is approaching from your right. Please do not cross.',
    },
    {
      title: 'Heavy traffic',
      text: 'Heavy traffic detected. Please wait and observe the road.',
    },
  ],
};

function loadBrowserVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    const existing = window.speechSynthesis.getVoices();
    if (existing.length > 0) {
      resolve(existing);
      return;
    }
    const timer = window.setTimeout(() => resolve(window.speechSynthesis.getVoices()), 700);
    window.speechSynthesis.onvoiceschanged = () => {
      window.clearTimeout(timer);
      resolve(window.speechSynthesis.getVoices());
    };
  });
}

function formatProviderLabel(provider: string): string {
  if (provider === 'sarvam_ai') return 'Sarvam AI';
  if (provider === 'gemini_tts_fallback') return 'Backup TTS (Gemini)';
  if (provider === 'browser_speech_fallback') return 'Browser Speech Fallback';
  return provider;
}

export function VoiceAssistantPage({
  health,
  settings,
  voiceHistory,
  onRefreshAll,
  onNavigate,
}: VoiceAssistantPageProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [language, setLanguage] = useState<SupportedLanguage>(settings?.language ?? 'en-IN');
  const [message, setMessage] = useState<string>(PRESET_MESSAGES[settings?.language ?? 'en-IN'][0].text);
  const [muted, setMuted] = useState<boolean>(settings ? !settings.voice_enabled : false);
  const [generating, setGenerating] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [activeAudioUrl, setActiveAudioUrl] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastSuccess, setLastSuccess] = useState<string | null>(null);
  const [fallbackAvailable, setFallbackAvailable] = useState(false);
  const [listening, setListening] = useState(false);
  const [commandTranscript, setCommandTranscript] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setMuted(!settings.voice_enabled);
    }
  }, [settings]);

  function handleLanguageChange(next: SupportedLanguage) {
    setLanguage(next);
    setMessage(PRESET_MESSAGES[next][0].text);
    setLastError(null);
    setLastSuccess(null);
    setActiveAudioUrl(null);
    void api.saveSettings({ language: next }).then(() => onRefreshAll());
  }

  async function toggleMute() {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (nextMuted && audioRef.current) {
      audioRef.current.pause();
      setPlaying(false);
    }
    if (nextMuted && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    await api.saveSettings({ voice_enabled: !nextMuted });
    await onRefreshAll();
  }

  async function playAudioUrl(url: string) {
    setActiveAudioUrl(url);
    if (muted) return;
    if (audioRef.current) {
      audioRef.current.src = url;
      audioRef.current.currentTime = 0;
      setPlaying(true);
      try {
        await audioRef.current.play();
      } catch {
        setPlaying(false);
        setLastSuccess((prev) =>
          prev
            ? `${prev} Click the play button below if your browser blocked autoplay.`
            : 'Audio ready. Click the play button below to listen.',
        );
      }
    }
  }

  async function handlePlayTestVoice(customText?: string, overrideLang?: SupportedLanguage) {
    const targetText = (customText ?? message).trim();
    const targetLang = overrideLang ?? language;
    if (!targetText) return;

    setGenerating(true);
    setLastError(null);
    setLastSuccess(null);
    setFallbackAvailable(false);

    try {
      const { status, data } = await api.testVoice({ message: targetText, language: targetLang });
      if (status >= 200 && status < 300 && data.ok && data.audioUrl) {
        const label = formatProviderLabel(data.provider);
        setLastSuccess(
          data.notice
            ? `Played via ${label}. ${data.notice}`
            : `Generated via ${label} (${data.model} · ${data.speaker}).`,
        );
        await playAudioUrl(data.audioUrl);
      } else {
        setLastError(data.error || `Voice request failed (HTTP ${status}).`);
        if (data.fallbackRecommended) setFallbackAvailable(true);
      }
      await onRefreshAll();
    } catch (err) {
      setLastError(err instanceof Error ? err.message : 'Unable to reach voice service.');
      setFallbackAvailable(true);
    } finally {
      setGenerating(false);
    }
  }

  async function handleBrowserFallback() {
    if (!('speechSynthesis' in window)) {
      setLastError('Browser Speech Synthesis is not supported in this browser.');
      return;
    }
    if (muted) {
      setLastError('Voice output is muted. Unmute to play browser speech fallback.');
      return;
    }

    setLastError(null);
    const voices = await loadBrowserVoices();
    const langPrefix = language.split('-')[0].toLowerCase();
    const exactVoice = voices.find((v) => v.lang.toLowerCase() === language.toLowerCase());
    const prefixVoice = voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
    const chosenVoice = exactVoice ?? prefixVoice ?? null;

    if (language === 'ta-IN' && !chosenVoice) {
      setLastError(
        'Your browser/OS does not have a Tamil (ta-IN) voice pack installed. Use "Play Test Voice" above to generate real server-side Tamil audio instead.',
      );
      return;
    }

    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = chosenVoice?.lang || language;
    if (chosenVoice) utterance.voice = chosenVoice;
    utterance.rate = 0.92;
    utterance.onstart = () => setPlaying(true);
    utterance.onend = () => setPlaying(false);
    utterance.onerror = (ev) => {
      setPlaying(false);
      setLastError(`Browser speech error: ${ev.error || 'playback failed'}`);
    };
    window.speechSynthesis.speak(utterance);

    setLastSuccess(
      `Playing locally via Browser Speech Synthesis (${chosenVoice?.name || language}) — fallback mode.`,
    );
    try {
      await api.logVoiceFallback({ message, language });
      await onRefreshAll();
    } catch {
      // non-fatal
    }
  }

  function handleVoiceCommand() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setLastError('Voice command recognition is not supported in this browser.');
      return;
    }

    const recognition = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      start: () => void;
      onstart: (() => void) | null;
      onend: (() => void) | null;
      onerror: ((ev: { error?: string }) => void) | null;
      onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
    };

    recognition.lang = language;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => {
      setListening(true);
      setLastError(null);
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = (ev) => {
      setListening(false);
      setLastError(`Speech recognition error: ${ev.error || 'unknown'}`);
    };
    recognition.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript?.trim() || '';
      setCommandTranscript(transcript);
      const lower = transcript.toLowerCase();
      if (lower.includes('start monitoring')) {
        onNavigate('video');
      } else if (lower.includes('stop monitoring')) {
        setMuted(true);
      } else if (lower.includes('tamil') || transcript.includes('தமிழ்')) {
        handleLanguageChange('ta-IN');
      } else if (lower.includes('english') || transcript.includes('ஆங்கிலம்')) {
        handleLanguageChange('en-IN');
      } else if (
        lower.includes('play') ||
        lower.includes('test') ||
        transcript.includes('சோதனை') ||
        transcript.includes('எச்சரிக்கை')
      ) {
        void handlePlayTestVoice();
      }
    };
    recognition.start();
  }

  const lastWarning = voiceHistory[0] ?? null;
  const serverVoiceReady = Boolean(health?.sarvam_api_configured || health?.backup_tts_configured);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            PedSafely Voice Assistant
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Multilingual pedestrian warnings in Tamil (தமிழ்) and Indian English.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void toggleMute()}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              muted
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-[#24385D] bg-[#0B1324] text-slate-200 hover:border-cyan-400/40'
            }`}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" aria-hidden="true" /> : <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{muted ? 'Muted' : 'Audio Enabled'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Main Assistant Control Panel */}
        <div className="xl:col-span-2 rounded-xl border border-[#1B2A47] bg-[#0B1324] p-6 space-y-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between border-b border-[#172540] pb-6">
            <div className="flex items-center gap-5">
              <VoiceWaveIcon active={playing || listening || generating} muted={muted} size="lg" />
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  {health?.sarvam_api_configured
                    ? 'Sarvam AI Bulbul Ready'
                    : health?.backup_tts_configured
                      ? 'Tamil & English Voice Ready'
                      : 'Voice Service Setup Required'}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  {health?.sarvam_api_configured
                    ? `Primary: Sarvam AI (${settings?.sarvam_model || 'bulbul:v4-flash'})`
                    : health?.backup_tts_configured
                      ? 'Active: Backup TTS (Gemini 3.8 Flash Lite TTS) · Set SARVAM_API_KEY for Sarvam AI'
                      : 'Configure SARVAM_API_KEY in server secrets'}
                  <span aria-hidden="true"> · </span>
                  Cooldown: <span className="font-mono tabular-nums text-slate-200">{settings?.cooldown_seconds ?? 8}s</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  All API keys remain server-side only and are never exposed in the browser.
                </p>
              </div>
            </div>

            {/* Language segmented control */}
            <div className="flex items-center gap-1 self-start sm:self-center rounded-lg border border-[#1B2A47] bg-[#080F1E] p-1">
              <button
                type="button"
                onClick={() => handleLanguageChange('en-IN')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  language === 'en-IN' ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Indian English
              </button>
              <button
                type="button"
                onClick={() => handleLanguageChange('ta-IN')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  language === 'ta-IN' ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                தமிழ் (Tamil)
              </button>
            </div>
          </div>

          {/* Warning Message Composer */}
          <div className="space-y-3">
            <label htmlFor="voice-message" className="block text-xs font-medium text-slate-300">
              {language === 'ta-IN' ? 'Warning Message (தமிழ்)' : 'Warning Message (Indian English)'}
            </label>
            <textarea
              id="voice-message"
              rows={3}
              maxLength={500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-lg border border-[#1E3152] bg-[#060B16] px-3.5 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400"
            />
            <div className="flex flex-wrap gap-2">
              {PRESET_MESSAGES[language].map((preset) => (
                <button
                  key={preset.title}
                  type="button"
                  onClick={() => {
                    setMessage(preset.text);
                    if (serverVoiceReady) {
                      void handlePlayTestVoice(preset.text, language);
                    }
                  }}
                  className="rounded-lg border border-[#1B2A47] bg-[#0F1A30] px-3 py-1.5 text-xs text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-cyan-200"
                >
                  {preset.title}
                </button>
              ))}
            </div>
          </div>

          {/* Status banners */}
          {lastError && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-950/30 px-4 py-3 text-xs text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <div className="space-y-1">
                <p>{lastError}</p>
                {fallbackAvailable && (
                  <p className="text-amber-200">
                    You can try the local Browser Speech Fallback button if your device has a matching voice pack.
                  </p>
                )}
              </div>
            </div>
          )}

          {lastSuccess && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-950/25 px-4 py-3 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>{lastSuccess}</span>
            </div>
          )}

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={generating || !message.trim()}
              onClick={() => void handlePlayTestVoice()}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-300 disabled:opacity-50 whitespace-nowrap"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{language === 'ta-IN' ? 'Play Tamil Test Voice' : 'Play Test Voice'}</span>
            </button>

            <button
              type="button"
              disabled={!message.trim() || muted}
              onClick={() => void handleBrowserFallback()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#24385D] bg-[#0F1A30] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-amber-400/50 hover:text-amber-200 disabled:opacity-50 whitespace-nowrap"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Browser Speech Fallback</span>
            </button>

            <button
              type="button"
              onClick={handleVoiceCommand}
              className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                listening
                  ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                  : 'border-[#24385D] bg-[#0F1A30] text-slate-300 hover:border-cyan-400/40'
              }`}
            >
              {listening ? <MicOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Mic className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{listening ? 'Listening…' : 'Voice Command'}</span>
            </button>
          </div>

          {/* Native audio player (guarantees playback even if autoplay is blocked) */}
          <audio
            ref={audioRef}
            controls={Boolean(activeAudioUrl)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => setPlaying(false)}
            className={activeAudioUrl ? 'w-full h-10 rounded-lg' : 'hidden'}
          />

          {commandTranscript && (
            <p className="text-xs text-slate-400">
              Heard command: <span className="font-mono text-cyan-300">“{commandTranscript}”</span>
            </p>
          )}
        </div>

        {/* Right Side: Commands & Last Warning */}
        <div className="space-y-6">
          <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
            <h3 className="text-sm font-semibold text-slate-100">Last Warning</h3>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-200">
              {lastWarning ? lastWarning.message : 'No voice warnings recorded yet.'}
            </p>
            {lastWarning && (
              <p className="mt-2 font-mono text-xs text-slate-500">
                {lastWarning.language} · {formatProviderLabel(lastWarning.provider)} · {lastWarning.status}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
            <h3 className="text-sm font-semibold text-slate-100">Supported Voice Commands</h3>
            <ul className="mt-3 space-y-2 text-xs text-slate-300">
              <li>“Start monitoring” — opens Video Monitoring</li>
              <li>“Stop monitoring” — mutes voice alerts</li>
              <li>“Change language to Tamil” / “தமிழ்” — switches to ta-IN</li>
              <li>“Play test alert” / “சோதனை” — plays test alert</li>
            </ul>
            <p className="mt-3 border-t border-[#172540] pt-3 text-xs text-slate-500">
              Unsafe commands that control physical traffic signals are strictly disabled.
            </p>
          </div>
        </div>
      </div>

      {/* Voice Alert History Table */}
      <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] overflow-hidden">
        <div className="border-b border-[#172540] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-100">Voice Alert History ({voiceHistory.length})</h2>
        </div>
        {voiceHistory.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500">
            No voice generation attempts logged yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#172540] text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Timestamp</th>
                  <th className="px-5 py-3 font-medium">Language</th>
                  <th className="px-5 py-3 font-medium">Provider</th>
                  <th className="px-5 py-3 font-medium">Message</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Audio</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#172540]">
                {voiceHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-[#0E1930]">
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {new Date(item.created_at).toLocaleString()}
                    </td>
                    <td className="px-5 py-3 font-mono text-slate-300 whitespace-nowrap">{item.language}</td>
                    <td className="px-5 py-3 text-slate-300 whitespace-nowrap">
                      {formatProviderLabel(item.provider)}
                    </td>
                    <td className="px-5 py-3 text-slate-200 max-w-md truncate">{item.message}</td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <span
                        className={
                          item.status === 'generated'
                            ? 'text-emerald-400'
                            : item.status === 'fallback_played'
                              ? 'text-amber-400'
                              : 'text-red-400'
                        }
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      {item.audio_url ? (
                        <button
                          type="button"
                          onClick={() => void playAudioUrl(item.audio_url!)}
                          className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
                        >
                          <Play className="h-3 w-3" aria-hidden="true" />
                          <span>Play</span>
                        </button>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

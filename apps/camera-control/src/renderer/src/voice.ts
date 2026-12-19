import type { KaldiRecognizer, Model } from 'vosk-browser';
import { ACTIONS, type ActionId } from '@gestures/actions';

/**
 * Offline voice commands (Vosk speech recognition running in a WebAssembly
 * worker inside the app — free, no cloud, no usage caps, nothing leaves the PC).
 *
 * Command recognition is grammar-constrained: the recogniser can only output
 * one of your command phrases (or "[unk]"), which makes it far more accurate
 * and much less likely to fire on ordinary conversation. An optional wake word
 * ("computer maximize") protects against accidental triggers even further.
 */

export type AppTarget = 'app:pause' | 'app:resume' | 'app:dictateStart' | 'app:dictateStop';
export type VoiceTarget = ActionId | AppTarget;

export interface VoiceCommand {
  phrase: string;
  target: VoiceTarget;
}

export interface VoiceSettings {
  /** Require the wake word before every command. */
  wakeWord: boolean;
  wake: string;
  commands: VoiceCommand[];
}

export const APP_TARGETS: { id: AppTarget; label: string }[] = [
  { id: 'app:pause', label: 'Pause hand control' },
  { id: 'app:resume', label: 'Resume hand control' },
  { id: 'app:dictateStart', label: 'Start dictation (type what I say)' },
  { id: 'app:dictateStop', label: 'Stop dictation' },
];

export function targetLabel(t: VoiceTarget): string {
  const app = APP_TARGETS.find((a) => a.id === t);
  if (app) return app.label;
  return ACTIONS[t as ActionId]?.label ?? t;
}

export const DEFAULT_VOICE: VoiceSettings = {
  wakeWord: true,
  wake: 'computer',
  commands: [
    { phrase: 'maximize', target: 'maximize' },
    { phrase: 'minimize', target: 'minimize' },
    { phrase: 'close window', target: 'closeWindow' },
    { phrase: 'close tab', target: 'closeTab' },
    { phrase: 'new tab', target: 'newTab' },
    { phrase: 'next tab', target: 'nextTab' },
    { phrase: 'zoom in', target: 'zoomIn' },
    { phrase: 'zoom out', target: 'zoomOut' },
    { phrase: 'full screen', target: 'fullscreen' },
    { phrase: 'show desktop', target: 'showDesktop' },
    { phrase: 'switch window', target: 'switchApp' },
    { phrase: 'task view', target: 'taskView' },
    { phrase: 'go back', target: 'back' },
    { phrase: 'go forward', target: 'forward' },
    { phrase: 'play music', target: 'playPause' },
    { phrase: 'next track', target: 'nextTrack' },
    { phrase: 'previous track', target: 'prevTrack' },
    { phrase: 'volume up', target: 'volumeUp' },
    { phrase: 'volume down', target: 'volumeDown' },
    { phrase: 'mute', target: 'mute' },
    { phrase: 'click', target: 'leftClick' },
    { phrase: 'double click', target: 'doubleClick' },
    { phrase: 'right click', target: 'rightClick' },
    { phrase: 'scroll up', target: 'scrollUp' },
    { phrase: 'scroll down', target: 'scrollDown' },
    { phrase: 'enter', target: 'enter' },
    { phrase: 'escape', target: 'escape' },
    { phrase: 'copy', target: 'copy' },
    { phrase: 'paste', target: 'paste' },
    { phrase: 'cut', target: 'cut' },
    { phrase: 'undo', target: 'undo' },
    { phrase: 'redo', target: 'redo' },
    { phrase: 'select all', target: 'selectAll' },
    { phrase: 'save', target: 'save' },
    { phrase: 'refresh', target: 'refresh' },
    { phrase: 'screenshot', target: 'screenshot' },
    { phrase: 'start menu', target: 'startMenu' },
    { phrase: 'pause hands', target: 'app:pause' },
    { phrase: 'resume hands', target: 'app:resume' },
    { phrase: 'start typing', target: 'app:dictateStart' },
  ],
};

const STORE_KEY = 'desktop-contr.voice-settings';

export function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return DEFAULT_VOICE;
    const p = JSON.parse(raw) as Partial<VoiceSettings>;
    return {
      wakeWord: p.wakeWord ?? DEFAULT_VOICE.wakeWord,
      wake: (p.wake || DEFAULT_VOICE.wake).toLowerCase(),
      commands: Array.isArray(p.commands) ? p.commands : DEFAULT_VOICE.commands,
    };
  } catch {
    return DEFAULT_VOICE;
  }
}

export function saveVoiceSettings(s: VoiceSettings): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

export function normalisePhrase(p: string): string {
  return p
    .toLowerCase()
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type VoiceState = 'off' | 'loading' | 'listening' | 'dictating' | 'error';

export interface VoiceEvents {
  onState: (state: VoiceState, info?: string) => void;
  /** Live transcript for the UI. */
  onHeard: (text: string, kind: 'partial' | 'command' | 'ignored' | 'dictation') => void;
  /** A recognised command — the host app executes it. */
  onCommand: (cmd: VoiceCommand) => void;
  /** Dictated text to type into the focused window. */
  onDictation: (text: string) => void;
}

const SAMPLE_RATE = 16000;
const MIN_CONFIDENCE = 0.55;
const STOP_DICTATION = 'stop typing';

export class VoiceController {
  private model: Model | null = null;
  private modelPromise: Promise<Model> | null = null;
  private cmdRec: KaldiRecognizer | null = null;
  private dictRec: KaldiRecognizer | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private dictating = false;
  private running = false;
  private settings: VoiceSettings = DEFAULT_VOICE;

  constructor(
    private modelUrl: string,
    private ev: VoiceEvents,
  ) {}

  get isRunning(): boolean {
    return this.running;
  }

  private loadModel(): Promise<Model> {
    if (!this.modelPromise) {
      this.modelPromise = import('vosk-browser')
        .then(({ createModel }) => createModel(this.modelUrl, new URLSearchParams(location.search).has('debug') ? 0 : -1))
        .then((m) => {
          this.model = m;
          return m;
        })
        .catch((e) => {
          this.modelPromise = null;
          throw e;
        });
    }
    return this.modelPromise;
  }

  async start(settings: VoiceSettings): Promise<void> {
    if (this.running) return;
    this.settings = settings;
    this.running = true;
    this.ev.onState('loading', 'Loading speech model (first time takes a few seconds)…');
    try {
      const model = await this.loadModel();
      if (!this.running) return;
      this.createCommandRecognizer(model);

      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: SAMPLE_RATE,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!this.running) {
        this.releaseAudio();
        return;
      }
      this.ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
      this.source = this.ctx.createMediaStreamSource(this.stream);
      this.node = this.ctx.createScriptProcessor(4096, 1, 1);
      this.node.onaudioprocess = (e) => {
        const rec = this.dictating ? this.dictRec : this.cmdRec;
        if (!rec || !this.ctx) return;
        // Copy: the engine reuses the underlying buffer between callbacks.
        rec.acceptWaveformFloat(new Float32Array(e.inputBuffer.getChannelData(0)), this.ctx.sampleRate);
      };
      this.source.connect(this.node);
      this.node.connect(this.ctx.destination);
      this.emitListening();
    } catch (e) {
      this.running = false;
      this.releaseAudio();
      const err = e as Error & { name?: string };
      this.ev.onState(
        'error',
        err.name === 'NotAllowedError'
          ? 'Microphone permission denied.'
          : err.name === 'NotFoundError'
            ? 'No microphone found.'
            : `Voice failed to start: ${err.message}`,
      );
    }
  }

  stop(): void {
    this.running = false;
    this.dictating = false;
    this.releaseAudio();
    this.cmdRec?.remove();
    this.dictRec?.remove();
    this.cmdRec = null;
    this.dictRec = null;
    this.ev.onState('off');
  }

  /** Re-applies edited commands without restarting the microphone. */
  updateSettings(settings: VoiceSettings): void {
    this.settings = settings;
    if (this.model && this.running) this.createCommandRecognizer(this.model);
  }

  startDictation(): void {
    if (!this.model || !this.running || this.dictating) return;
    this.dictRec = this.makeRecognizer(this.model, undefined);
    this.attachDictationHandlers(this.dictRec);
    this.dictating = true;
    this.ev.onState('dictating', `Typing what you say — say “${STOP_DICTATION}” to finish.`);
  }

  stopDictation(): void {
    if (!this.dictating) return;
    this.dictating = false;
    this.dictRec?.remove();
    this.dictRec = null;
    this.emitListening();
  }

  private emitListening(): void {
    const s = this.settings;
    this.ev.onState(
      'listening',
      s.wakeWord ? `Listening — say “${s.wake} …” then a command.` : 'Listening for commands.',
    );
  }

  private releaseAudio(): void {
    try {
      this.node?.disconnect();
      this.source?.disconnect();
    } catch {
      /* ignore */
    }
    if (this.node) this.node.onaudioprocess = null;
    this.node = null;
    this.source = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  private grammar(): string {
    const { wakeWord, wake, commands } = this.settings;
    const phrases = new Set<string>();
    for (const c of commands) {
      const p = normalisePhrase(c.phrase);
      if (p) phrases.add(wakeWord ? `${wake} ${p}` : p);
    }
    return JSON.stringify([...phrases, '[unk]']);
  }

  private makeRecognizer(model: Model, grammar: string | undefined): KaldiRecognizer {
    const rec = new model.KaldiRecognizer(SAMPLE_RATE, grammar);
    rec.setWords(true);
    return rec;
  }

  private createCommandRecognizer(model: Model): void {
    this.cmdRec?.remove();
    const rec = this.makeRecognizer(model, this.grammar());
    rec.on('partialresult', (m) => {
      if (m.event === 'partialresult' && m.result.partial) this.ev.onHeard(m.result.partial, 'partial');
    });
    rec.on('result', (m) => {
      if (m.event === 'result') this.handleCommandResult(m.result.text, m.result.result);
    });
    this.cmdRec = rec;
  }

  private handleCommandResult(textRaw: string, words?: { conf: number }[]): void {
    const text = normalisePhrase(textRaw.replace('[unk]', ' '));
    if (!text || textRaw.includes('[unk]')) {
      if (text) this.ev.onHeard(text, 'ignored');
      return;
    }
    if (words && words.length > 0) {
      const avg = words.reduce((a, w) => a + w.conf, 0) / words.length;
      if (avg < MIN_CONFIDENCE) {
        this.ev.onHeard(`${text} (unclear)`, 'ignored');
        return;
      }
    }
    const { wakeWord, wake, commands } = this.settings;
    let phrase = text;
    if (wakeWord) {
      if (!text.startsWith(`${wake} `)) {
        this.ev.onHeard(text, 'ignored');
        return;
      }
      phrase = text.slice(wake.length + 1);
    }
    const cmd = commands.find((c) => normalisePhrase(c.phrase) === phrase);
    if (!cmd) {
      this.ev.onHeard(text, 'ignored');
      return;
    }
    this.ev.onHeard(phrase, 'command');
    this.ev.onCommand(cmd);
  }

  /** Wires the free-speech recogniser used while dictating. */
  private attachDictationHandlers(rec: KaldiRecognizer): void {
    rec.on('partialresult', (m) => {
      if (m.event === 'partialresult' && m.result.partial) this.ev.onHeard(m.result.partial, 'partial');
    });
    rec.on('result', (m) => {
      if (m.event !== 'result') return;
      let text = m.result.text.trim();
      if (!text) return;
      const stop = text.endsWith(STOP_DICTATION);
      if (stop) text = text.slice(0, text.length - STOP_DICTATION.length).trim();
      if (text) {
        const typed = text.charAt(0).toUpperCase() + text.slice(1) + ' ';
        this.ev.onHeard(typed.trim(), 'dictation');
        this.ev.onDictation(typed);
      }
      if (stop) this.stopDictation();
    });
  }
}

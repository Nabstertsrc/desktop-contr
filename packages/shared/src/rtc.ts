import type { ControlMessage, DisplayInfo, InputEvent, Role, SignalData } from './protocol';
import { SignalingClient } from './signaling';

export interface SessionOpts {
  signalingUrl: string;
  sessionId: string;
  token?: string;
  iceServers?: RTCIceServer[];
  /** Host only: display layout, sent to the client once the channel opens. */
  layout?: DisplayInfo[];
  /** Host only: cap the outgoing video bitrate (kbps) to cut network/CPU load. */
  maxBitrateKbps?: number;
}

export interface SessionCallbacks {
  onRemoteStream?: (stream: MediaStream) => void;
  /** Host side: input events arriving from the client. */
  onInput?: (evt: InputEvent) => void;
  /** Client side: control messages (e.g. display layout) from the host. */
  onControl?: (msg: ControlMessage) => void;
  onStateChange?: (state: RTCPeerConnectionState) => void;
  onConnected?: () => void;
  /** Peer connection dropped (failed/closed) or the peer left. */
  onDisconnected?: () => void;
  /** Signaling WebSocket closed unexpectedly (recoverable). */
  onSignalingClosed?: () => void;
  /** Server rejected the registration (fatal). */
  onRejected?: (code: string, message: string) => void;
  onError?: (err: Error) => void;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  // Add a TURN relay here for cellular/firewalled networks, e.g.:
  // { urls: 'turn:turn.example.com:3478?transport=udp', username: 'u', credential: 'p' },
];

/**
 * One end of a remote-desktop session. The host adds a local
 * screen-capture stream and creates the data channel for input; the
 * client receives the remote stream and sends input over the channel.
 */
export class RemoteSession {
  private readonly signaling = new SignalingClient();
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private closed = false;

  constructor(
    private readonly role: Role,
    private readonly opts: SessionOpts,
    private readonly cb: SessionCallbacks = {},
  ) {}

  get sessionId(): string {
    return this.opts.sessionId;
  }

  async start(localStream?: MediaStream): Promise<void> {
    this.localStream = localStream ?? null;

    this.signaling.onSignal = (_from, data) => void this.handleSignal(data);
    this.signaling.onPeerJoined = () => {
      if (this.role === 'host') void this.createOffer();
    };
    this.signaling.onPeerLeft = () => this.teardownPeer();
    this.signaling.onError = (err) => this.cb.onError?.(err);
    this.signaling.onRejected = (code, message) => this.cb.onRejected?.(code, message);
    this.signaling.onClose = () => {
      if (!this.closed) this.cb.onSignalingClosed?.();
    };

    await this.signaling.connect(
      this.opts.signalingUrl,
      this.opts.sessionId,
      this.role,
      this.opts.token,
    );
  }

  sendInput(evt: InputEvent): void {
    if (this.dc && this.dc.readyState === 'open') {
      this.dc.send(JSON.stringify(evt));
    }
  }

  sendControl(msg: ControlMessage): void {
    if (this.dc && this.dc.readyState === 'open') {
      this.dc.send(JSON.stringify(msg));
    }
  }

  private ensurePeer(): void {
    if (this.pc) return;
    this.pc = new RTCPeerConnection({
      iceServers: this.opts.iceServers ?? DEFAULT_ICE_SERVERS,
    });

    this.pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.signaling.sendSignal({ kind: 'ice', candidate: e.candidate.toJSON() });
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (this.closed) return;
      const state = this.pc!.connectionState;
      this.cb.onStateChange?.(state);
      if (state === 'connected') {
        this.applyBitrateCap();
        this.cb.onConnected?.();
      }
      if (state === 'failed' || state === 'closed') {
        this.cb.onDisconnected?.();
      }
    };

    this.pc.ontrack = (e) => {
      if (e.streams.length > 0) this.cb.onRemoteStream?.(e.streams[0]);
    };

    if (this.role === 'host') {
      this.dc = this.pc.createDataChannel('input', { ordered: true });
      this.dc.onopen = () => {
        if (this.opts.layout) {
          this.sendControl({ kind: 'layout', displays: this.opts.layout });
        }
      };
      this.dc.onmessage = (e) => {
        try {
          this.cb.onInput?.(JSON.parse(e.data as string) as InputEvent);
        } catch {
          /* ignore malformed input */
        }
      };
      this.localStream?.getTracks().forEach((track) => {
        this.pc!.addTrack(track, this.localStream!);
      });
    } else {
      this.pc.ondatachannel = (e) => {
        this.dc = e.channel;
        this.dc.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data as string) as ControlMessage;
            if (msg && (msg.kind === 'layout' || msg.kind === 'focus' || msg.kind === 'game')) this.cb.onControl?.(msg);
          } catch {
            /* ignore malformed control message */
          }
        };
      };
    }
  }

  private async createOffer(): Promise<void> {
    this.ensurePeer();
    try {
      const offer = await this.pc!.createOffer();
      await this.pc!.setLocalDescription(offer);
      this.signaling.sendSignal({ kind: 'offer', sdp: this.pc!.localDescription!.sdp! });
    } catch (err) {
      this.cb.onError?.(err as Error);
    }
  }

  private async handleSignal(data: SignalData): Promise<void> {
    this.ensurePeer();
    try {
      if (data.kind === 'offer') {
        await this.pc!.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        await this.flushCandidates();
        const answer = await this.pc!.createAnswer();
        await this.pc!.setLocalDescription(answer);
        this.signaling.sendSignal({ kind: 'answer', sdp: this.pc!.localDescription!.sdp! });
      } else if (data.kind === 'answer') {
        await this.pc!.setRemoteDescription({ type: 'answer', sdp: data.sdp });
        await this.flushCandidates();
      } else if (data.kind === 'ice') {
        if (this.pc!.remoteDescription) {
          await this.pc!.addIceCandidate(data.candidate as RTCIceCandidateInit);
        } else {
          this.pendingCandidates.push(data.candidate as RTCIceCandidateInit);
        }
      }
    } catch (err) {
      this.cb.onError?.(err as Error);
    }
  }

  private async flushCandidates(): Promise<void> {
    for (const candidate of this.pendingCandidates) {
      try {
        await this.pc!.addIceCandidate(candidate);
      } catch {
        /* candidate arrived too early/late; ignore */
      }
    }
    this.pendingCandidates = [];
  }

  /** Cap the outgoing video bitrate to reduce network + encoding load. */
  private applyBitrateCap(): void {
    if (!this.pc || !this.opts.maxBitrateKbps) return;
    for (const sender of this.pc.getSenders()) {
      if (sender.track?.kind !== 'video') continue;
      try {
        const params = sender.getParameters();
        if (params.encodings && params.encodings.length > 0) {
          params.encodings = params.encodings.map((e) => ({
            ...e,
            maxBitrate: this.opts.maxBitrateKbps! * 1000,
          }));
          void sender.setParameters(params).catch(() => {});
        }
      } catch {
        /* bitrate cap unsupported; ignore */
      }
    }
  }

  private teardownPeer(): void {
    this.pc?.close();
    this.pc = null;
    this.dc = null;
    this.pendingCandidates = [];
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.teardownPeer();
    this.signaling.close();
  }
}

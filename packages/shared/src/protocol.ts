/**
 * Wire protocol shared by the web client, the host agent, and the
 * signaling server. Kept free of DOM/Node types so it can be imported
 * anywhere (browser renderer, Electron main, serverless, and Node).
 */

export type Role = 'host' | 'client';

// --- Messages between a peer and the signaling server ---------------------

export interface RegisterMessage {
  type: 'register';
  sessionId: string;
  role: Role;
  /** Optional HMAC token required when the server sets PAIRING_SECRET. */
  token?: string;
}

export interface SignalClientMessage {
  type: 'signal';
  data: SignalData;
}

export type ClientMessage = RegisterMessage | SignalClientMessage;

export interface ReadyMessage {
  type: 'ready';
  peerId: string;
}

export interface PeerJoinedMessage {
  type: 'peer-joined';
  peerId: string;
}

export interface PeerLeftMessage {
  type: 'peer-left';
  peerId: string;
}

export interface SignalServerMessage {
  type: 'signal';
  from: string;
  data: SignalData;
}

export interface ErrorMessage {
  type: 'error';
  code: string;
  message: string;
}

export type ServerMessage =
  | ReadyMessage
  | PeerJoinedMessage
  | PeerLeftMessage
  | SignalServerMessage
  | ErrorMessage;

// --- WebRTC SDP/ICE payloads ----------------------------------------------

export interface IceCandidate {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export type SignalData =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | { kind: 'ice'; candidate: IceCandidate };

// --- Input events sent over the WebRTC data channel -----------------------

/**
 * Mouse coordinates are normalized to [0, 1] relative to the captured
 * desktop. The host maps them to absolute pixels using its screen size.
 */
export interface MouseInput {
  kind: 'mouse';
  action: 'move' | 'down' | 'up' | 'scroll';
  x?: number;
  y?: number;
  /** 0 = left, 1 = middle, 2 = right. */
  button?: number;
  /** Scroll notches (positive = up). One notch = 120 wheel deltas. */
  dx?: number;
  dy?: number;
}

export interface KeyInput {
  kind: 'key';
  action: 'down' | 'up';
  key: string;
  /** Windows virtual-key code (browser KeyboardEvent.keyCode maps closely). */
  keyCode: number;
}

export interface TextInput {
  kind: 'text';
  value: string;
}

/** Virtual gamepad button names (mapped to XInput on the host). */
export type GamepadButton =
  | 'a' | 'b' | 'x' | 'y'
  | 'up' | 'down' | 'left' | 'right'
  | 'lb' | 'rb' | 'back' | 'start' | 'ls' | 'rs' | 'guide';

export interface GamepadButtonInput {
  kind: 'gamepad';
  action: 'down' | 'up';
  button: GamepadButton;
}

/** Left-stick analog value, -1..1 (0 = centered). */
export interface GamepadStickInput {
  kind: 'stick';
  x: number;
  y: number;
}

export interface GamepadTriggerInput {
  kind: 'trigger';
  trigger: 'left' | 'right';
  value: number; // 0..1
}

/** Releases all gamepad buttons and centers the sticks. */
export interface GamepadResetInput {
  kind: 'reset';
}

export type InputEvent =
  | MouseInput
  | KeyInput
  | TextInput
  | GamepadButtonInput
  | GamepadStickInput
  | GamepadTriggerInput
  | GamepadResetInput;

// --- Host → client control messages over the data channel -----------------

/** A physical display in absolute virtual-desktop coordinates. */
export interface DisplayInfo {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Sent by the host when the data channel opens, so the client can lay out
 *  multiple monitors and map pointer coordinates across the whole desktop. */
export interface LayoutMessage {
  kind: 'layout';
  displays: DisplayInfo[];
}

/** Host → client: whether a text input is focused on the PC (auto-open keyboard). */
export interface FocusMessage {
  kind: 'focus';
  editing: boolean;
}

/** Host → client: whether a fullscreen app (game) is active, to auto-switch UI. */
export interface GameModeMessage {
  kind: 'game';
  active: boolean;
}

export type ControlMessage = LayoutMessage | FocusMessage | GameModeMessage;

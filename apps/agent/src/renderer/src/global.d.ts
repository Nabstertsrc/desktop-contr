export interface CapturableDisplay {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TurnConfig {
  urls?: string;
  username?: string;
  credential?: string;
}

export interface AgentApi {
  getConfig(): Promise<{ signalingUrl: string; turn: TurnConfig }>;
  getDisplays(): Promise<CapturableDisplay[]>;
  inject(evt: unknown): void;
  minimize(): void;
  keepAwake(on: boolean): void;
  onFocusChanged(cb: (editing: boolean) => void): void;
  onGameChanged(cb: (active: boolean) => void): void;
}

declare global {
  interface Window {
    agent: AgentApi;
  }
}

import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

/**
 * Wraps a persistent PowerShell process that drives the ViGEm virtual Xbox
 * 360 controller (see resources/vigem.ps1).
 */
export class GamepadInjector {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;

  start(scriptPath: string, dllDir: string): void {
    this.proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-STA', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-DllDir', dllDir],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );

    let buf = '';
    this.proc.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      if (!this.ready && buf.includes('READY')) {
        this.ready = true;
        console.log('[gamepad] ViGEm controller ready');
      } else if (!this.ready && buf.includes('ERROR')) {
        console.error('[gamepad]', buf.trim());
      }
    });
    this.proc.stderr.on('data', (d: Buffer) => {
      console.error('[gamepad:err]', d.toString().trim());
    });
    this.proc.on('exit', () => {
      this.ready = false;
      this.proc = null;
    });
  }

  send(evt: unknown): void {
    if (!this.ready || !this.proc || !this.proc.stdin.writable) return;
    this.proc.stdin.write(JSON.stringify(evt) + '\n');
  }

  stop(): void {
    this.proc?.kill();
    this.proc = null;
    this.ready = false;
  }
}

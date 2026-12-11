import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

/**
 * Wraps a single persistent PowerShell process that injects input into
 * the OS. Kept as its own process so per-event spawn latency is avoided.
 */
export class InputInjector {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;

  start(scriptPath: string): void {
    this.proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-STA', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );

    let buf = '';
    this.proc.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      if (!this.ready && buf.includes('READY')) {
        this.ready = true;
        console.log('[input] injector ready');
      }
    });
    this.proc.stderr.on('data', (d: Buffer) => {
      console.error('[input:err]', d.toString().trim());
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

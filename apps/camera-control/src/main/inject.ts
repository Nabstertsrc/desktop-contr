import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

/**
 * Persistent PowerShell user32 input injector (same dependency-free helper
 * used by Desktop Control Host) for low-latency mouse & keyboard injection.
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
        console.log('[camera-control] injector ready');
      }
    });
    this.proc.stderr.on('data', (d: Buffer) => {
      console.error('[camera-control:err]', d.toString().trim());
    });
    this.proc.on('exit', () => {
      this.ready = false;
      this.proc = null;
    });
  }

  send(evt: Record<string, unknown>): void {
    if (!this.ready || !this.proc || !this.proc.stdin.writable) return;
    const kind = evt.kind;
    if (kind === 'mouse') {
      const a = evt.action;
      if (a === 'move') {
        if (typeof evt.dx === 'number' || typeof evt.dy === 'number') {
          this.proc.stdin.write(`R ${Math.round((evt.dx as number) || 0)} ${Math.round((evt.dy as number) || 0)}\n`);
          return;
        }
        if (typeof evt.x === 'number' && typeof evt.y === 'number') {
          this.proc.stdin.write(`M ${Math.round(evt.x)} ${Math.round(evt.y)}\n`);
          return;
        }
      } else if (a === 'down') {
        this.proc.stdin.write(`D ${Number(evt.button ?? 0)}\n`);
        return;
      } else if (a === 'up') {
        this.proc.stdin.write(`U ${Number(evt.button ?? 0)}\n`);
        return;
      } else if (a === 'scroll') {
        this.proc.stdin.write(`S ${Math.round((evt.dx as number) || 0)} ${Math.round((evt.dy as number) || 0)}\n`);
        return;
      }
    } else if (kind === 'key') {
      this.proc.stdin.write(`K ${Number(evt.keyCode ?? 0)} ${evt.action === 'down' ? 1 : 0}\n`);
      return;
    }
    this.proc.stdin.write(JSON.stringify(evt) + '\n');
  }

  stop(): void {
    this.proc?.kill();
    this.proc = null;
    this.ready = false;
  }
}

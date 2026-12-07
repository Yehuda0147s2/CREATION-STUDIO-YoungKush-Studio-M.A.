import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { getDb } from '../core/db';

export interface StudioJobRecord {
  id: string;
  project_id: string | null;
  job_type: string;
  title: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  step_label: string;
  payload_json: string;
  result_json: string;
  logs_json: string;
  error_message: string;
  created_at: string;
  updated_at: string;
}

class JobManager extends EventEmitter {
  private controllers = new Map<string, AbortController>();

  recoverInterruptedJobs(): void {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE jobs SET status = 'failed', error_message = 'Interrupted by server restart — ready for retry', updated_at = ? WHERE status IN ('queued', 'running')`
    ).run(now);
  }

  createJob(projectId: string | null, jobType: string, title: string, payload: unknown = {}): StudioJobRecord {
    const db = getDb();
    const id = randomUUID();
    const now = new Date().toISOString();
    const logs = [`[${now}] Job queued: ${title}`];
    db.prepare(
      `INSERT INTO jobs (id, project_id, job_type, title, status, progress, step_label, payload_json, result_json, logs_json, error_message, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'queued', 0, 'Queued', ?, '{}', ?, '', ?, ?)`
    ).run(id, projectId, jobType, title, JSON.stringify(payload), JSON.stringify(logs), now, now);

    const record = this.getJob(id)!;
    this.emit('job', record);
    return record;
  }

  getJob(id: string): StudioJobRecord | undefined {
    const db = getDb();
    return db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as StudioJobRecord | undefined;
  }

  listJobs(projectId?: string, limit = 50): StudioJobRecord[] {
    const db = getDb();
    if (projectId) {
      return db
        .prepare('SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?')
        .all(projectId, limit) as StudioJobRecord[];
    }
    return db.prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?').all(limit) as StudioJobRecord[];
  }

  updateJob(
    id: string,
    patch: {
      status?: StudioJobRecord['status'];
      progress?: number;
      stepLabel?: string;
      result?: unknown;
      errorMessage?: string;
      logLine?: string;
    }
  ): StudioJobRecord | undefined {
    const db = getDb();
    const existing = this.getJob(id);
    if (!existing) return undefined;

    const now = new Date().toISOString();
    const logs: string[] = JSON.parse(existing.logs_json || '[]');
    if (patch.logLine) {
      logs.push(`[${now}] ${patch.logLine}`);
    }

    db.prepare(
      `UPDATE jobs SET
         status = COALESCE(?, status),
         progress = COALESCE(?, progress),
         step_label = COALESCE(?, step_label),
         result_json = COALESCE(?, result_json),
         error_message = COALESCE(?, error_message),
         logs_json = ?,
         updated_at = ?
       WHERE id = ?`
    ).run(
      patch.status ?? null,
      patch.progress ?? null,
      patch.stepLabel ?? null,
      patch.result !== undefined ? JSON.stringify(patch.result) : null,
      patch.errorMessage ?? null,
      JSON.stringify(logs.slice(-80)),
      now,
      id
    );

    const updated = this.getJob(id)!;
    this.emit('job', updated);
    return updated;
  }

  runBackgroundJob<T>(
    jobId: string,
    runner: (ctx: {
      signal: AbortSignal;
      setProgress: (pct: number, stepLabel: string, logLine?: string) => void;
    }) => Promise<T>
  ): void {
    const controller = new AbortController();
    this.controllers.set(jobId, controller);

    setImmediate(async () => {
      this.updateJob(jobId, {
        status: 'running',
        progress: 5,
        stepLabel: 'Starting',
        logLine: 'Execution started',
      });

      try {
        const result = await runner({
          signal: controller.signal,
          setProgress: (pct, stepLabel, logLine) => {
            this.updateJob(jobId, { progress: pct, stepLabel, logLine });
          },
        });
        this.updateJob(jobId, {
          status: 'completed',
          progress: 100,
          stepLabel: 'Completed',
          result,
          logLine: 'Job completed successfully',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isCancelled = controller.signal.aborted || msg.toLowerCase().includes('cancelled');
        this.updateJob(jobId, {
          status: isCancelled ? 'cancelled' : 'failed',
          stepLabel: isCancelled ? 'Cancelled' : 'Failed',
          errorMessage: msg,
          logLine: `${isCancelled ? 'Cancelled' : 'Error'}: ${msg}`,
        });
      } finally {
        this.controllers.delete(jobId);
      }
    });
  }

  cancelJob(id: string): StudioJobRecord | undefined {
    const ctrl = this.controllers.get(id);
    if (ctrl) {
      ctrl.abort();
    }
    return this.updateJob(id, {
      status: 'cancelled',
      stepLabel: 'Cancelled',
      errorMessage: 'Cancelled by user',
      logLine: 'Cancellation requested',
    });
  }
}

export const jobManager = new JobManager();

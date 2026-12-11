import { mkdir, readdir, readFile, rename, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { Job } from './types';
export class Store {
  readonly jobs = new Map<string, Job>();
  private writing = Promise.resolve();
  constructor(readonly dir: string) {}
  async load() {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    for (const name of await readdir(this.dir)) {
      if (!/^[\w-]+\.json$/.test(name)) continue;
      try {
        const job = JSON.parse(await readFile(join(this.dir, name), 'utf8')) as Job;
        if (!job.id || !Array.isArray(job.results) || name !== `${job.id}.json`) continue;
        if (job.state === 'running' || job.state === 'queued') {
          job.state = 'interrupted';
          job.error = 'The plugin service restarted before this job finished.';
          job.finishedAt = new Date().toISOString();
          for (const r of job.results)
            if (r.state === 'running' || r.state === 'queued') {
              r.state = 'cancelled';
              r.analysis = null;
            }
          await this.save(job);
        }
        this.jobs.set(job.id, job);
      } catch {
        /* Ignore damaged files; never replace them with invented results. */
      }
    }
  }
  list() {
    return [...this.jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  private enqueue(operation: () => Promise<void>) {
    const next = this.writing.then(operation);
    this.writing = next.catch(() => {});
    return next;
  }
  save(job: Job) {
    const contents = JSON.stringify(job);
    const path = join(this.dir, `${job.id}.json`);
    return this.enqueue(async () => {
      const temp = `${path}.tmp`;
      await writeFile(temp, contents, { mode: 0o600 });
      await rename(temp, path);
    });
  }
  private async removeFile(id: string) {
    try {
      await unlink(join(this.dir, `${id}.json`));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    this.jobs.delete(id);
  }
  remove(id: string) {
    return this.enqueue(() => this.removeFile(id));
  }
  clear() {
    return this.enqueue(async () => {
      for (const id of this.jobs.keys()) await this.removeFile(id);
    });
  }
  async flush() {
    await this.writing;
  }
}

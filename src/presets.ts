import { readFile, rename, writeFile } from 'node:fs/promises';
import { ACCOUNT_MONITOR_ID, MAX_INTERVAL_MINUTES, type Preset, type PresetInput } from './types';

export function presetInput(value: Partial<PresetInput>): PresetInput {
  const { name, intervalMinutes, config } = value;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80)
    throw new Error('Enter a preset name of 1 to 80 characters.');
  if (
    typeof intervalMinutes !== 'number' ||
    !Number.isInteger(intervalMinutes) ||
    intervalMinutes < 1 ||
    intervalMinutes > MAX_INTERVAL_MINUTES
  )
    throw new Error(`The interval must be 1 to ${MAX_INTERVAL_MINUTES} whole minutes.`);
  if (!config || typeof config !== 'object') throw new Error('A preset needs detection settings.');
  return { name: name.trim(), intervalMinutes, config };
}

export class Presets {
  private items: Preset[] = [];
  private writing = Promise.resolve();

  constructor(private readonly file: string) {}

  list() {
    // Preserve legacy custom entries on disk without exposing or scheduling them.
    return this.items.filter((item) => item.id === ACCOUNT_MONITOR_ID);
  }

  get(id: string) {
    return this.items.find((preset) => preset.id === id);
  }

  next() {
    const monitor = this.get(ACCOUNT_MONITOR_ID);
    if (!monitor || monitor.nextRunAt === null) return;
    return monitor as Preset & { nextRunAt: number };
  }

  async load() {
    let stored: Preset[];
    try {
      stored = JSON.parse(await readFile(this.file, 'utf8')) as Preset[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    if (!Array.isArray(stored)) throw new Error('Invalid preset file.');
    for (const preset of stored) {
      presetInput(preset);
      if (
        typeof preset.id !== 'string' ||
        !/^[\w-]+$/.test(preset.id) ||
        (preset.nextRunAt !== null && !Number.isFinite(preset.nextRunAt))
      )
        throw new Error('Invalid preset file.');
    }
    this.items = stored;
  }

  update(
    id: string,
    change: (current?: Preset) => Preset | undefined,
  ): Promise<Preset | undefined> {
    const write = this.writing.then(async () => {
      const current = this.get(id);
      const updated = change(current);
      if (current === updated) return updated;
      const items = [...this.items];
      if (current) items.splice(items.indexOf(current), 1, ...(updated ? [updated] : []));
      else if (updated) items.push(updated);
      await this.write(items);
      return updated;
    });
    this.writing = write.then(
      () => {},
      () => {},
    );
    return write;
  }

  flush() {
    return this.writing;
  }

  private async write(items: Preset[]) {
    const temp = `${this.file}.tmp`;
    await writeFile(temp, JSON.stringify(items), { mode: 0o600 });
    await rename(temp, this.file);
    this.items = items;
  }
}

/** Offline queue for field entry. Client-only; no server imports. */

export interface QueuedEntry {
  id: string;
  payload: unknown;
  createdAt: string;
}

const KEY = "drillhub-offline-entries";

const available = () => typeof window !== "undefined" && !!window.localStorage;

export function listEntries(): QueuedEntry[] {
  if (!available()) return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed as QueuedEntry[] : [];
  } catch {
    return [];
  }
}

function save(entries: QueuedEntry[]): void {
  if (!available()) return;
  window.localStorage.setItem(KEY, JSON.stringify(entries));
}

export function enqueueEntry(payload: unknown): QueuedEntry {
  const entry: QueuedEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    payload, createdAt: new Date().toISOString(),
  };
  save([...listEntries(), entry]);
  return entry;
}

export function removeEntry(id: string): void {
  save(listEntries().filter((e) => e.id !== id));
}

/** Replay in order; keep entries that still fail so nothing is silently lost. */
export async function replayEntries(
  send: (payload: unknown) => Promise<boolean>,
): Promise<{ sent: number; failed: number }> {
  let sent = 0, failed = 0;
  for (const entry of listEntries()) {
    try {
      if (await send(entry.payload)) { removeEntry(entry.id); sent += 1; }
      else failed += 1;
    } catch {
      failed += 1;
    }
  }
  return { sent, failed };
}

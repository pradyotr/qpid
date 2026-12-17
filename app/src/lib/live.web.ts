// One open connection to the server for each tab. An event says only "look again": the tab then
// fetches and decrypts what is new. After a lost connection it looks at everything again.
import { api } from './api';
import type { LiveEvent } from './live';
import { syncAgain } from './notebooks';
import { refreshProfiles } from './profiles.web';
import { syncVault } from './vault.web';
import { syncFromServer } from './wishes';

const listeners = new Set<(events: LiveEvent[]) => void>();

export function onNews(f: (events: LiveEvent[]) => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

let waiting: LiveEvent[] = [];
let busy = false;
let member = false;

async function news(e: LiveEvent) {
  waiting.push(e);
  if (busy) return;
  busy = true;
  while (waiting.length) {
    const events = waiting;
    waiting = [];
    const has = (...types: LiveEvent['type'][]) => events.some((x) => types.includes(x.type));
    // Guests have no letters, wishes or matches. The vault comes first: it can bring the keys of the notebooks.
    if (member && has('vault', 'sync')) await syncVault().catch(() => {});
    if (member && has('match', 'sync')) await syncFromServer().catch(() => {});
    // A match can also end, and takes its notebook with it.
    if (has('notebook', 'presence', 'match', 'sync')) await syncAgain().catch(() => {});
    listeners.forEach((f) => f(events));
    if (member && has('sync') && (await refreshProfiles().catch(() => false))) listeners.forEach((f) => f([]));
  }
  busy = false;
}

let source: EventSource | null = null;
export const isLive = () => source?.readyState === EventSource.OPEN;

export function goLive(withLetters = false): () => void {
  member = withLetters;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const connect = () => {
    if (stopped) return;
    source = new EventSource('/v1/live');
    source.onopen = () => news({ type: 'sync' });
    source.onmessage = (m) => news(JSON.parse(m.data));
    source.onerror = () => {
      // The browser connects again by itself, unless the server refused.
      if (source?.readyState !== EventSource.CLOSED) return;
      api.me().catch(() => {}); // if the session is over, this signs out
      clearTimeout(retry);
      retry = setTimeout(connect, 5000);
    };
  };
  // A phone stops the connection of a tab in the background.
  const onShow = () => {
    if (document.visibilityState === 'visible') news({ type: 'sync' });
  };
  connect();
  document.addEventListener('visibilitychange', onShow);
  return () => {
    stopped = true;
    clearTimeout(retry);
    source?.close();
    source = null;
    document.removeEventListener('visibilitychange', onShow);
  };
}

// One open connection to the server for each tab. An event says only "look again": the tab then
// fetches and decrypts what is new. After a lost connection it looks at everything again.
import { api } from './api';
import type { LiveEvent } from './live';
import { syncAgain } from './notebooks';

const listeners = new Set<(events: LiveEvent[]) => void>();

export function onNews(f: (events: LiveEvent[]) => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

let waiting: LiveEvent[] = [];
let busy = false;

async function news(e: LiveEvent) {
  waiting.push(e);
  if (busy) return;
  busy = true;
  while (waiting.length) {
    const events = waiting;
    waiting = [];
    await syncAgain().catch(() => {});
    listeners.forEach((f) => f(events));
  }
  busy = false;
}

let source: EventSource | null = null;
export const isLive = () => source?.readyState === EventSource.OPEN;

export function goLive(): () => void {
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

// Cloudflare Turnstile, for the website. Most people see nothing. Cloudflare may show a checkbox.
// Its script loads only where an account is made, or after a few wrong passwords.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { api } from '../lib/api';
import { fonts } from '../theme';

type Turnstile = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  execute: (id: string) => void;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

/** Says what went wrong in a way that helps. */
export class BotCheckError extends Error {
  constructor() {
    super("the check that you're a person didn't load. turn off your ad blocker for this page, or try again?");
  }
}

let siteKey: Promise<string> | null = null;
const getSiteKey = () =>
  (siteKey ??= api.authMode().then(
    (m) => m.turnstile ?? '',
    (e) => {
      siteKey = null;
      throw e;
    },
  ));

let script: Promise<Turnstile> | null = null;
const loadScript = () =>
  (script ??= new Promise<Turnstile>((resolve, reject) => {
    const fail = () => {
      script = null;
      tag.remove();
      reject(new BotCheckError());
    };
    const tag = document.createElement('script');
    tag.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    tag.async = true;
    tag.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    tag.onerror = fail;
    document.head.appendChild(tag);
  }));

/**
 * `check` gives a token for one request, or undefined if the server wants none. Put `view` where the
 * checkbox may appear. With `early`, the script loads before it is needed, so that nobody waits.
 */
export function useBotCheck(early: boolean, style?: StyleProp<ViewStyle>) {
  const box = useRef<ComponentRef<typeof View>>(null);
  const widget = useRef<string | null>(null);
  const waiting = useRef<{ resolve: (token: string) => void; reject: (e: Error) => void } | null>(null);
  const [asking, setAsking] = useState(false); // is there something to click?
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (early) getSiteKey().then((k) => (k ? (setOn(true), loadScript()) : undefined)).catch(() => {});
  }, [early]);
  // A layout effect ends before its elements leave the page, and Turnstile wants to find them.
  useLayoutEffect(
    () => () => {
      if (widget.current) window.turnstile?.remove(widget.current);
    },
    [],
  );

  const check = useCallback(async (): Promise<string | undefined> => {
    const key = await getSiteKey();
    if (!key) return undefined;
    setOn(true);
    const turnstile = await loadScript();
    return new Promise<string>((resolve, reject) => {
      const done = () => {
        waiting.current = null;
        setAsking(false);
      };
      waiting.current = {
        resolve: (token) => (done(), resolve(token)),
        reject: (e) => (done(), reject(e)),
      };
      if (widget.current) turnstile.reset(widget.current);
      else {
        widget.current = turnstile.render(box.current as unknown as HTMLElement, {
          sitekey: key,
          execution: 'execute',
          appearance: 'interaction-only',
          theme: 'light',
          size: 'flexible',
          callback: (token: string) => waiting.current?.resolve(token),
          'before-interactive-callback': () => setAsking(true),
          'error-callback': () => {
            waiting.current?.reject(new BotCheckError());
            return true; // handled, so Cloudflare writes nothing to the console
          },
        });
      }
      turnstile.execute(widget.current);
    });
  }, []);

  const view = (
    // Takes no room until there is something to show.
    <View style={[{ gap: 6 }, !on && { position: 'absolute' }, style]}>
      {asking && <Text style={note}>one more thing: show us that you're a person</Text>}
      <View ref={box} />
      {on && !asking && <Text style={note}>protected by Cloudflare Turnstile</Text>}
    </View>
  );
  return { check, view };
}

const note = { fontFamily: fonts.ui, fontSize: 12.5, color: '#6F6058' } as const;

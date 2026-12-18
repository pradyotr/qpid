// The badges next to a profile, drawn as plain SVG in the browser so that the crown can shine (SMIL).
// Badge.tsx draws the same shapes for the apps, without the shine. Keep the two alike.
import { useId } from 'react';
import { View } from 'react-native';

export type BadgeKind = 'crown' | 'captain';

const LABEL: Record<BadgeKind, string> = { crown: 'golden crown', captain: "captain's hat" };

/** The badges in a row, after a name. Unknown ones are left out, so that an older site keeps working. */
export function Badges({ list, size = 18 }: { list?: string[] | null; size?: number }) {
  const known = (list ?? []).filter((b): b is BadgeKind => b === 'crown' || b === 'captain');
  if (!known.length) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 4 }}>
      {known.map((b) => (
        <Badge key={b} kind={b} size={size} />
      ))}
    </View>
  );
}

export function Badge({ kind, size = 18 }: { kind: BadgeKind; size?: number }) {
  // Each badge needs its own ids: two badges on one page must not share a gradient or a mask.
  const id = 'b' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" overflow="visible" role="img" aria-label={LABEL[kind]} style={{ flex: 'none', display: 'block' }}>
      <title>{LABEL[kind]}</title>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe9a3" />
          <stop offset=".35" stopColor="#e8b830" />
          <stop offset=".7" stopColor="#c8921a" />
          <stop offset="1" stopColor="#a06a08" />
        </linearGradient>
      </defs>
      {kind === 'crown' ? <Crown id={id} /> : <Captain id={id} />}
    </svg>
  );
}

const CROWN = 'M5.2 15.6 C5 12 5.3 9 5.6 5.6 C7 8.6 8.2 11.2 9.4 13.2 C10.2 10.2 11.2 7 12.2 3.8 C13 7.2 13.8 10.2 14.7 13 C16 10.6 17.2 8.2 18.6 5.8 C18.9 9.2 19 12.4 18.8 15.6';
const BASE = 'M3.6 19.4 C8 19 15 18.8 20.4 19.3 C20.6 18.6 20.6 17.9 20.3 17.2';
const STAR = 'M0 -3.2 C.35 -.35 .35 -.35 3.2 0 C.35 .35 .35 .35 0 3.2 C-.35 .35 -.35 .35 -3.2 0 C-.35 -.35 -.35 -.35 0 -3.2 Z';

/** Basquiat's crown in gold. A band of light crosses it, and a star bursts on the last point as the light leaves. */
function Crown({ id }: { id: string }) {
  const lines = (stroke: string, width: number) => (
    <g fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      <path d={CROWN} />
      <path d={BASE} />
    </g>
  );
  return (
    <>
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".44" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".95" />
          <stop offset=".56" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id={`${id}m`} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          {lines('#fff', 2)}
          <circle cx="3.5" cy="16.5" r=".95" fill="#fff" />
        </mask>
      </defs>
      {lines(`url(#${id}g)`, 2)}
      <circle cx="3.5" cy="16.5" r=".95" fill={`url(#${id}g)`} />
      <g mask={`url(#${id}m)`}>
        <rect x="-24" y="0" width="24" height="24" fill={`url(#${id}s)`} transform="skewX(-20)">
          <animate attributeName="x" values="-28;30;30" keyTimes="0;.45;1" dur="3.2s" repeatCount="indefinite" />
        </rect>
      </g>
      <g transform="translate(18.6 5.8)">
        <g transform="scale(0)">
          <g>
            <path d={STAR} fill="#fffdf0" stroke="#d9a520" strokeWidth=".35" strokeLinejoin="round" />
            <circle r=".9" fill="#fff" />
            <animateTransform attributeName="transform" type="rotate" values="0;45" dur="3.2s" repeatCount="indefinite" />
          </g>
          <animateTransform attributeName="transform" type="scale" values="0;0;1.3;0;0" keyTimes="0;.36;.44;.56;1" dur="3.2s" repeatCount="indefinite" />
        </g>
      </g>
    </>
  );
}

/** A captain's hat, tilted, on a navy seal with a gold ring. */
function Captain({ id }: { id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff0b0" />
          <stop offset=".45" stopColor="#d9a520" />
          <stop offset=".7" stopColor="#f6d468" />
          <stop offset="1" stopColor="#9a6506" />
        </linearGradient>
        <radialGradient id={`${id}n`} cx=".35" cy=".3" r=".8">
          <stop offset="0" stopColor="#2c4a7a" />
          <stop offset="1" stopColor="#0b1a33" />
        </radialGradient>
        <linearGradient id={`${id}k`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4a4a4a" />
          <stop offset="1" stopColor="#050505" />
        </linearGradient>
        <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#dcdcdc" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="11.2" fill={`url(#${id}n)`} />
      <circle cx="12" cy="12" r="11.2" fill="none" stroke={`url(#${id}r)`} strokeWidth="1.4" />
      <g transform="translate(12 12.4) rotate(-16) scale(.84) translate(-12 -12)">
        <path d="M2.4 8.6 C3 11 4.6 12.4 5.8 12.8 H18.2 C19.4 12.4 21 11 21.6 8.6 Z" fill="#d6d6d6" />
        <ellipse cx="12" cy="8.2" rx="9.8" ry="3.7" fill={`url(#${id}w)`} />
        <path d="M4.5 7.4 C7 5.6 11 5.2 14.5 5.5" fill="none" stroke="#fff" strokeWidth=".7" strokeLinecap="round" opacity=".9" />
        <path d="M5.6 12.4 H18.4 V15.6 H5.6 Z" fill={`url(#${id}k)`} />
        <path d="M5.8 13.5 Q12 14.6 18.2 13.5" fill="none" stroke={`url(#${id}g)`} strokeWidth="1.1" strokeLinecap="round" />
        <path d="M4.8 15.3 Q12 17.3 19.2 15.3 Q18 19.9 12 20 Q6 19.9 4.8 15.3 Z" fill={`url(#${id}k)`} />
        <path d="M7.6 17.4 Q12 18.6 16.4 17.4" fill="none" stroke="#6a6a6a" strokeWidth=".5" strokeLinecap="round" />
        <circle cx="12" cy="11" r="2.1" fill={`url(#${id}g)`} />
        <g stroke="#2a1d00" strokeWidth=".5" fill="none" strokeLinecap="round">
          <path d="M12 9.8 V12.2" />
          <path d="M11.2 10.3 H12.8" />
          <path d="M11 11.4 C11.2 12 11.6 12.25 12 12.25 C12.4 12.25 12.8 12 13 11.4" />
        </g>
      </g>
    </>
  );
}

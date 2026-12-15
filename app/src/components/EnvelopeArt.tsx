import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import Svg, { ClipPath, Defs, G, LinearGradient, Path, Rect, Stop, Circle } from 'react-native-svg';
import { colors } from '../theme';
import { HEART_PATH, useHeartbeat } from './Heart';

export type EnvelopeState = 'alive' | 'matched' | 'expired' | 'diary';

// Drawn in a 120x100 box. The envelope body sits at y 20..98; an open flap rises above it.
const VB_W = 120;
const VB_H = 100;
const LINE = '#E6D7C8';

/**
 * A little envelope, seen from the back.
 * - alive: sealed with wax; the heart in the seal beats.
 * - matched: sealed with two hearts.
 * - expired: sealed, but the wax has faded.
 * - diary: open, with the letter peeking out (no wish sent).
 */
export function EnvelopeArt({ state, width = 96 }: { state: EnvelopeState; width?: number }) {
  const height = (width * VB_H) / VB_W;
  const k = width / VB_W;
  const sealed = state !== 'diary';
  const beat = useHeartbeat(state === 'alive');
  const seal = 30 * k; // seal box size in px
  const tipX = 60 * k;
  const tipY = 61 * k;

  return (
    <View style={{ width, height }}>
      <Svg width={width} height={height} viewBox={`0 0 ${VB_W} ${VB_H}`}>
        <Defs>
          <LinearGradient id="envBody" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFBF6" />
            <Stop offset="1" stopColor="#FAEEE2" />
          </LinearGradient>
          <LinearGradient id="envFlap" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFF8F1" />
            <Stop offset="1" stopColor="#F6E6D7" />
          </LinearGradient>
          <LinearGradient id="envInside" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#EBD8C6" />
            <Stop offset="1" stopColor="#F4E6D8" />
          </LinearGradient>
          <ClipPath id="envClip">
            <Rect x="4" y="20" width="112" height="78" rx="9" />
          </ClipPath>
        </Defs>

        {!sealed && (
          <>
            {/* open flap, folded up behind the envelope */}
            <Path d="M7,22 L55.5,3.2 Q60,1.6 64.5,3.2 L113,22 Z" fill="url(#envFlap)" stroke={LINE} strokeWidth={1} strokeLinejoin="round" />
            {/* inside of the envelope */}
            <Rect x="4" y="20" width="112" height="78" rx="9" fill="url(#envInside)" stroke={LINE} strokeWidth={1} />
            {/* the letter, peeking out */}
            <Rect x="17" y="9" width="86" height="64" rx="4" fill={colors.paper} stroke={LINE} strokeWidth={1} />
            <Path d="M27,18 H76 M27,26 H93 M33,34 H84" fill="none" stroke="#DCCDBF" strokeWidth={1.8} strokeLinecap="round" />
          </>
        )}

        <G clipPath="url(#envClip)">
          {sealed && <Rect x="4" y="20" width="112" height="78" rx="9" fill="url(#envBody)" />}
          {/* side folds */}
          <Path d="M4,20 L57,61.5 Q60,63.6 57,65.6 L4,98 Z" fill="#FCF3EA" stroke={LINE} strokeWidth={0.8} strokeLinejoin="round" />
          <Path d="M116,20 L63,61.5 Q60,63.6 63,65.6 L116,98 Z" fill="#FCF3EA" stroke={LINE} strokeWidth={0.8} strokeLinejoin="round" />
          {/* bottom fold */}
          <Path d="M4,98 L56.4,59.8 Q60,57.4 63.6,59.8 L116,98 Z" fill="#F9ECDF" stroke={LINE} strokeWidth={0.8} strokeLinejoin="round" />
        </G>

        {sealed && (
          <>
            {/* the closed top flap, with a soft shadow beneath */}
            <Path d="M4,28 Q4,21 11,21 L109,21 Q116,21 116,28 L64.6,64.6 Q60,67.8 55.4,64.6 Z" fill="rgba(58,46,42,0.07)" />
            <Path d="M4,27 Q4,20 11,20 L109,20 Q116,20 116,27 L64.6,61.6 Q60,64.8 55.4,61.6 Z" fill="url(#envFlap)" stroke={LINE} strokeWidth={1} strokeLinejoin="round" />
          </>
        )}

        {/* outline; when open, the top edge is behind the letter, so it isn't drawn again here */}
        {sealed ? (
          <Rect x="4" y="20" width="112" height="78" rx="9" fill="none" stroke={LINE} strokeWidth={1} />
        ) : (
          <Path d="M13,20 A9,9 0 0 0 4,29 V89 A9,9 0 0 0 13,98 H107 A9,9 0 0 0 116,89 V29 A9,9 0 0 0 107,20" fill="none" stroke={LINE} strokeWidth={1} />
        )}
      </Svg>

      {sealed && (
        <Animated.View
          style={[{ position: 'absolute', left: tipX - seal / 2, top: tipY - seal / 2, width: seal, height: seal }, beat]}
          pointerEvents="none"
        >
          <WaxSeal state={state} size={seal} />
        </Animated.View>
      )}
    </View>
  );
}

function WaxSeal({ state, size }: { state: EnvelopeState; size: number }) {
  const faded = state === 'expired';
  const wax = faded ? '#D3C2B7' : colors.wax;
  const mark = faded ? '#F3EAE3' : '#FFE5E1';
  return (
    <Svg width={size} height={size} viewBox="0 0 30 30">
      {/* a few soft bumps make the wax look poured, not stamped */}
      <Circle cx="15" cy="15" r="13" fill={wax} />
      <Circle cx="6.2" cy="9" r="3.2" fill={wax} />
      <Circle cx="24.4" cy="21.6" r="3" fill={wax} />
      <Circle cx="21.8" cy="5.6" r="2.4" fill={wax} />
      <Circle cx="15" cy="15" r="10.4" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth={1.2} />
      {state === 'matched' ? (
        <>
          <G transform="translate(-3.4 0.4) scale(0.78) translate(4.2 4.2)">
            <Path d={HEART_PATH} fill={mark} />
          </G>
          <G transform="translate(3.4 -0.6) scale(0.78) translate(4.2 4.2)">
            <Path d={HEART_PATH} fill={mark} />
          </G>
        </>
      ) : (
        <Path d={HEART_PATH} fill={mark} />
      )}
    </Svg>
  );
}

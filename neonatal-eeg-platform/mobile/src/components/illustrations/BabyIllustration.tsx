/**
 * BabyIllustration — original vector artwork of a peacefully sleeping,
 * swaddled newborn. Hand-drawn from simple shapes (no stock assets, no
 * photographs), so it is fully theme-aware: every fill comes from the
 * design tokens and adapts to light/dark automatically.
 *
 * Decorative only — it carries no clinical meaning and depicts no real
 * person. Accessible label is provided for screen readers.
 */

import * as React from 'react';
import { Circle, G, Path, Svg } from 'react-native-svg';

import { useTokens } from '@/theme/ThemeProvider';

interface BabyIllustrationProps {
  size?: number;
  /** Extra decorative dots / zzz's are hidden in compact contexts. */
  showSleepStars?: boolean;
  accessibilityLabel?: string;
}

export function BabyIllustration({
  size = 180,
  showSleepStars = true,
  accessibilityLabel = 'Illustration of a sleeping, swaddled newborn',
}: BabyIllustrationProps) {
  const { colors } = useTokens();

  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 160 160"
      role="img"
      accessibilityLabel={accessibilityLabel}
    >
      {/* Soft halo */}
      <Circle cx={80} cy={80} r={74} fill={colors.accentSoft} />
      <Circle cx={80} cy={80} r={58} fill={colors.surface} opacity={0.6} />

      <G>
        {/* Hair curl */}
        <Path
          d="M79,36 q1,-11 11,-9"
          stroke={colors.primary}
          strokeWidth={3}
          strokeLinecap="round"
          fill="none"
        />

        {/* Head */}
        <Circle cx={80} cy={64} r={29} fill={colors.highlightSoft} />

        {/* Sleeping eyes (closed arcs) */}
        <Path
          d="M63,60 q6,7 12,0"
          stroke={colors.text}
          strokeWidth={2.6}
          strokeLinecap="round"
          fill="none"
        />
        <Path
          d="M85,60 q6,7 12,0"
          stroke={colors.text}
          strokeWidth={2.6}
          strokeLinecap="round"
          fill="none"
        />

        {/* Cheeks */}
        <Circle cx={61} cy={70} r={4} fill={colors.highlight} opacity={0.55} />
        <Circle cx={99} cy={70} r={4} fill={colors.highlight} opacity={0.55} />

        {/* Tiny smile */}
        <Path
          d="M74,74 q6,5 12,0"
          stroke={colors.text}
          strokeWidth={2.2}
          strokeLinecap="round"
          fill="none"
        />

        {/* Swaddle — body cocoon */}
        <Path
          d="M46,98 Q80,86 114,98 L118,116 Q120,142 80,144 Q40,142 42,116 Z"
          fill={colors.primary}
        />
        {/* Swaddle wrap band */}
        <Path
          d="M45,110 Q80,98 115,110"
          stroke={colors.accent}
          strokeWidth={8}
          strokeLinecap="round"
          fill="none"
        />
        {/* Tiny hand peeking out */}
        <Circle cx={95} cy={124} r={7} fill={colors.highlightSoft} />
      </G>

      {showSleepStars ? (
        <G opacity={0.9}>
          {/* "z z" sleep marks */}
          <Path
            d="M120,44 h11 l-11,13 h11"
            stroke={colors.accentText}
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <Path
            d="M136,28 h8 l-8,9 h8"
            stroke={colors.accentText}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          {/* Sparkle */}
          <Circle cx={34} cy={44} r={3} fill={colors.highlight} />
          <Circle cx={26} cy={70} r={2} fill={colors.accent} />
        </G>
      ) : null}
    </Svg>
  );
}

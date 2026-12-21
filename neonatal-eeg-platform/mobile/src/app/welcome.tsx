/**
 * WELCOME SCREEN — the app's front door.
 *
 * A bright, calm introduction: brand mark, original baby + EEG artwork, and
 * two clear actions. "Get started" opens account creation on the sign-in
 * screen; "I already have an account" opens sign-in. Doctors, parents and the
 * administrator all continue from there. This screen is public (no session
 * required) and performs no network activity. (From Smily Saini's design.)
 */

import { router } from 'expo-router';
import * as React from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/AppText';
import { Disclaimer } from '@/components/Banner';
import { Button } from '@/components/Button';
import { BabyIllustration } from '@/components/illustrations/BabyIllustration';
import { EegTraceArt } from '@/components/illustrations/EegTraceArt';
import { radius, spacing } from '@/theme/tokens';
import { useTokens } from '@/theme/ThemeProvider';

export default function WelcomeScreen() {
  const { colors } = useTokens();
  const { width } = useWindowDimensions();
  const traceWidth = Math.min(width - spacing.lg * 4, 340);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        {/* Brand row */}
        <View style={styles.brandRow}>
          <View style={[styles.logo, { backgroundColor: colors.primaryPressed }]}>
            <AppText variant="h2" tone="onPrimary">
              N
            </AppText>
          </View>
          <AppText variant="h2">
            NeuroAI
            <AppText variant="h2" tone="highlight">
              .
            </AppText>
          </AppText>
        </View>

        {/* Artwork */}
        <View style={styles.art}>
          <BabyIllustration size={186} />
          <View style={[styles.traceCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <EegTraceArt width={traceWidth} height={56} />
          </View>
        </View>

        {/* Copy */}
        <AppText variant="eyebrow" tone="muted" center>
          NEONATAL EEG INTELLIGENCE
        </AppText>
        <AppText variant="display" center style={styles.heading}>
          Better insights,{`\n`}
          <AppText variant="display" tone="accent">
            gentler care.
          </AppText>
        </AppText>
        <AppText variant="body" tone="muted" center style={styles.intro}>
          A secure workspace for neonatal EEG review for care teams — and a simple, private way for
          parents to follow their baby&rsquo;s record.
        </AppText>

        {/* Actions */}
        <View style={styles.actions}>
          <Button
            label="Get started"
            icon="arrow-forward"
            onPress={() => router.push({ pathname: '/login', params: { mode: 'register' } })}
          />
          <Button label="I already have an account" variant="secondary" onPress={() => router.push('/login')} />
        </View>

        <Disclaimer text="NeuroAI supports clinical review. It does not independently diagnose medical conditions. All results require review by a qualified healthcare professional." />
        <AppText variant="caption" tone="faint" center>
          Not a certified medical device. Do not use real patient data in this preview.
        </AppText>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  art: {
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  traceCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heading: { marginTop: spacing.xs },
  intro: { marginBottom: spacing.md, maxWidth: 380, alignSelf: 'center' },
  actions: { gap: spacing.sm, marginBottom: spacing.md },
});

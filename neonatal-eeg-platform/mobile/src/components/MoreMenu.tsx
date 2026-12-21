/** The "More" tab: every other page of the account, as a list. */

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as React from 'react';
import { StyleSheet, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { Row } from './Kit';
import { Screen } from './Screen';
import { useTokens } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

export interface MoreItem {
  href: string;
  title: string;
  text: string;
  icon: keyof typeof Ionicons.glyphMap;
  count?: number;
}

export function MoreMenu({ items }: { items: MoreItem[] }) {
  const { session } = useAuth();
  const { colors } = useTokens();
  return (
    <Screen eyebrow="MORE" title="Everything else" subtitle={session ? `${session.displayName}, ${session.email}` : undefined}>
      <View style={styles.gap}>
        {items.map((item) => (
          <View key={item.href} style={styles.item}>
            <Ionicons name={item.icon} size={22} color={colors.primaryPressed} style={styles.icon} />
            <View style={styles.flex}>
              <Row
                title={item.title}
                lines={[item.text]}
                badge={item.count ? { label: `${item.count} new`, tone: 'info' } : undefined}
                onPress={() => router.push(item.href as never)}
              />
            </View>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.sm },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  icon: { width: 26 },
  flex: { flex: 1 },
});

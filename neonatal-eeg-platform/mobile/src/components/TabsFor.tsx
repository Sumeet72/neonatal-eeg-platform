/**
 * Bottom tabs for one kind of account, with the sign-in and role check that
 * every tab layout needs. Screens listed in `hidden` open from inside a tab.
 */

import { Ionicons } from '@expo/vector-icons';
import { Redirect, Tabs } from 'expo-router';
import * as React from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import type { AuthRole } from '@/auth/types';
import { homeFor } from '@/lib/roles';
import { useTokens } from '@/theme/ThemeProvider';

export interface TabSpec {
  name: string;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  badge?: number;
}

export function TabsFor({ role, tabs, hidden }: { role: AuthRole; tabs: TabSpec[]; hidden: string[] }) {
  const { status, session } = useAuth();
  const { colors } = useTokens();
  if (status === 'restoring') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primaryPressed} />
      </View>
    );
  }
  if (status !== 'authenticated') return <Redirect href="/welcome" />;
  if (session?.role !== role) return <Redirect href={homeFor(session?.role) as never} />;
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primaryPressed,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      {tabs.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarBadge: t.badge ? t.badge : undefined,
            tabBarIcon: ({ color, size }) => <Ionicons name={t.icon} size={size} color={color} />,
          }}
        />
      ))}
      {hidden.map((name) => (
        <Tabs.Screen key={name} name={name} options={{ href: null }} />
      ))}
    </Tabs>
  );
}

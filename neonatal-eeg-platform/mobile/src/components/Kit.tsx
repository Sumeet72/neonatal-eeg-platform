/**
 * Building blocks for the server-connected screens: panels, list rows, choices,
 * tick boxes, phone numbers, tabs and action messages.
 */

import { Ionicons } from '@expo/vector-icons';
import * as React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import type { Action } from '@/lib/server';
import { radius, spacing } from '@/theme/tokens';
import { useTokens } from '@/theme/ThemeProvider';
import { AppText } from './AppText';
import { Badge, BadgeTone, Chip } from './Badge';
import { NoticeBox } from './Banner';
import { Card } from './Card';
import { TextField } from './Inputs';

/** A card with a title, an optional note and an optional action on the right. */
export function Panel({
  title,
  note,
  right,
  children,
  accent,
}: {
  title?: string;
  note?: string;
  right?: React.ReactNode;
  children?: React.ReactNode;
  accent?: 'accent' | 'highlight';
}) {
  return (
    <Card accent={accent ?? 'none'}>
      <View style={styles.gap}>
        {title || right ? (
          <View style={styles.head}>
            <View style={styles.flex}>
              {title ? <AppText variant="h3">{title}</AppText> : null}
              {note ? (
                <AppText variant="small" tone="muted">
                  {note}
                </AppText>
              ) : null}
            </View>
            {right}
          </View>
        ) : null}
        {children}
      </View>
    </Card>
  );
}

/** The first letter in a soft circle, as on the website. */
export function Avatar({ name, size = 40 }: { name?: string | null; size?: number }) {
  const { colors } = useTokens();
  return (
    <View
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accentSoft }]}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <AppText variant="bodyStrong" style={{ color: colors.accentText, fontSize: size * 0.42 }}>
        {(name || '?').trim().charAt(0).toUpperCase()}
      </AppText>
    </View>
  );
}

/** One item in a list: a title, lines of detail, a badge and buttons underneath. */
export function Row({
  title,
  lines = [],
  badge,
  avatar,
  children,
  onPress,
  highlight,
}: {
  title: string;
  lines?: (string | null | undefined | false)[];
  badge?: { label: string; tone?: BadgeTone };
  avatar?: string | null;
  children?: React.ReactNode;
  onPress?: () => void;
  highlight?: 'danger' | 'warning';
}) {
  const { colors } = useTokens();
  const body = (
    <View
      style={[
        styles.row,
        { borderColor: highlight ? colors[highlight] : colors.border },
        highlight ? { backgroundColor: highlight === 'danger' ? colors.dangerSoft : colors.warningSoft } : null,
      ]}
    >
      <View style={styles.rowTop}>
        {avatar !== undefined ? <Avatar name={avatar} size={36} /> : null}
        <View style={styles.flex}>
          <AppText variant="bodyStrong">{title}</AppText>
          {lines.filter(Boolean).map((line, i) => (
            <AppText key={i} variant="small" tone="muted">
              {line as string}
            </AppText>
          ))}
        </View>
        {badge ? <Badge label={badge.label} tone={badge.tone ?? 'neutral'} /> : null}
        {onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textFaint} /> : null}
      </View>
      {children ? <View style={styles.rowActions}>{children}</View> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
      {body}
    </Pressable>
  );
}

/** Buttons side by side that wrap on a narrow phone. */
export function Actions({ children }: { children: React.ReactNode }) {
  return <View style={styles.actions}>{children}</View>;
}

/** A labelled single choice shown as chips. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  error,
}: {
  label: string;
  value: T | '';
  options: [T, string][];
  onChange: (v: T) => void;
  error?: string;
}) {
  return (
    <View style={styles.choice}>
      <AppText variant="small" style={styles.strong}>
        {label}
      </AppText>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map(([key, text]) => (
          <Chip key={key} label={text} selected={value === key} onPress={() => onChange(key)} />
        ))}
      </View>
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

/** A tick box with its sentence. */
export function Tick({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: string }) {
  const { colors } = useTokens();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={children}
      onPress={() => onChange(!checked)}
      style={styles.tick}
    >
      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={22} color={colors.primaryPressed} />
      <AppText variant="small" style={styles.flex}>
        {children}
      </AppText>
    </Pressable>
  );
}

/** Tabs inside one screen. */
export function Segments<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <View style={styles.chips} accessibilityRole="tablist">
      {options.map(([key, text]) => (
        <Chip key={key} label={text} selected={value === key} onPress={() => onChange(key)} />
      ))}
    </View>
  );
}

/** The error or the success message of the last action. */
export function Feedback({ act }: { act: Pick<Action, 'error' | 'done'> }) {
  if (act.error) return <NoticeBox tone="danger">{act.error}</NoticeBox>;
  if (act.done) return <NoticeBox tone="success">{act.done}</NoticeBox>;
  return null;
}

/** Facts as label and value pairs. */
export function Facts({ rows }: { rows: [string, string | number | null | undefined][] }) {
  const { colors } = useTokens();
  return (
    <View>
      {rows.map(([label, value]) => (
        <View key={label} style={[styles.fact, { borderBottomColor: colors.border }]}>
          <AppText variant="small" tone="muted" style={styles.factLabel}>
            {label}
          </AppText>
          <AppText variant="small" style={styles.factValue}>
            {value === null || value === undefined || value === '' ? 'Not given' : String(value)}
          </AppText>
        </View>
      ))}
    </View>
  );
}

export function Muted({ children }: { children: React.ReactNode }) {
  return (
    <AppText variant="small" tone="muted">
      {children}
    </AppText>
  );
}

interface Country {
  code: string;
  name: string;
  dial: string;
  example: string;
}
let countryCache: Country[] | null = null;

/** Turns "+91 9876543210" into the form's country and number. */
function split(initial: string, countries: Country[]): [string, string] {
  const known = countries.find((c) => c.dial && initial.startsWith(`+${c.dial} `));
  if (known) return [known.code, initial.slice(known.dial.length + 2)];
  return initial ? ['ZZ', initial] : ['IN', ''];
}

/**
 * Phone number with its country, sent as "IN:98765 43210" the way the website does.
 * `onChange` receives that text, or "" when the number is empty.
 */
export function PhoneField({
  label = 'Phone number',
  initial = '',
  onChange,
  error,
  base,
}: {
  label?: string;
  initial?: string;
  onChange: (value: string) => void;
  error?: string;
  base?: string;
}) {
  const [countries, setCountries] = React.useState<Country[]>(countryCache ?? []);
  const [country, setCountry] = React.useState('IN');
  const [number, setNumber] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const emit = (c: string, n: string) => onChange(n.trim() ? `${c}:${n.trim()}` : '');

  React.useEffect(() => {
    let alive = true;
    const apply = (list: Country[]) => {
      if (!alive) return;
      setCountries(list);
      const [c, n] = split(initial, list);
      setCountry(c);
      setNumber(n);
      onChange(n.trim() ? `${c}:${n.trim()}` : '');
    };
    if (countryCache) apply(countryCache);
    else
      api<{ countries: Country[] }>('/auth/settings', { base })
        .then((s) => {
          countryCache = s.countries;
          apply(s.countries);
        })
        .catch(() => apply([{ code: 'IN', name: 'India', dial: '91', example: '98765 43210' }]));
    return () => {
      alive = false;
    };
    // onChange is the parent's state setter; reloading on its identity would reset the field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, base]);

  const current = countries.find((c) => c.code === country);
  return (
    <View style={styles.choice}>
      <TextField
        label={label}
        value={number}
        onChangeText={(v) => {
          setNumber(v);
          emit(country, v);
        }}
        keyboardType="phone-pad"
        placeholder={current?.example || 'Phone number'}
        hint={`Country: ${current ? `${current.name}${current.dial ? ` (+${current.dial})` : ''}` : country}`}
        error={error}
      />
      <Pressable accessibilityRole="button" onPress={() => setOpen(!open)}>
        <AppText variant="small" tone="primary" style={styles.strong}>
          {open ? 'Hide countries' : 'Change country'}
        </AppText>
      </Pressable>
      {open ? (
        <View style={styles.chips}>
          {countries.map((c) => (
            <Chip
              key={c.code}
              label={c.dial ? `${c.name} +${c.dial}` : c.name}
              selected={c.code === country}
              onPress={() => {
                setCountry(c.code);
                setOpen(false);
                emit(c.code, number);
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Shown on server-only screens while the demonstration is open. */
export function NeedsServer() {
  return (
    <NoticeBox title="Needs the NeuroAI server" tone="warning">
      This part works only when you sign in with a real account. Sign out and sign in with the server address from the START window.
    </NoticeBox>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: spacing.md },
  strong: { fontWeight: '700' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  row: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choice: { gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tick: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', paddingVertical: 4 },
  fact: { flexDirection: 'row', gap: spacing.md, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  factLabel: { flex: 2 },
  factValue: { flex: 3, textAlign: 'right' },
});

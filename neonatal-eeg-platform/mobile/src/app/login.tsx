/**
 * Sign in, create an account, confirm the email code and reset a forgotten
 * password — the same steps as the website, against the same server.
 *
 * Doctors, parents and the administrator all sign in here. The password is
 * never stored on the phone. "Open the demonstration" starts a labelled local
 * doctor session with fictional data when no server is running.
 */

import * as React from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { api, ApiError, normaliseServer, savedServer } from '@/api/client';
import { useLocalSearchParams } from 'expo-router';

import { useAuth } from '@/auth/AuthProvider';
import { AppText } from '@/components/AppText';
import { Disclaimer, NoticeBox } from '@/components/Banner';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Inputs';
import { Choice, PhoneField } from '@/components/Kit';
import { APP_ENV } from '@/config/env';
import { spacing, radius } from '@/theme/tokens';
import { useTokens } from '@/theme/ThemeProvider';

type Step = 'login' | 'register' | 'verify' | 'forgot' | 'reset' | 'waiting';
const TITLES: Record<Step, string> = {
  login: 'Sign in',
  register: 'Create an account',
  verify: 'Enter your code',
  forgot: 'Forgot password',
  reset: 'Choose a new password',
  waiting: 'Waiting for approval',
};
const SUBMIT: Record<Step, string> = {
  login: 'Sign in',
  register: 'Create account',
  verify: 'Confirm email',
  forgot: 'Send code',
  reset: 'Change password',
  waiting: '',
};

export default function LoginScreen() {
  const { colors } = useTokens();
  const { signIn } = useAuth();

  const [server, setServer] = React.useState(APP_ENV.defaultServer);
  // START fills in the address by itself; the box shows only when it is missing or the person wants to change it.
  const [editServer, setEditServer] = React.useState(!APP_ENV.defaultServer);
  // The welcome screen's "Get started" opens this screen on account creation.
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const [step, setStep] = React.useState<Step>(mode === 'register' ? 'register' : 'login');
  const [role, setRole] = React.useState<'parent' | 'doctor'>('parent');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [again, setAgain] = React.useState('');
  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [doctor, setDoctor] = React.useState({ registration_number: '', specialty: '', clinic_name: '', qualification: '', clinic_address: '' });
  const [info, setInfo] = React.useState('');
  const [mailReady, setMailReady] = React.useState(true);
  const [wait, setWait] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [fields, setFields] = React.useState<Record<string, string>>({});
  const [submitting, setSubmitting] = React.useState<'live' | 'demo' | null>(null);

  React.useEffect(() => {
    savedServer().then((value) => {
      if (value) {
        setServer((current) => current || value);
        setEditServer(false);
      }
    });
  }, []);

  React.useEffect(() => {
    if (!wait) return undefined;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const base = () => normaliseServer(server);
  const post = (path: string, json: unknown) => api(`/auth/${path}`, { base: base(), json, quiet401: true });
  const show = (next: Step, text = '') => {
    setStep(next);
    setInfo(text);
    setAgain('');
    setCode('');
    setError(null);
    setFields({});
    if (next === 'verify' || next === 'reset') {
      api<{ email_ready: boolean }>('/auth/settings', { base: base() })
        .then((s) => setMailReady(s.email_ready))
        .catch(() => undefined);
    }
  };

  const login = async () => {
    try {
      await signIn({ email, password, server });
      setPassword('');
    } catch (cause) {
      const code = (cause as ApiError).code;
      if (code === 'pending_email') show('verify', 'Your email address is not confirmed yet. Use "Send a new code" if the old one has expired.');
      else if (code === 'pending_approval') show('waiting');
      else throw cause;
    }
  };

  async function handleSubmit() {
    setError(null);
    setFields({});
    setSubmitting('live');
    try {
      if (step === 'login') await login();
      else if (step === 'register') {
        if (password !== again) throw Object.assign(new Error('The two passwords are different.'), { fields: { confirm_password: 'The two passwords are different.' } });
        await post('register', { name, role, email: email.trim(), phone, password, confirm_password: again, ...(role === 'doctor' ? doctor : {}) });
        setWait(60);
        show('verify', `We sent a 6-digit code to ${email.trim()}. It works for 10 minutes.`);
      } else if (step === 'verify') {
        const done = await post('verify', { email: email.trim(), password, code });
        if ((done as { status?: string }).status === 'active') await login();
        else show('waiting');
      } else if (step === 'forgot') {
        await post('forgot', { email: email.trim() });
        setWait(60);
        setPassword('');
        show('reset', `If ${email.trim()} has an account, a 6-digit code is on its way.`);
      } else if (step === 'reset') {
        if (password !== again) throw Object.assign(new Error('The two passwords are different.'), { fields: { confirm_password: 'The two passwords are different.' } });
        await post('reset', { email: email.trim(), password, confirm_password: again, code });
        setPassword('');
        show('login', 'Password changed. Sign in with your new password.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That did not work.');
      setFields((cause as ApiError).fields ?? {});
    } finally {
      setSubmitting(null);
    }
  }

  async function resend() {
    setError(null);
    try {
      await post(step === 'reset' ? 'forgot' : 'resend', { email: email.trim() });
      setWait(60);
      setInfo('A new code is on its way.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The code could not be sent.');
    }
  }

  async function handleDemo() {
    setError(null);
    setSubmitting('demo');
    try {
      await signIn({ email: 'demo.doctor@neuroai.local', password: 'demo' });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to start the demo.';
      setError(message);
      Alert.alert('Demo', message);
    } finally {
      setSubmitting(null);
    }
  }

  const coded = step === 'verify' || step === 'reset';
  const fresh = step === 'register' || step === 'reset';
  const gap = <View style={styles.spacer} />;
  const field = (key: keyof typeof doctor, label: string, placeholder = '') => (
    <>
      {gap}
      <TextField
        label={label}
        value={doctor[key]}
        placeholder={placeholder}
        error={fields[key]}
        onChangeText={(v) => setDoctor({ ...doctor, [key]: v })}
      />
    </>
  );

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.brandRow}>
          <View style={[styles.logo, { backgroundColor: colors.primaryPressed }]}>
            <AppText variant="h2" tone="onPrimary">
              N
            </AppText>
          </View>
          <AppText variant="h1">
            NeuroAI
            <AppText variant="h1" tone="highlight">
              .
            </AppText>
          </AppText>
        </View>

        <AppText variant="eyebrow" tone="muted" style={styles.eyebrow}>
          NEONATAL EEG · DOCTORS AND PARENTS
        </AppText>
        <AppText variant="body" tone="muted" style={styles.intro}>
          Doctors review EEG recordings and write reports. Parents read approved reports, message the
          doctor and book appointments. Everything comes from the NeuroAI server on the laptop.
        </AppText>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border, shadowColor: colors.shadowColor },
          ]}
        >
          <AppText variant="h2" style={styles.cardHeading}>
            {TITLES[step]}
          </AppText>
          {info ? <NoticeBox tone="success">{info}</NoticeBox> : null}
          {coded && !mailReady ? (
            <NoticeBox tone="warning" title="Email is not set up on this server">
              The code is printed in the black server window on the laptop instead.
            </NoticeBox>
          ) : null}

          {editServer || !server ? (
            <>
              <TextField
                label="Server address"
                value={server}
                onChangeText={setServer}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                placeholder="192.168.1.5:8000"
              />
              <AppText variant="caption" tone="muted">
                Shown in the START window on the laptop as “Server for the phone app”.
              </AppText>
            </>
          ) : (
            <View style={styles.links}>
              <AppText variant="caption" tone="faint">
                Connected to the NeuroAI server on the laptop.
              </AppText>
              <Button label="Change" variant="ghost" size="sm" fullWidth={false} onPress={() => setEditServer(true)} />
            </View>
          )}

          {step === 'waiting' ? (
            <>
              {gap}
              <AppText variant="body">
                Your email address is confirmed. An administrator checks every doctor&apos;s registration before the account
                opens. You will get an email when it is ready.
              </AppText>
              <Button label="Back to sign in" variant="secondary" onPress={() => show('login')} style={styles.button} />
            </>
          ) : (
            <>
              {step === 'register' ? (
                <>
                  {gap}
                  <Choice
                    label="Account type"
                    value={role}
                    options={[
                      ['parent', 'I am a parent'],
                      ['doctor', 'I am a doctor'],
                    ]}
                    onChange={setRole}
                  />
                  {gap}
                  <TextField label="Full name" value={name} onChangeText={setName} autoComplete="name" error={fields.name} />
                </>
              ) : null}
              {!coded ? (
                <>
                  {gap}
                  <TextField
                    label="Email address"
                    value={email}
                    onChangeText={(v) => setEmail(v.trim())}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    placeholder="you@example.com"
                    error={fields.email}
                  />
                </>
              ) : null}
              {step === 'register' ? (
                <>
                  {gap}
                  <PhoneField onChange={setPhone} error={fields.phone} base={(() => { try { return base(); } catch { return undefined; } })()} />
                </>
              ) : null}
              {coded ? (
                <>
                  {gap}
                  <TextField
                    label="6-digit code"
                    value={code}
                    onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
                    keyboardType="number-pad"
                    autoComplete="one-time-code"
                    error={fields.code}
                  />
                </>
              ) : null}
              {step !== 'forgot' ? (
                <>
                  {gap}
                  <TextField
                    label={step === 'reset' ? 'New password' : 'Password'}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    autoComplete={fresh ? 'new-password' : 'password'}
                    hint={fresh ? '8 or more characters, with a letter and a number.' : undefined}
                    error={fields.password}
                  />
                </>
              ) : null}
              {fresh ? (
                <>
                  {gap}
                  <TextField label="Confirm password" value={again} onChangeText={setAgain} secureTextEntry error={fields.confirm_password} />
                </>
              ) : null}
              {step === 'register' && role === 'doctor' ? (
                <>
                  {field('registration_number', 'Medical registration number')}
                  {field('specialty', 'Specialty', 'e.g. Neonatology')}
                  {field('clinic_name', 'Clinic or hospital')}
                  {field('qualification', 'Qualification', 'e.g. MBBS, MD')}
                  {field('clinic_address', 'Clinic address')}
                </>
              ) : null}

              {error ? (
                <AppText variant="small" tone="danger" style={styles.error} accessibilityRole="alert">
                  {error}
                </AppText>
              ) : null}

              <Button
                label={SUBMIT[step]}
                icon={step === 'login' ? 'log-in-outline' : undefined}
                onPress={handleSubmit}
                loading={submitting === 'live'}
                disabled={submitting !== null}
                style={styles.button}
              />
            </>
          )}

          <View style={styles.links}>
            {step === 'login' ? (
              <>
                <Button label="Create an account" variant="ghost" size="sm" fullWidth={false} onPress={() => show('register')} />
                <Button label="Forgot password?" variant="ghost" size="sm" fullWidth={false} onPress={() => show('forgot')} />
              </>
            ) : null}
            {coded ? (
              <Button
                label={wait ? `Send a new code in ${wait} s` : 'Send a new code'}
                variant="ghost"
                size="sm"
                fullWidth={false}
                disabled={wait > 0}
                onPress={resend}
              />
            ) : null}
            {step !== 'login' && step !== 'waiting' ? (
              <Button label="Back to sign in" variant="ghost" size="sm" fullWidth={false} onPress={() => show('login')} />
            ) : null}
          </View>
        </View>

        <NoticeBox tone="info" title="No server running?">
          Try the doctor screens with labelled demonstration data. Nothing is uploaded or analysed.
        </NoticeBox>
        <Button
          label="Open the demonstration"
          variant="secondary"
          icon="flask-outline"
          onPress={handleDemo}
          loading={submitting === 'demo'}
          disabled={submitting !== null}
        />

        <Disclaimer />
        <AppText variant="caption" tone="faint" center>
          Research prototype. Not a certified medical device and not for diagnosis.
        </AppText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrow: { marginTop: spacing.sm },
  intro: { marginBottom: spacing.md },
  card: {
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.xs,
    marginTop: spacing.sm,
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 2,
  },
  cardHeading: { marginBottom: spacing.sm },
  spacer: { height: spacing.sm },
  error: { fontWeight: '600', marginTop: spacing.sm },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: spacing.xs },
  button: { marginTop: spacing.md, marginBottom: spacing.xs },
});

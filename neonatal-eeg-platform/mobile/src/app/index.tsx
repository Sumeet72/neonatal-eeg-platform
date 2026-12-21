/**
 * Entry route — sends the user to sign in, or to the first screen of their account.
 */

import { Redirect } from 'expo-router';

import { useAuth } from '@/auth/AuthProvider';
import { homeFor } from '@/lib/roles';
import { LoadingState } from '@/components/States';
import { View } from 'react-native';

export default function Index() {
  const { status, session } = useAuth();

  if (status === 'restoring') {
    return (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <LoadingState title="Starting NeuroAI…" description="Restoring your saved session." />
      </View>
    );
  }

  return <Redirect href={(session ? homeFor(session.role) : '/login') as never} />;
}

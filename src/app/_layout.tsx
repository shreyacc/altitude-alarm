import { Stack } from 'expo-router';

import { ProProvider } from '@/pro/ProProvider';

export default function RootLayout() {
  return (
    <ProProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="alarm" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="stats" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="quotes" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="themes" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="pro" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      </Stack>
    </ProProvider>
  );
}

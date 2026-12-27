import { PermissionsAndroid, Platform } from 'react-native';

/** Android 13+ asks before an app may post notifications; the ringing alarm needs one. */
export async function ensureNotificationPermission() {
  if (Platform.OS === 'android' && Platform.Version >= 33) {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }
}

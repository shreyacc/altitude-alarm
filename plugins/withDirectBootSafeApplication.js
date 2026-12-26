/**
 * After a reboot, Android can start the app before the user unlocks the phone ("direct boot")
 * so the alarm can resume ringing. React Native's startup reads credential-encrypted storage,
 * which isn't available until the first unlock, so it crashes the whole process.
 *
 * This plugin makes MainApplication skip React Native setup while the user is locked (only the
 * alarm runs then; it uses device-protected storage) and finish setup on ACTION_USER_UNLOCKED.
 */
const { withMainApplication } = require('expo/config-plugins');

const MARKER = '// [altitude-alarm] direct-boot guard';

function patch(src) {
  if (src.includes(MARKER)) return src;
  if (!src.includes('super.onCreate()\n')) {
    throw new Error('withDirectBootSafeApplication: could not find super.onCreate() in MainApplication');
  }

  src = src.replace(
    'super.onCreate()\n',
    `super.onCreate()
    ${MARKER}
    if (!getSystemService(android.os.UserManager::class.java).isUserUnlocked) {
      registerReceiver(object : android.content.BroadcastReceiver() {
        override fun onReceive(c: android.content.Context, i: android.content.Intent) {
          unregisterReceiver(this)
          finishAppInit()
        }
      }, android.content.IntentFilter(android.content.Intent.ACTION_USER_UNLOCKED))
      return
    }
    finishAppInit()
  }

  private var appInitDone = false

  private fun finishAppInit() {
    if (appInitDone) return
    appInitDone = true
`,
  );

  src = src.replace(
    'ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)',
    'if (appInitDone) ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)',
  );
  return src;
}

module.exports = function withDirectBootSafeApplication(config) {
  return withMainApplication(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') {
      throw new Error('withDirectBootSafeApplication expects a Kotlin MainApplication');
    }
    cfg.modResults.contents = patch(cfg.modResults.contents);
    return cfg;
  });
};

package expo.modules.altitudealarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log

/**
 * Foreground service that rings until the FloorDetector says the target floor was reached
 * (plus cooldown), or the user completes the emergency override.
 *
 * Ringing state is persisted in AlarmStore so a reboot mid-alarm resumes ringing (BootReceiver),
 * using the same starting pressure.
 */
class RingingService : Service() {

  private lateinit var store: AlarmStore
  private val handler = Handler(Looper.getMainLooper())

  private var running = false
  private var player: MediaPlayer? = null
  private var tone: ToneGenerator? = null
  private var vibrator: Vibrator? = null
  private var wakeLock: PowerManager.WakeLock? = null
  private var detector: FloorDetector? = null

  /**
   * Debug builds ring silently (the sound plays at volume 0, the alarm volume is left alone) so
   * testing isn't deafening.
   */
  private val soundMuted: Boolean by lazy { RingingActivity.isDebuggable(this) }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    store = AlarmStore(this)
    createChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_EMERGENCY_STOP -> {
        finishRinging(reason = intent.getStringExtra(EXTRA_REASON) ?: AlarmStore.STOP_EMERGENCY)
        return START_NOT_STICKY
      }
      ACTION_REPOST -> {
        if (running) notificationManager().notify(NOTIFICATION_ID, buildNotification())
        return START_STICKY
      }
    }

    // ACTION_RESUME, or a null intent when the system restarts us after killing the process.
    val ringing = store.loadRinging()
    if (ringing == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    if (!goForeground()) {
      // Couldn't enter the foreground; nothing more we can do from here.
      stopSelf()
      return START_NOT_STICKY
    }
    if (running) teardown()
    begin(ringing)
    return START_STICKY
  }

  override fun onDestroy() {
    // If we're killed while ringing, keep the persisted state so we resume (sticky restart / boot).
    if (running) teardown()
    super.onDestroy()
  }

  // ---------------------------------------------------------------------------

  private fun begin(r: AlarmStore.Ringing) {
    running = true
    Log.i(TAG, "Ringing started: diff=${r.floorDiffMeters}m cooldown=${r.cooldownSeconds}s test=${r.isTest} resumedBase=${r.basePressure}")

    wakeLock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AltitudeAlarm:ringing")
      .apply { acquire(WAKE_LOCK_TIMEOUT_MS) }

    startSound(r)
    startVibration()
    if (!soundMuted) handler.post(volumeEnforcer)

    val d = FloorDetector(
      context = this,
      floorDiffMeters = r.floorDiffMeters,
      cooldownMs = r.cooldownSeconds * 1000L,
      basePressure = r.basePressure,
      onBaseCaptured = { store.setBasePressure(it); RingingState.update { s -> s.copy(baseCaptured = true) } },
      onUpdate = { progress, required, left ->
        RingingState.update { it.copy(progressMeters = progress, requiredMeters = required, cooldownLeftMs = left) }
      },
      onReached = { handler.post { finishRinging(reason = AlarmStore.STOP_TARGET) } },
    )
    detector = d
    RingingState.update {
      RingingState.Status(
        active = true,
        sensorAvailable = d.isAvailable,
        baseCaptured = r.basePressure != null,
        directionDown = d.directionDown,
        requiredMeters = d.requiredMeters,
      )
    }
    d.start()

    // Best effort: open the alarm screen directly. When Android blocks this from the background,
    // the full-screen notification opens it instead.
    try {
      startActivity(RingingActivity.intent(this))
    } catch (e: Exception) {
      Log.d(TAG, "Direct activity start blocked; relying on full-screen intent")
    }
  }

  private fun teardown() {
    running = false
    handler.removeCallbacks(volumeEnforcer)
    handler.removeCallbacks(rampStep)
    detector?.stop(); detector = null
    player?.run { try { stop() } catch (_: Exception) {}; release() }; player = null
    tone?.release(); tone = null
    handler.removeCallbacks(toneLoop)
    vibrator?.cancel(); vibrator = null
    restoreVolume()
    wakeLock?.let { if (it.isHeld) it.release() }; wakeLock = null
  }

  /** Idempotent: the saved volume is removed once restored. */
  private fun restoreVolume() {
    store.takeOriginalVolume()?.let { v ->
      try { audioManager().setStreamVolume(AudioManager.STREAM_ALARM, v, 0) } catch (_: Exception) {}
    }
  }

  private fun finishRinging(reason: String) {
    val s = RingingState.status
    Log.i(TAG, "Ringing stopped: reason=$reason progress=${s.progressMeters}m required=${s.requiredMeters}m")
    // The alarm itself already moved on to its next ring when it fired (AlarmScheduler.onFired).
    val ringing = store.loadRinging()
    store.clearRinging()
    if (running) teardown()
    // Also covers a session whose process was killed (force-stop, crash) before it could restore.
    restoreVolume()

    // Logged before the alarm screen hears that ringing stopped, so it shows the new streak.
    if (ringing != null && !ringing.isTest) {
      store.appendWake(
        AlarmStore.Wake(ringing.alarmId, ringing.startedAt, System.currentTimeMillis(), reason, ringing.cooldownSeconds)
      )
      if (reason == AlarmStore.STOP_EMERGENCY) Streaks.freezeIfUseful(this, ringing.startedAt)
    }
    RingingState.update {
      RingingState.Status(active = false, lastStopReason = reason, lastWasTest = ringing?.isTest ?: false)
    }
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  // ---- Sound / vibration ------------------------------------------------------

  private fun startSound(r: AlarmStore.Ringing) {
    val custom = Sounds.file(this, r.sound)
    if (r.sound != null && custom == null) Log.w(TAG, "Alarm sound ${r.sound} is missing; using the phone's alarm sound")
    val mp = custom?.let { f -> preparePlayer { setDataSource(f.path) } }
      ?: preparePlayer { setDataSource(this@RingingService, defaultAlarmUri()) }
    rampStartedAt = r.startedAt
    rampMs = r.rampSeconds * 1000L

    if (soundMuted) {
      // Plays at volume 0, so the whole path runs (and shows in logs) without a sound.
      Log.i(TAG, "Debug build: alarm sound muted. Playing ${custom?.name ?: "the default alarm sound"} at volume 0, ramp ${r.rampSeconds}s")
    } else {
      val am = audioManager()
      store.saveOriginalVolume(am.getStreamVolume(AudioManager.STREAM_ALARM))
      forceMaxVolume()
    }

    if (mp == null) {
      // E.g. ringtone stored in credential-encrypted storage before first unlock: fall back to a tone.
      if (soundMuted) return
      Log.w(TAG, "No playable alarm sound, using ToneGenerator")
      tone = ToneGenerator(AudioManager.STREAM_ALARM, ToneGenerator.MAX_VOLUME)
      handler.post(toneLoop)
      return
    }
    player = mp
    applyRampVolume()
    mp.start()
    if (rampMs > 0) handler.postDelayed(rampStep, RAMP_STEP_MS)
  }

  private fun defaultAlarmUri() = RingtoneManager.getActualDefaultRingtoneUri(this, RingtoneManager.TYPE_ALARM)
    ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
    ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)

  /** A looping alarm-stream player with its source set by [source], prepared; null if that fails. */
  private fun preparePlayer(source: MediaPlayer.() -> Unit): MediaPlayer? {
    val mp = MediaPlayer()
    return try {
      mp.setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ALARM)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      )
      mp.source()
      mp.isLooping = true
      mp.prepare()
      mp
    } catch (e: Exception) {
      Log.w(TAG, "MediaPlayer failed: ${e.message}")
      mp.release()
      null
    }
  }

  // ---- Rising volume (Pro) ----------------------------------------------------
  // Only the player's own volume rises; the alarm stream stays at its maximum throughout.

  private var rampStartedAt = 0L
  private var rampMs = 0L

  private fun applyRampVolume(): Float {
    val v = rampVolume(System.currentTimeMillis() - rampStartedAt, rampMs)
    val out = if (soundMuted) 0f else v
    player?.setVolume(out, out)
    if (soundMuted && rampMs > 0) Log.v(TAG, "ramp volume=${"%.2f".format(v)}")
    return v
  }

  private val rampStep = object : Runnable {
    override fun run() {
      if (!running) return
      if (applyRampVolume() < 1f) handler.postDelayed(this, RAMP_STEP_MS)
      else Log.i(TAG, "Alarm sound at full volume")
    }
  }

  private val toneLoop = object : Runnable {
    override fun run() {
      tone?.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, 800)
      if (running) handler.postDelayed(this, 1200)
    }
  }

  private val volumeEnforcer = object : Runnable {
    override fun run() {
      forceMaxVolume()
      if (running) handler.postDelayed(this, VOLUME_CHECK_MS)
    }
  }

  private fun forceMaxVolume() {
    val am = audioManager()
    val max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM)
    if (am.getStreamVolume(AudioManager.STREAM_ALARM) < max) {
      try { am.setStreamVolume(AudioManager.STREAM_ALARM, max, 0) } catch (_: Exception) {}
    }
  }

  private fun startVibration() {
    val v = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      getSystemService(VibratorManager::class.java).defaultVibrator
    } else {
      getSystemService(Vibrator::class.java)
    }
    vibrator = v
    val effect = VibrationEffect.createWaveform(longArrayOf(0, 800, 600), 0)
    @Suppress("DEPRECATION")
    v.vibrate(
      effect,
      AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build(),
    )
  }

  // ---- Foreground notification -----------------------------------------------

  private fun goForeground(): Boolean = try {
    val n = buildNotification()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED)
    } else {
      startForeground(NOTIFICATION_ID, n)
    }
    true
  } catch (e: Exception) {
    Log.e(TAG, "startForeground failed", e)
    false
  }

  private fun buildNotification(): Notification {
    val openScreen = PendingIntent.getActivity(
      this, 0, RingingActivity.intent(this),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    // Android 14+ lets users swipe away foreground-service notifications; put it straight back.
    val repost = PendingIntent.getService(
      this, 1, Intent(this, RingingService::class.java).setAction(ACTION_REPOST),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val down = RingingState.status.directionDown
    return Notification.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setContentTitle("Altitude Alarm")
      .setContentText(if (down) "Go downstairs to stop the alarm" else "Go upstairs to stop the alarm")
      .setCategory(Notification.CATEGORY_ALARM)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setOnlyAlertOnce(true)
      .setContentIntent(openScreen)
      .setFullScreenIntent(openScreen, true)
      .setDeleteIntent(repost)
      .build()
  }

  private fun createChannel() {
    val ch = NotificationChannel(CHANNEL_ID, "Ringing alarm", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Shown while the alarm is ringing"
      setSound(null, null) // the service plays the sound itself on the alarm stream
      enableVibration(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setBypassDnd(true)
    }
    notificationManager().createNotificationChannel(ch)
  }

  private fun notificationManager() = getSystemService(NotificationManager::class.java)
  private fun audioManager() = getSystemService(AudioManager::class.java)

  companion object {
    private const val TAG = "AltitudeAlarm"
    private const val CHANNEL_ID = "altitude_alarm_ringing"
    private const val NOTIFICATION_ID = 4201
    private const val WAKE_LOCK_TIMEOUT_MS = 3 * 60 * 60 * 1000L
    private const val VOLUME_CHECK_MS = 3000L
    private const val RAMP_STEP_MS = 250L

    /**
     * The player volume [elapsedMs] into a ramp of [rampMs]: from a tenth (-20 dB, quiet but
     * audible) to full, evenly in decibels so it sounds like a steady rise.
     */
    fun rampVolume(elapsedMs: Long, rampMs: Long): Float {
      if (rampMs <= 0 || elapsedMs >= rampMs) return 1f
      val t = elapsedMs.coerceAtLeast(0).toDouble() / rampMs
      return Math.pow(10.0, t - 1.0).toFloat()
    }

    const val ACTION_RESUME = "expo.modules.altitudealarm.RESUME"
    const val ACTION_EMERGENCY_STOP = "expo.modules.altitudealarm.EMERGENCY_STOP"
    const val ACTION_REPOST = "expo.modules.altitudealarm.REPOST"

    /** Begin a new ringing session (scheduled alarm or test). */
    fun start(
      context: Context,
      floorDiffMeters: Float,
      cooldownSeconds: Int,
      isTest: Boolean,
      alarmId: String? = null,
      sound: String? = null,
      rampSeconds: Int = 0,
    ) {
      AlarmStore(context).saveRinging(
        AlarmStore.Ringing(
          floorDiffMeters = floorDiffMeters,
          cooldownSeconds = cooldownSeconds,
          isTest = isTest,
          basePressure = null,
          startedAt = System.currentTimeMillis(),
          alarmId = alarmId,
          sound = sound,
          rampSeconds = rampSeconds,
        )
      )
      resume(context)
    }

    /** Continue a persisted ringing session (e.g. after reboot). */
    fun resume(context: Context) {
      context.startForegroundService(Intent(context, RingingService::class.java).setAction(ACTION_RESUME))
    }

    private const val EXTRA_REASON = "reason"

    fun emergencyStop(context: Context, reason: String = AlarmStore.STOP_EMERGENCY) {
      context.startService(
        Intent(context, RingingService::class.java)
          .setAction(ACTION_EMERGENCY_STOP)
          .putExtra(EXTRA_REASON, reason)
      )
    }
  }
}

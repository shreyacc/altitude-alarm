package expo.modules.altitudealarm

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.window.OnBackInvokedDispatcher
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/**
 * Full-screen alarm screen, shown over the lock screen. Plain Android views so it opens
 * instantly without starting React Native. It has no dismiss button: the alarm stops when the
 * service sees the target floor. The only way out is the slow emergency override.
 */
class RingingActivity : Activity() {

  private lateinit var title: TextView
  private lateinit var detail: TextView
  private lateinit var cooldown: TextView
  private lateinit var progress: ProgressBar
  private lateinit var emergency: Button

  private val handler = Handler(Looper.getMainLooper())
  private var emergencyDeadline: Long? = null
  /** This screen has shown the ringing alarm, so it should say how it ended. */
  private var shownRinging = false
  /** Showing the "You're up" screen after the alarm stopped. */
  private var done = false

  private val listener: (RingingState.Status) -> Unit = { render(it) }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setShowWhenLocked(true)
    setTurnScreenOn(true)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      // Swallow back gestures while ringing: leaving this screen doesn't stop the alarm anyway.
      onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
        if (done) finish()
      }
    }

    setContentView(buildLayout())
  }

  override fun onStart() {
    super.onStart()
    RingingState.addListener(listener)
  }

  override fun onStop() {
    RingingState.removeListener(listener)
    super.onStop()
  }

  @Deprecated("Back is intentionally disabled while ringing")
  @Suppress("DEPRECATION")
  override fun onBackPressed() {
    // Ignored while ringing.
    if (done) finish()
  }

  private fun render(s: RingingState.Status) {
    if (!s.active) {
      when {
        done -> {}
        shownRinging -> showDone(s)
        else -> finish() // opened after the alarm had already stopped
      }
      return
    }
    if (done) {
      // Another alarm started while the done screen was up.
      done = false
      handler.removeCallbacks(autoClose)
      emergencyDeadline = null
      window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      setContentView(buildLayout())
    }
    shownRinging = true
    val where = if (s.directionDown) "downstairs" else "upstairs"
    title.text = "Go $where"

    when {
      !s.sensorAvailable -> {
        detail.text = "This phone has no barometer, so the floor can't be detected.\nUse the emergency stop below."
        progress.progress = 0
      }
      !s.baseCaptured -> {
        detail.text = "Measuring where you are now…"
        progress.progress = 0
      }
      else -> {
        val moved = max(0f, s.progressMeters)
        detail.text = String.format("Moved %.1f m of %.1f m", moved, s.requiredMeters)
        progress.progress = if (s.requiredMeters > 0) min(100, (moved / s.requiredMeters * 100).toInt()) else 0
      }
    }

    val left = s.cooldownLeftMs
    cooldown.text = if (left != null) {
      "Target reached. Stay here ${ceil(left / 1000.0).toInt()} s…"
    } else ""
  }

  // ---- Emergency override: a 60-second wait, then a confirm tap ------------------

  private fun onEmergencyClick() {
    val deadline = emergencyDeadline
    val now = System.currentTimeMillis()
    if (deadline == null) {
      emergencyDeadline = now + EMERGENCY_WAIT_MS
      handler.post(emergencyTick)
    } else if (now >= deadline) {
      RingingService.emergencyStop(this)
    }
  }

  private val emergencyTick = object : Runnable {
    override fun run() {
      val deadline = emergencyDeadline ?: return
      val left = deadline - System.currentTimeMillis()
      if (left > 0) {
        emergency.isEnabled = false
        emergency.text = "Emergency stop available in ${ceil(left / 1000.0).toInt()} s"
        handler.postDelayed(this, 250)
      } else {
        emergency.isEnabled = true
        emergency.text = "Tap to stop the alarm (emergency)"
      }
    }
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    super.onDestroy()
  }

  // ---- After it stops: the streak ---------------------------------------------------

  private val autoClose = Runnable { finish() }

  private fun showDone(s: RingingState.Status) {
    if (s.lastStopReason == AlarmStore.STOP_DEBUG) {
      finish()
      return
    }
    done = true
    handler.removeCallbacks(emergencyTick)
    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    setContentView(
      buildDoneLayout(
        reachedFloor = s.lastStopReason == AlarmStore.STOP_TARGET,
        wasTest = s.lastWasTest,
        streak = Streaks.current(this),
      )
    )
    handler.postDelayed(autoClose, DONE_SCREEN_MS)
  }

  private fun days(n: Int) = if (n == 1) "1 day" else "$n days"

  private fun buildDoneLayout(reachedFloor: Boolean, wasTest: Boolean, streak: Streaks.Streak): LinearLayout {
    val background: String
    val heading: String
    val body: String?
    val frozen = !wasTest && !reachedFloor && streak.today == Streaks.Day.FROZEN
    when {
      wasTest -> {
        background = "#0B5CAD"
        heading = "Test finished"
        body = if (reachedFloor) "It stopped when you reached the floor. Your alarms work the same way."
        else "Stopped with the emergency button."
      }
      reachedFloor -> {
        background = "#1B5E20"
        heading = "You're up!"
        body = null
      }
      frozen -> {
        background = "#01579B"
        heading = "Streak saved"
        body = "You used the emergency stop, so a streak freeze covered today. " + when (streak.freezesLeft) {
          0 -> "That was your last one this month."
          1 -> "You have 1 left this month."
          else -> "You have ${streak.freezesLeft} left this month."
        }
      }
      else -> {
        background = "#37474F"
        heading = "Alarm stopped"
        body = if (AlarmStore(this).proActive && streak.freezesLeft == 0) {
          "You used the emergency stop and have no streak freezes left this month, so your streak " +
            "starts again with your next alarm."
        } else {
          "You used the emergency stop, so your streak starts again with your next alarm."
        }
      }
    }

    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(Color.parseColor(background))
      setPadding(dp(32), dp(64), dp(32), dp(48))
    }
    fun text(value: String, size: Float, bold: Boolean = false, color: Int = Color.WHITE, top: Int = 0) =
      TextView(this).apply {
        text = value
        textSize = size
        if (bold) setTypeface(typeface, Typeface.BOLD)
        setTextColor(color)
        gravity = Gravity.CENTER
        setPadding(0, dp(top), 0, 0)
      }

    root.addView(text(heading, 40f, bold = true))
    if (frozen || (!wasTest && reachedFloor)) {
      root.addView(text(streak.current.toString(), 96f, bold = true, top = 24))
      root.addView(text("day streak", 22f))
    }
    if (!wasTest && reachedFloor) {
      val best = when {
        streak.best > streak.current -> "Best: ${days(streak.best)}"
        streak.current > 1 -> "Your best streak yet"
        else -> "Get up for your next alarm to keep it going"
      }
      root.addView(text(best, 18f, color = Color.parseColor("#C8E6C9"), top = 16))
    }
    if (body != null) root.addView(text(body, 20f, top = 24))
    if (!wasTest && !reachedFloor && !frozen && streak.best > 0) {
      root.addView(text("Best so far: ${days(streak.best)}", 18f, color = Color.parseColor("#CFD8DC"), top = 16))
    }
    // A morning quote for walking it off (a test ring shows one too, as a preview).
    if (reachedFloor) {
      Quotes.pick(this)?.let { quote ->
        root.addView(
          text("\u201C$quote\u201D", 22f, top = 48).apply {
            setTypeface(typeface, Typeface.ITALIC)
            setLineSpacing(0f, 1.15f)
          }
        )
      }
    }
    root.addView(android.view.View(this), LinearLayout.LayoutParams(0, 0, 1f))
    val close = Button(this).apply {
      text = "Done"
      isAllCaps = false
      textSize = 18f
      setTypeface(typeface, Typeface.BOLD)
      backgroundTintList = ColorStateList.valueOf(Color.WHITE)
      setTextColor(Color.parseColor(background))
      setOnClickListener { finish() }
    }
    root.addView(close, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    return root
  }

  // ---- Layout -------------------------------------------------------------------

  private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

  private fun buildLayout(): LinearLayout {
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(Color.parseColor("#B71C1C"))
      setPadding(dp(32), dp(64), dp(32), dp(48))
    }
    title = TextView(this).apply {
      textSize = 40f
      setTypeface(typeface, Typeface.BOLD)
      setTextColor(Color.WHITE)
      gravity = Gravity.CENTER
      text = "Go downstairs"
    }
    detail = TextView(this).apply {
      textSize = 20f
      setTextColor(Color.WHITE)
      gravity = Gravity.CENTER
      setPadding(0, dp(24), 0, dp(16))
    }
    progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
      max = 100
      minimumHeight = dp(12)
    }
    cooldown = TextView(this).apply {
      textSize = 22f
      setTypeface(typeface, Typeface.BOLD)
      setTextColor(Color.parseColor("#FFF59D"))
      gravity = Gravity.CENTER
      setPadding(0, dp(24), 0, dp(24))
    }
    val spacer = android.view.View(this)
    emergency = Button(this).apply {
      text = "Emergency stop"
      isAllCaps = false
      setOnClickListener { onEmergencyClick() }
    }

    root.addView(title)
    root.addView(detail)
    root.addView(progress, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(12)))
    root.addView(cooldown)
    root.addView(spacer, LinearLayout.LayoutParams(0, 0, 1f))
    if (isDebuggable(this)) {
      // Debug builds only: stop instantly while testing.
      val debugStop = Button(this).apply {
        text = "Stop now (debug · sound muted)"
        isAllCaps = false
        setOnClickListener { RingingService.emergencyStop(this@RingingActivity, reason = AlarmStore.STOP_DEBUG) }
      }
      root.addView(debugStop, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    }
    root.addView(emergency, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    return root
  }

  companion object {
    private const val EMERGENCY_WAIT_MS = 60_000L
    /** The done screen closes by itself after this. */
    private const val DONE_SCREEN_MS = 60_000L

    fun isDebuggable(context: Context): Boolean =
      (context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0

    fun intent(context: Context): Intent =
      Intent(context, RingingActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)
  }
}

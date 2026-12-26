package expo.modules.altitudealarm

import android.app.Activity
import android.content.Context
import android.content.Intent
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

  private val listener: (RingingState.Status) -> Unit = { render(it) }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setShowWhenLocked(true)
    setTurnScreenOn(true)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      // Swallow back gestures: leaving this screen doesn't stop the alarm anyway.
      onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {}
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
    // Intentionally ignored.
  }

  private fun render(s: RingingState.Status) {
    if (!s.active) {
      finish()
      return
    }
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
    handler.removeCallbacks(emergencyTick)
    super.onDestroy()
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
        setOnClickListener { RingingService.emergencyStop(this@RingingActivity, reason = "debug") }
      }
      root.addView(debugStop, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    }
    root.addView(emergency, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    return root
  }

  companion object {
    private const val EMERGENCY_WAIT_MS = 60_000L

    fun isDebuggable(context: Context): Boolean =
      (context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0

    fun intent(context: Context): Intent =
      Intent(context, RingingActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)
  }
}

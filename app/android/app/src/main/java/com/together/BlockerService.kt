package com.together

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.view.accessibility.AccessibilityEvent

/**
 * Enforcement for Android. When a restricted app comes to the foreground and is
 * currently blocked (limit reached, no active unlock), we send the user Home and
 * show our own restriction screen. The blocked set is written by the RN layer
 * into Prefs whenever usage is synced, so enforcement keeps working after the
 * React app is closed.
 */
class BlockerService : AccessibilityService() {
  private var lastBlockedAt = 0L
  private var lastPackage = ""

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event?.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val pkg = event.packageName?.toString() ?: return
    if (pkg == packageName) return
    val blocked = Prefs.blockedPackages(applicationContext)
    if (!blocked.contains(pkg)) { lastPackage = pkg; return }

    // Debounce so we don't spam when the user keeps retrying.
    val nowMs = System.currentTimeMillis()
    if (pkg == lastPackage && nowMs - lastBlockedAt < 800) return
    lastBlockedAt = nowMs
    lastPackage = pkg

    performGlobalAction(GLOBAL_ACTION_HOME)
    val i = Intent(this, MainActivity::class.java).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      putExtra("blockedPackage", pkg)
      putExtra("route", "restricted")
    }
    try { startActivity(i) } catch (_: Exception) {}
  }

  override fun onInterrupt() {}

  override fun onServiceConnected() {
    super.onServiceConnected()
    Prefs.get(applicationContext).edit().putBoolean("accessibilityConnected", true).apply()
  }

  override fun onUnbind(intent: Intent?): Boolean {
    Prefs.get(applicationContext).edit().putBoolean("accessibilityConnected", false).apply()
    return super.onUnbind(intent)
  }
}

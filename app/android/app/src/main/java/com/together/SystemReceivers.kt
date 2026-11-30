package com.together

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject

/** Restart the protection service after reboot / app update. */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val action = intent?.action ?: return
    if (action == Intent.ACTION_BOOT_COMPLETED ||
      action == Intent.ACTION_MY_PACKAGE_REPLACED ||
      action == "android.intent.action.QUICKBOOT_POWERON") {
      if (Prefs.monitoringEnabled(context)) LocationService.start(context)
    }
  }
}

/** Best-effort notice that the phone is powering off (network may already be gone). */
class ShutdownReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val deviceId = Prefs.deviceId(context) ?: return
    // Synchronous best effort — the OS gives us very little time here.
    Net.post(context, "/tamper", JSONObject().put("deviceId", deviceId).put("kind", "power_off"))
  }
}

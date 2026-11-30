package com.together

import android.app.admin.DeviceAdminReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject

/**
 * Device-admin receiver. While Together is an active device admin, Android forces
 * the user to deactivate admin before they can uninstall the app, and we surface
 * a warning + alert the partner when they try. (A full uninstall block requires
 * Device Owner / MDM provisioning, which a store-installed app cannot grant itself.)
 */
class AdminReceiver : DeviceAdminReceiver() {
  override fun onDisableRequested(context: Context, intent: Intent): CharSequence {
    val deviceId = Prefs.deviceId(context)
    if (deviceId != null) {
      Thread {
        Net.post(context, "/tamper", JSONObject().put("deviceId", deviceId).put("kind", "admin_removal_attempt"))
      }.start()
    }
    return "Turning this off lets the app be uninstalled and will notify your partner. Enter the account password in Together first."
  }

  override fun onDisabled(context: Context, intent: Intent) {
    Prefs.get(context).edit().putBoolean("adminActive", false).apply()
  }

  override fun onEnabled(context: Context, intent: Intent) {
    Prefs.get(context).edit().putBoolean("adminActive", true).apply()
  }
}

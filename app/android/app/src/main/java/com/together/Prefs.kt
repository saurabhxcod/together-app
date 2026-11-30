package com.together

import android.content.Context
import android.content.SharedPreferences

/**
 * Single source of truth for the small amount of state the native services need
 * while the RN JS layer is not running: auth token, server URL, device id,
 * the set of blocked packages with their per-app daily limits, and transient
 * unlock windows. Stored in a private (app-sandboxed) SharedPreferences file.
 */
object Prefs {
  private const val FILE = "together_secure"

  fun get(ctx: Context): SharedPreferences =
    ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  fun token(ctx: Context): String? = get(ctx).getString("token", null)
  fun serverUrl(ctx: Context): String? = get(ctx).getString("serverUrl", null)
  fun deviceId(ctx: Context): String? = get(ctx).getString("deviceId", null)
  fun deletePassword(ctx: Context): String? = get(ctx).getString("deletePassword", null)

  fun monitoringEnabled(ctx: Context): Boolean = get(ctx).getBoolean("monitoring", false)

  /** Packages currently in a restricted state (reached limit, not unlocked). */
  fun blockedPackages(ctx: Context): Set<String> =
    get(ctx).getStringSet("blocked", emptySet()) ?: emptySet()

  fun setBlockedPackages(ctx: Context, pkgs: Set<String>) {
    get(ctx).edit().putStringSet("blocked", pkgs).apply()
  }
}

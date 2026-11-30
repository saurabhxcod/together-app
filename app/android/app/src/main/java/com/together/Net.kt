package com.together

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** Minimal HTTP helper so the background services can talk to the backend
 *  without the RN runtime being alive. */
object Net {
  fun post(ctx: Context, path: String, body: JSONObject): Boolean {
    val base = Prefs.serverUrl(ctx) ?: return false
    val token = Prefs.token(ctx) ?: return false
    return try {
      val conn = (URL(base.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = 10000
        readTimeout = 10000
        doOutput = true
        setRequestProperty("Content-Type", "application/json")
        setRequestProperty("Authorization", "Bearer $token")
      }
      conn.outputStream.use { it.write(body.toString().toByteArray()) }
      val code = conn.responseCode
      conn.disconnect()
      code in 200..299
    } catch (e: Exception) {
      false
    }
  }
}

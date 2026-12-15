package com.yuliang.filament.widget

import android.app.Application
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import com.yuliang.filament.MainActivity
import com.yuliang.filament.R
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.roundToInt

private const val FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
private fun preferences(c: Context) = c.getSharedPreferences("mi_widget_selection", Context.MODE_PRIVATE)

private fun launch(c: Context, id: Int, spool: Long? = null): PendingIntent {
    val intent = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    if (spool != null) {
        intent.action = Intent.ACTION_VIEW
        intent.data = Uri.parse("yuliang:///widget-weight?spoolId=$spool&mode=consume")
    }
    return PendingIntent.getActivity(c, id, intent, FLAGS)
}

private fun slot(c: Context, id: Int, index: Int, spool: JSONObject?): RemoteViews {
    val card = RemoteViews(c.packageName, R.layout.mi_filament_slot)
    card.setTextViewText(R.id.mi_number, (index + 1).toString())
    if (spool == null) return card
    val color = Color.parseColor(spool.getString("color"))
    val ink = if (Color.luminance(color) > 0.179f) Color.BLACK else Color.WHITE
    val grams = spool.optDouble("weight").takeIf { it.isFinite() }?.roundToInt()?.coerceAtLeast(0)
    card.setInt(R.id.mi_card, "setBackgroundColor", color)
    for (text in intArrayOf(R.id.mi_number, R.id.mi_weight, R.id.mi_name)) card.setTextColor(text, ink)
    if (grams != null && grams <= 250) card.setTextViewText(R.id.mi_number, "${index + 1}  余量低")
    card.setTextViewText(R.id.mi_weight, grams?.let { "$it g" } ?: "—")
    card.setTextViewText(R.id.mi_name, spool.getString("name"))
    card.setOnClickPendingIntent(R.id.mi_card, launch(c, id, spool.getLong("id")))
    return card
}

private fun render(c: Context, ids: IntArray, next: Int = -1) {
    if (ids.isEmpty()) return
    val data = runCatching { JSONObject(MiFilamentWidget.snapshot(c).readText()) }.getOrNull()
    val groups = data?.optJSONArray("groups")
    val prefs = preferences(c)
    for (id in ids) {
        val views = RemoteViews(c.packageName, R.layout.mi_filament_widget)
        val home = launch(c, id)
        views.setOnClickPendingIntent(android.R.id.background, home)
        views.setOnClickPendingIntent(R.id.mi_device, home)
        views.removeAllViews(R.id.mi_slots)
        views.setTextViewText(R.id.mi_time, "")
        views.setTextViewText(R.id.mi_device, "AMS 耗材")
        views.setViewVisibility(R.id.mi_message, View.VISIBLE)
        views.setViewVisibility(R.id.mi_slots, View.GONE)
        views.setTextViewText(R.id.mi_message, if (data == null) "打开余量同步耗材" else "AMS 中暂无耗材")
        if (groups != null && groups.length() > 0) {
            val selected = prefs.getString(id.toString(), null)
            val current = (0 until groups.length()).find { groups.getJSONObject(it).getString("key") == selected } ?: 0
            val group = groups.getJSONObject(if (id == next) (current + 1) % groups.length() else current)
            if (id == next) prefs.edit().putString(id.toString(), group.getString("key")).apply()
            val multi = groups.length() > 1
            if (multi) {
                val change = Intent(c, MiWidgetControls::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                views.setOnClickPendingIntent(R.id.mi_device, PendingIntent.getBroadcast(c, id, change, FLAGS))
            }
            views.setTextViewText(R.id.mi_device, group.getString("label") + if (multi) " ⌄" else "")
            val time = data.optLong("updatedAt")
            val status = when {
                data.optString("state") == "offline" -> "离线"
                time > 0L -> SimpleDateFormat("HH:mm", Locale.CHINA).format(Date(time))
                else -> ""
            }
            views.setTextViewText(R.id.mi_time, status)
            views.setViewVisibility(R.id.mi_message, View.GONE)
            views.setViewVisibility(R.id.mi_slots, View.VISIBLE)
            val slots = group.getJSONArray("slots")
            for (i in 0..3) views.addView(R.id.mi_slots, slot(c, id, i, slots.optJSONObject(i)))
        }
        AppWidgetManager.getInstance(c).updateAppWidget(id, views)
    }
}

// Only this private receiver can advance a particular widget's AMS selection.
class MiWidgetControls : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val next = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1)
        val ids = MiFilamentWidget.ids(context)
        render(context, if (next == -1) ids else ids.filter { it == next }.toIntArray(), next)
    }
}

class MiFilamentWidget : AppWidgetProvider() {
    companion object {
        fun snapshot(c: Context) = File(c.noBackupFilesDir, "mi-widget.json")
        fun ids(c: Context): IntArray = AppWidgetManager.getInstance(c).getAppWidgetIds(ComponentName(c, MiFilamentWidget::class.java))
        fun isWidgetProcess(c: Context): Boolean {
            val process = if (Build.VERSION.SDK_INT >= 28) Application.getProcessName()
                else File("/proc/self/cmdline").readText().substringBefore('\u0000')
            return process == "${c.packageName}:widgetProvider"
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == "miui.appwidget.action.APPWIDGET_UPDATE") {
            val requested = intent.getIntArrayExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS) ?: ids(context)
            onUpdate(context, AppWidgetManager.getInstance(context), requested)
        } else super.onReceive(context, intent)
    }

    override fun onUpdate(c: Context, manager: AppWidgetManager, requested: IntArray) {
        render(c, ids(c).filter { it in requested }.toIntArray())
    }

    override fun onEnabled(context: Context) {
        context.sendBroadcast(Intent(context, MiWidgetSchedule::class.java))
    }

    override fun onDisabled(context: Context) {
        context.sendBroadcast(Intent(context, MiWidgetSchedule::class.java))
    }

    override fun onDeleted(c: Context, deleted: IntArray) {
        val edit = preferences(c).edit()
        deleted.forEach { edit.remove(it.toString()) }
        edit.apply()
    }

    override fun onRestored(c: Context, old: IntArray, new: IntArray) = remap(c, old, new, null)

    override fun onAppWidgetOptionsChanged(c: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        if (options.getBoolean("miuiIdChanged") && !options.getBoolean("miuiIdChangedComplete")) {
            remap(c, options.getIntArray("miuiOldIds") ?: return, options.getIntArray("miuiNewIds") ?: return, options)
        } else onUpdate(c, manager, intArrayOf(id))
    }

    private fun remap(c: Context, old: IntArray, new: IntArray, options: Bundle?) {
        if (old.size != new.size) return
        val active = ids(c)
        val prefs = preferences(c)
        val edit = prefs.edit()
        val manager = AppWidgetManager.getInstance(c)
        for (i in new.indices) {
            if (new[i] !in active) continue
            prefs.getString(old[i].toString(), null)?.let { edit.putString(new[i].toString(), it) }
            if (options != null) {
                options.putBoolean("miuiIdChangedComplete", true)
                manager.updateAppWidgetOptions(new[i], options)
            }
        }
        edit.apply()
        onUpdate(c, manager, new)
    }
}

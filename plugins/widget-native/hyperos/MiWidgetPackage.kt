package com.yuliang.filament.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import com.reactnativeandroidwidget.RNWidgetBackgroundTaskWorker
import java.util.concurrent.TimeUnit
import android.os.Build
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import java.io.File

private const val NAME = "MiWidgetSnapshot"

// WorkManager runs only in the application process. No credentials cross the process boundary.
class MiWidgetSchedule : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = reconcile(context)

    companion object {
        private const val WORK = "yuliang.mi.refresh"
        fun reconcile(context: Context) {
            val manager = WorkManager.getInstance(context)
            if (MiFilamentWidget.ids(context).isEmpty() || !MiFilamentWidget.snapshot(context).exists()) {
                manager.cancelUniqueWork(WORK)
                return
            }
            val data = Data.Builder().putString("widgetName", "MiFilamentWidget")
                .putString("widgetAction", "WIDGET_UPDATE").build()
            val request = PeriodicWorkRequest.Builder(RNWidgetBackgroundTaskWorker::class.java, 30, TimeUnit.MINUTES)
                .setInputData(data)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            manager.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}

class MiWidgetPackage : BaseReactPackage() {
    override fun getModule(name: String, context: ReactApplicationContext) =
        if (name == NAME) MiWidgetSnapshot(context) else null

    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        mapOf(NAME to ReactModuleInfo(NAME, MiWidgetSnapshot::class.java.name, false, false, false, false))
    }
}

class MiWidgetSnapshot(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName() = NAME

    @ReactMethod
    fun requestPin(promise: Promise) {
        try {
            val manager = AppWidgetManager.getInstance(context)
            val provider = ComponentName(context, MiFilamentWidget::class.java)
            promise.resolve(Build.VERSION.SDK_INT >= 26 && manager.isRequestPinAppWidgetSupported &&
                manager.requestPinAppWidget(provider, null, null))
        } catch (error: Exception) {
            promise.reject("WIDGET_PIN", error)
        }
    }

    @ReactMethod
    fun publish(json: String?, promise: Promise) {
        val file = MiFilamentWidget.snapshot(context)
        val temp = File(file.parentFile, file.name + ".tmp")
        try {
            if (json == null) {
                check(!file.exists() || file.delete())
            } else {
                // One writer, atomic rename so the widget can read during a sync.
                temp.writeText(json)
                check(temp.renameTo(file))
            }
            if (MiFilamentWidget.ids(context).isNotEmpty()) {
                context.sendBroadcast(Intent(context, MiWidgetControls::class.java))
            }
            MiWidgetSchedule.reconcile(context)
            promise.resolve(null)
        } catch (error: Exception) {
            temp.delete()
            promise.reject("WIDGET_WRITE", error)
        }
    }
}

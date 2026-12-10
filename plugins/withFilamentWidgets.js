/* global __dirname */
const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

// Run after react-native-android-widget has generated the providers.
module.exports = function withFilamentWidgets(config) {
  return withDangerousMod(config, ['android', async (mod) => {
    const root = mod.modRequest.projectRoot;
    const app = path.join(mod.modRequest.platformProjectRoot, 'app/src/main');
    const definitions = config.plugins.find((entry) => Array.isArray(entry) && entry[0] === 'react-native-android-widget')[1].widgets;
    const nativeRoot = path.join(path.dirname(require.resolve('react-native-android-widget/package.json', { paths: [root] })), 'android/src/main');
    // Keep native compatibility fixes reproducible after install and prebuild.
    fs.copyFileSync(path.join(__dirname, 'widget-native/RNWidget.java'), path.join(nativeRoot, 'java/com/reactnativeandroidwidget/RNWidget.java'));
    fs.mkdirSync(path.join(app, 'res/layout'), { recursive: true });
    fs.mkdirSync(path.join(app, 'res/drawable'), { recursive: true });
    fs.copyFileSync(path.join(__dirname, 'widget-native/filament_widget_initial.xml'), path.join(app, 'res/layout/filament_widget_initial.xml'));
    fs.copyFileSync(path.join(__dirname, 'widget-native/filament_widget_background.xml'), path.join(app, 'res/drawable/filament_widget_background.xml'));
    for (const widget of definitions) {
      const xmlPath = path.join(app, `res/xml/widgetprovider_${widget.name.toLowerCase()}.xml`);
      let xml = fs.readFileSync(xmlPath, 'utf8').replace('@layout/rn_widget', '@layout/filament_widget_initial');
      xml = xml.replace('android:resizeMode=', 'android:minResizeWidth="250dp"\n    android:minResizeHeight="56dp"\n    android:resizeMode=');
      fs.writeFileSync(xmlPath, xml);
      const packageName = `${config.android.package}.widget`;
      const javaPath = path.join(app, 'java', ...packageName.split('.'), `${widget.name}.java`);
      fs.writeFileSync(javaPath, `package ${packageName};

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import com.reactnativeandroidwidget.RNWidgetProvider;
import ${config.android.package}.R;

public class ${widget.name} extends RNWidgetProvider {
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            if (context.getSharedPreferences("filament.widget.initialized", 0).getBoolean(Integer.toString(id), false)) continue;
            RemoteViews initial = new RemoteViews(context.getPackageName(), R.layout.filament_widget_initial);
            Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
            if (launch != null) {
                initial.setOnClickPendingIntent(R.id.filament_widget_initial_root, PendingIntent.getActivity(context, id, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            }
            manager.updateAppWidget(id, initial);
            context.getSharedPreferences("filament.widget.initialized", 0).edit().putBoolean(Integer.toString(id), true).apply();
        }
        super.onUpdate(context, manager, ids);
    }
    @Override public void onDeleted(Context context, int[] ids) {
        for (int id : ids) context.getSharedPreferences("filament.widget.initialized", 0).edit().remove(Integer.toString(id)).apply();
        super.onDeleted(context, ids);
    }
}
`);
    }
    return mod;
  }]);
};

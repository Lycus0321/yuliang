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
    const themeColors = {
      light: {
        background: '#F5F5F7',
        surface: '#FFFFFF',
        surfaceElevated: '#FFFFFF',
        ink: '#1D1D1F',
        muted: '#991D1D1F',
        line: '#171D1D1F',
        primary: '#236B55',
        primaryPressed: '#1A5744',
        buttonPrimary: '#236B55',
        buttonPrimaryPressed: '#1A5744',
        mint: '#E7F2ED',
        mintStrong: '#C7E1D7',
        orange: '#C95F3D',
        orangeSoft: '#F8E8E1',
        danger: '#B94137',
        dangerSoft: '#F9E4E1',
        overlay: '#47141816',
        glass: '#8CFFFFFF',
        glassStrong: '#DBFFFFFF',
        glassBorder: '#C7FFFFFF',
        control: '#0C1D1D1F',
        controlStrong: '#131D1D1F',
      },
      dark: {
        background: '#101311',
        surface: '#171A18',
        surfaceElevated: '#1E2320',
        ink: '#F1F4F1',
        muted: '#9EF1F4F1',
        line: '#1AF1F4F1',
        primary: '#478F72',
        primaryPressed: '#3B7D63',
        buttonPrimary: '#347D61',
        buttonPrimaryPressed: '#2B6A51',
        mint: '#203128',
        mintStrong: '#2D483A',
        orange: '#E0A074',
        orangeSoft: '#34241C',
        danger: '#EC8F87',
        dangerSoft: '#35201E',
        overlay: '#8F000000',
        glass: '#D1171A18',
        glassStrong: '#F01E2320',
        glassBorder: '#14FFFFFF',
        control: '#0FFFFFFF',
        controlStrong: '#1AFFFFFF',
      },
    };
    for (const [mode, palette] of Object.entries(themeColors)) {
      const target = path.join(app, mode === 'dark' ? 'res/values-night' : 'res/values', 'filament_theme_colors.xml');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, `<?xml version="1.0" encoding="utf-8"?>
<resources>
${Object.entries(palette).map(([name, value]) => {
  const resourceName = name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  return `  <color name="yuliang_${resourceName}">${value}</color>`;
}).join('\n')}
</resources>
`);
    }
    fs.copyFileSync(path.join(__dirname, 'widget-native/filament_widget_initial_expanded.xml'), path.join(app, 'res/layout/filament_widget_initial_expanded.xml'));
    fs.copyFileSync(path.join(__dirname, 'widget-native/filament_widget_initial_compact.xml'), path.join(app, 'res/layout/filament_widget_initial_compact.xml'));
    fs.copyFileSync(path.join(__dirname, 'widget-native/filament_widget_initial_strip.xml'), path.join(app, 'res/layout/filament_widget_initial_strip.xml'));
    fs.copyFileSync(path.join(__dirname, 'widget-native/filament_widget_preview_expanded.xml'), path.join(app, 'res/layout/filament_widget_preview_expanded.xml'));
    fs.copyFileSync(path.join(__dirname, 'widget-native/filament_widget_preview_compact.xml'), path.join(app, 'res/layout/filament_widget_preview_compact.xml'));
    fs.copyFileSync(path.join(__dirname, 'widget-native/filament_widget_preview_strip.xml'), path.join(app, 'res/layout/filament_widget_preview_strip.xml'));
    fs.copyFileSync(path.join(__dirname, 'widget-native/filament_widget_background.xml'), path.join(app, 'res/drawable/filament_widget_background.xml'));
    for (const widget of definitions) {
      const initialName =
        widget.targetCellHeight <= 1
          ? 'filament_widget_initial_strip'
          : widget.targetCellHeight === 2
            ? 'filament_widget_initial_compact'
            : 'filament_widget_initial_expanded';
      const previewName = initialName.replace('initial', 'preview');
      const xmlPath = path.join(app, `res/xml/widgetprovider_${widget.name.toLowerCase()}.xml`);
      let xml = fs.readFileSync(xmlPath, 'utf8')
        .replace('@layout/rn_widget', `@layout/${initialName}`)
        .replace('@layout/filament_widget_initial"', `@layout/${initialName}"`);
      xml = xml.replace('android:resizeMode=', 'android:minResizeWidth="250dp"\n    android:minResizeHeight="56dp"\n    android:resizeMode=');
      if (!xml.includes('android:previewLayout=')) {
        xml = xml.replace('android:previewImage=', `android:previewLayout="@layout/${previewName}"\n    android:previewImage=`);
      }
      if (!xml.includes('android:maxResizeWidth=')) {
        xml = xml.replace('android:resizeMode=', 'android:maxResizeWidth="1000dp"\n    android:maxResizeHeight="1000dp"\n    android:resizeMode=');
      }
      fs.writeFileSync(xmlPath, xml);
      const packageName = `${config.android.package}.widget`;
      const javaPath = path.join(app, 'java', ...packageName.split('.'), `${widget.name}.java`);
      fs.writeFileSync(javaPath, `package ${packageName};

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import com.reactnativeandroidwidget.RNWidgetProvider;
import ${config.android.package}.R;
import ${config.android.package}.MainActivity;

public class ${widget.name} extends RNWidgetProvider {
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        showInitialIfNeeded(context, manager, ids);
        super.onUpdate(context, manager, ids);
    }
    @Override public void onEnabled(Context context) {
        super.onEnabled(context);
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName provider = new ComponentName(context, ${widget.name}.class);
        showInitialIfNeeded(context, manager, manager.getAppWidgetIds(provider));
    }
    private void showInitialIfNeeded(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            if (context.getSharedPreferences("filament.widget.initialized", 0).getBoolean(Integer.toString(id), false)) continue;
            RemoteViews initial = new RemoteViews(context.getPackageName(), R.layout.${initialName});
            Intent launch = new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            initial.setOnClickPendingIntent(R.id.filament_widget_initial_root, PendingIntent.getActivity(context, id, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            manager.updateAppWidget(id, initial);
            context.getSharedPreferences("filament.widget.initialized", 0).edit().putBoolean(Integer.toString(id), true).apply();
        }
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

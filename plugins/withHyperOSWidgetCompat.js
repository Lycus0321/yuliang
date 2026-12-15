/* global __dirname */
const { withAppBuildGradle, withAndroidManifest, withDangerousMod, withMainApplication } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const provider = '.widget.MiFilamentWidget';
const scheduler = '.widget.MiWidgetSchedule';
const controls = '.widget.MiWidgetControls';
const processName = ':widgetProvider';
const meta = (name, value) => ({ $: { 'android:name': name, 'android:value': value } });

module.exports = function withHyperOSWidgetCompat(config) {
  // Xiaomi's gallery requires a separate review. Keep its provider out of normal builds.
  const enabled = process.env.YULIANG_HYPEROS_WIDGET === '1';
  config = withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application[0];
    app.receiver = (app.receiver || []).filter(({ $ }) => ![provider, controls, scheduler].includes($['android:name']));
    app['meta-data'] = (app['meta-data'] || []).filter(({ $ }) => $['android:name'] !== 'miuiWidgetVersion');
    // Undo the old receiver-permission experiment, including on incremental prebuilds.
    for (const { $ } of app.receiver) {
      if (!/^\.widget\.FilamentWidget(Compact|Strip)?$/.test($['android:name'])) continue;
      $['android:exported'] = 'false';
      if ($['android:permission'] === 'android.permission.BIND_APPWIDGET') delete $['android:permission'];
    }
    if (!enabled) return mod;
    app['meta-data'].push(meta('miuiWidgetVersion', '2'));
    app.receiver.push({
      $: { 'android:name': provider, 'android:label': '耗材余量', 'android:process': processName, 'android:exported': 'true' },
      'intent-filter': [{ action: ['android', 'miui'].map((prefix) => ({
        $: { 'android:name': `${prefix}.appwidget.action.APPWIDGET_UPDATE` },
      })) }],
      'meta-data': [
        { $: { 'android:name': 'android.appwidget.provider', 'android:resource': '@xml/mi_filament_widget' } },
        meta('miuiWidget', 'true'), meta('miuiWidgetRefresh', 'exposure'), meta('miuiWidgetRefreshMinInterval', '30000'),
      ],
    }, { $: { 'android:name': scheduler, 'android:exported': 'false' } },
    { $: { 'android:name': controls, 'android:process': processName, 'android:exported': 'false' } });
    return mod;
  });

  config = withAppBuildGradle(config, (mod) => {
    // Same runtime as react-native-android-widget. Incremental prebuilds retain the Kotlin sources.
    const line = '    implementation "androidx.work:work-runtime:2.12.0"';
    const source = mod.modResults.contents;
    if (enabled && !source.includes(line)) {
      if (!source.includes('dependencies {')) throw new Error('app/build.gradle 缺少 dependencies');
      mod.modResults.contents = source.replace('dependencies {', `dependencies {\n${line}`);
    }
    return mod;
  });

  config = withMainApplication(config, (mod) => {
    let source = mod.modResults.contents.replace(/^ +(?:if \(.*MiFilamentWidget.isWidgetProcess\(this\)\) return|add\(.*MiWidgetPackage\(\)\))\r?\n/gm, '');
    if (enabled) {
      const pkg = `${config.android.package}.widget`;
      for (const [anchor, line] of [
        ['super.onCreate()', `    if (${pkg}.MiFilamentWidget.isWidgetProcess(this)) return`],
        ['super.onConfigurationChanged(newConfig)', `    if (${pkg}.MiFilamentWidget.isWidgetProcess(this)) return`],
        ['PackageList(this).packages.apply {', `          add(${pkg}.MiWidgetPackage())`],
      ]) {
        if (!source.includes(anchor)) throw new Error(`MainApplication.kt 缺少 ${anchor}`);
        source = source.replace(anchor, `${anchor}\n${line}`);
      }
    }
    mod.modResults.contents = source;
    return mod;
  });

  return withDangerousMod(config, ['android', async (mod) => {
    if (!enabled) return mod;
    const main = path.join(mod.modRequest.platformProjectRoot, 'app/src/main');
    const src = path.join(__dirname, 'widget-native/hyperos');
    const java = path.join(main, 'java', ...config.android.package.split('.'), 'widget');
    fs.mkdirSync(java, { recursive: true });
    for (const file of ['MiFilamentWidget.kt', 'MiWidgetPackage.kt']) {
      fs.copyFileSync(path.join(src, file), path.join(java, file));
    }
    fs.cpSync(path.join(src, 'res'), path.join(main, 'res'), { recursive: true });
    return mod;
  }]);
};

const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withHyperOSWidgetCompat(config) {
  return withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (!application?.receiver) return mod;
    for (const receiver of application.receiver) {
      const name = receiver.$?.['android:name'] || '';
      if (!name.startsWith('.widget.FilamentWidget')) continue;
      receiver.$['android:exported'] = 'true';
      receiver.$['android:permission'] = 'android.permission.BIND_APPWIDGET';
    }
    return mod;
  });
};

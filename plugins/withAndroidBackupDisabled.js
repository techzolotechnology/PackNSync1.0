const { withAndroidManifest, createRunOncePlugin, AndroidConfig } = require('@expo/config-plugins');

const withAndroidBackupDisabled = (config) => withAndroidManifest(config, (modConfig) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(modConfig.modResults);
    application.$['android:allowBackup'] = 'false';
    return modConfig;
});

module.exports = createRunOncePlugin(withAndroidBackupDisabled, 'with-android-backup-disabled', '1.0.0');

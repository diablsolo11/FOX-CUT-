import fs from 'fs';

// 1. Configure AndroidManifest.xml permissions (Media, Audio, Mic, Wake Lock)
const manifestPath = 'android/app/src/main/AndroidManifest.xml';
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, 'utf8');
  if (!xml.includes('READ_MEDIA_VIDEO')) {
    const perms = [
      '    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
      '    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
      '    <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />',
      '    <uses-permission android:name="android.permission.READ_MEDIA_VISUAL_USER_SELECTED" />',
      '    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
      '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
      '    <uses-permission android:name="android.permission.CAMERA" />',
      '    <uses-permission android:name="android.permission.RECORD_AUDIO" />',
      '    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
      '    <uses-permission android:name="android.permission.WAKE_LOCK" />',
    ].join('\n');
    xml = xml.replace('<application', `${perms}\n    <application`);
  }
  if (!xml.includes('requestLegacyExternalStorage')) {
    xml = xml.replace('<application', '<application android:requestLegacyExternalStorage="true"');
  }
  fs.writeFileSync(manifestPath, xml);
  console.log('Configured AndroidManifest.xml permissions.');
}

// 2. Inject native Android Keep-Screen-On JavascriptInterface into MainActivity.java
const mainActPath = 'android/app/src/main/java/com/redfox/foxcut/MainActivity.java';
if (fs.existsSync(mainActPath)) {
  const mainActivityCode = [
    'package com.redfox.foxcut;',
    '',
    'import android.os.Bundle;',
    'import android.view.WindowManager;',
    'import android.webkit.JavascriptInterface;',
    'import com.getcapacitor.BridgeActivity;',
    '',
    'public class MainActivity extends BridgeActivity {',
    '    @Override',
    '    protected void onCreate(Bundle savedInstanceState) {',
    '        super.onCreate(savedInstanceState);',
    '        if (getBridge() != null && getBridge().getWebView() != null) {',
    '            getBridge().getWebView().addJavascriptInterface(new KeepAwakeBridge(), "AndroidKeepAwake");',
    '        }',
    '    }',
    '',
    '    private class KeepAwakeBridge {',
    '        @JavascriptInterface',
    '        public void setKeepScreenOn(final boolean keepOn) {',
    '            runOnUiThread(() -> {',
    '                if (keepOn) {',
    '                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);',
    '                } else {',
    '                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);',
    '                }',
    '            });',
    '        }',
    '    }',
    '}',
    '',
  ].join('\n');
  fs.writeFileSync(mainActPath, mainActivityCode);
  console.log('Injected AndroidKeepAwake into MainActivity.java.');
}

// 3. Configure Release Signing in android/app/build.gradle when keystore exists
const gradlePath = 'android/app/build.gradle';
const keystorePath = 'android/app/release-keystore.jks';
if (fs.existsSync(gradlePath) && fs.existsSync(keystorePath)) {
  let gradle = fs.readFileSync(gradlePath, 'utf8');
  if (!gradle.includes('signingConfigs {')) {
    gradle = gradle.replace(
      /release\s*\{/,
      'release {\n            signingConfig signingConfigs.release'
    );
    const signingBlock = [
      '    signingConfigs {',
      '        release {',
      '            storeFile file("release-keystore.jks")',
      '            storePassword System.getenv("KEYSTORE_PASSWORD")',
      '            keyAlias System.getenv("KEY_ALIAS")',
      '            keyPassword System.getenv("KEY_PASSWORD")',
      '        }',
      '    }',
      '    buildTypes {',
    ].join('\n');
    gradle = gradle.replace('buildTypes {', signingBlock);
    fs.writeFileSync(gradlePath, gradle);
    console.log('Configured Gradle release signingConfigs.');
  }
}

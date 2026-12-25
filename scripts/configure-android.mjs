import fs from 'fs';

// Guard: Only run Android configuration when Capacitor has generated the real android/ project
const androidMainDir = 'android/app/src/main';
if (!fs.existsSync(androidMainDir)) {
  console.log('Skipping configure-android.mjs: android/app/src/main does not exist yet.');
  process.exit(0);
}

// 1. Configure AndroidManifest.xml permissions & FileProvider
const manifestPath = `${androidMainDir}/AndroidManifest.xml`;
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, 'utf8');
  const requiredPermissions = [
    '<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_VISUAL_USER_SELECTED" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
  ];

  const missingPerms = requiredPermissions.filter((perm) => {
    const match = perm.match(/android:name="([^"]+)"/);
    return match ? !xml.includes(match[1]) : false;
  });

  if (missingPerms.length > 0) {
    const permBlock = missingPerms.map((p) => `    ${p}`).join('\n');
    xml = xml.replace('<application', `${permBlock}\n    <application`);
  }

  if (!xml.includes('requestLegacyExternalStorage')) {
    xml = xml.replace('<application', '<application android:requestLegacyExternalStorage="true"');
  }

  if (!xml.includes('androidx.core.content.FileProvider')) {
    const providerBlock = [
      '        <provider',
      '            android:name="androidx.core.content.FileProvider"',
      '            android:authorities="${applicationId}.fileprovider"',
      '            android:exported="false"',
      '            android:grantUriPermissions="true">',
      '            <meta-data',
      '                android:name="android.support.FILE_PROVIDER_PATHS"',
      '                android:resource="@xml/file_paths" />',
      '        </provider>',
      '    </application>',
    ].join('\n');
    xml = xml.replace('</application>', providerBlock);
  }

  fs.writeFileSync(manifestPath, xml);
  console.log('Configured AndroidManifest.xml permissions & FileProvider.');
}

// 2. Write res/xml/file_paths.xml (keeps Capacitor external-path + adds cache-path for APK self-update)
const xmlDirPath = `${androidMainDir}/res/xml`;
if (!fs.existsSync(xmlDirPath)) {
  fs.mkdirSync(xmlDirPath, { recursive: true });
}
const filePathsContent = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<paths xmlns:android="http://schemas.android.com/apk/res/android">',
  '    <external-path name="my_images" path="." />',
  '    <cache-path name="shared_apk_cache" path="." />',
  '    <external-cache-path name="external_cache_path" path="." />',
  '    <files-path name="internal_files" path="." />',
  '</paths>',
  '',
].join('\n');
fs.writeFileSync(`${xmlDirPath}/file_paths.xml`, filePathsContent);
console.log('Configured res/xml/file_paths.xml.');

// 3. Inject native KeepAwake, MediaSaver, and AppUpdater bridges into MainActivity.java
const mainActPath = `${androidMainDir}/java/com/redfox/foxcut/MainActivity.java`;
if (fs.existsSync(mainActPath)) {
  const mainActivityCode = [
    'package com.redfox.foxcut;',
    '',
    'import android.content.ContentResolver;',
    'import android.content.ContentValues;',
    'import android.content.Intent;',
    'import android.media.MediaScannerConnection;',
    'import android.net.Uri;',
    'import android.os.Build;',
    'import android.os.Bundle;',
    'import android.os.Environment;',
    'import android.provider.MediaStore;',
    'import android.provider.Settings;',
    'import android.util.Base64;',
    'import android.view.WindowManager;',
    'import android.webkit.JavascriptInterface;',
    'import androidx.core.content.FileProvider;',
    'import com.getcapacitor.BridgeActivity;',
    'import java.io.BufferedInputStream;',
    'import java.io.BufferedOutputStream;',
    'import java.io.File;',
    'import java.io.FileOutputStream;',
    'import java.io.InputStream;',
    'import java.io.OutputStream;',
    'import java.net.HttpURLConnection;',
    'import java.net.URL;',
    'import java.util.UUID;',
    'import java.util.concurrent.ConcurrentHashMap;',
    'import org.json.JSONObject;',
    '',
    'public class MainActivity extends BridgeActivity {',
    '    private static class SaveSession {',
    '        OutputStream out;',
    '        Uri contentUri;',
    '        File legacyFile;',
    '        String displayPath;',
    '        String mimeType;',
    '    }',
    '',
    '    private final ConcurrentHashMap<String, SaveSession> saveSessions = new ConcurrentHashMap<>();',
    '',
    '    @Override',
    '    public void onCreate(Bundle savedInstanceState) {',
    '        super.onCreate(savedInstanceState);',
    '        if (getBridge() != null && getBridge().getWebView() != null) {',
    '            getBridge().getWebView().addJavascriptInterface(new KeepAwakeBridge(), "AndroidKeepAwake");',
    '            getBridge().getWebView().addJavascriptInterface(new MediaSaverBridge(), "AndroidMediaSaver");',
    '            getBridge().getWebView().addJavascriptInterface(new AppUpdaterBridge(), "AndroidAppUpdater");',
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
    '',
    '    private class AppUpdaterBridge {',
    '        @JavascriptInterface',
    '        public int getVersionCode() {',
    '            try {',
    '                return BuildConfig.VERSION_CODE;',
    '            } catch (Throwable ignored) {',
    '                try {',
    '                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {',
    '                        return (int) getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();',
    '                    }',
    '                    return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;',
    '                } catch (Exception e) {',
    '                    return 1;',
    '                }',
    '            }',
    '        }',
    '',
    '        @JavascriptInterface',
    '        public boolean canInstallPackages() {',
    '            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {',
    '                return getPackageManager().canRequestPackageInstalls();',
    '            }',
    '            return true;',
    '        }',
    '',
    '        @JavascriptInterface',
    '        public void requestInstallPermission() {',
    '            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {',
    '                try {',
    '                    Intent intent = new Intent(',
    '                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,',
    '                        Uri.parse("package:" + getPackageName())',
    '                    );',
    '                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);',
    '                    startActivity(intent);',
    '                } catch (Exception ignored) {}',
    '            }',
    '        }',
    '',
    '        private void emitProgress(final int pct, final long downloaded, final long total, final boolean done) {',
    '            if (getBridge() == null || getBridge().getWebView() == null) return;',
    '            final String js = "window.onApkDownloadProgress && window.onApkDownloadProgress(" + pct + "," + downloaded + "," + total + "," + (done ? "true" : "false") + ")";',
    '            getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null));',
    '        }',
    '',
    '        private void emitError(final String message) {',
    '            if (getBridge() == null || getBridge().getWebView() == null) return;',
    '            final String quoted = JSONObject.quote(message != null ? message : "Download failed");',
    '            final String js = "window.onApkDownloadError && window.onApkDownloadError(" + quoted + ")";',
    '            getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null));',
    '        }',
    '',
    '        private HttpURLConnection openConnectionWithRedirects(String urlStr) throws Exception {',
    '            String currentUrl = urlStr;',
    '            for (int redirects = 0; redirects < 6; redirects++) {',
    '                URL url = new URL(currentUrl);',
    '                HttpURLConnection conn = (HttpURLConnection) url.openConnection();',
    '                conn.setInstanceFollowRedirects(true);',
    '                conn.setConnectTimeout(15000);',
    '                conn.setReadTimeout(30000);',
    '                conn.setRequestProperty("User-Agent", "FoxCut-Android-Updater");',
    '                int code = conn.getResponseCode();',
    '                if (code == HttpURLConnection.HTTP_MOVED_PERM || code == HttpURLConnection.HTTP_MOVED_TEMP || code == HttpURLConnection.HTTP_SEE_OTHER || code == 307 || code == 308) {',
    '                    String nextLoc = conn.getHeaderField("Location");',
    '                    conn.disconnect();',
    '                    if (nextLoc == null || nextLoc.isEmpty()) {',
    '                        throw new Exception("Redirect location missing");',
    '                    }',
    '                    currentUrl = new URL(url, nextLoc).toString();',
    '                    continue;',
    '                }',
    '                if (code >= 400) {',
    '                    conn.disconnect();',
    '                    throw new Exception("HTTP " + code);',
    '                }',
    '                return conn;',
    '            }',
    '            throw new Exception("Too many redirects");',
    '        }',
    '',
    '        @JavascriptInterface',
    '        public void downloadAndInstallApk(final String downloadUrl) {',
    '            new Thread(() -> {',
    '                HttpURLConnection conn = null;',
    '                InputStream input = null;',
    '                OutputStream output = null;',
    '                try {',
    '                    conn = openConnectionWithRedirects(downloadUrl);',
    '                    long totalLength = conn.getContentLengthLong();',
    '                    File outputFile = new File(getCacheDir(), "foxcut-update.apk");',
    '                    if (outputFile.exists()) outputFile.delete();',
    '',
    '                    input = new BufferedInputStream(conn.getInputStream(), 32768);',
    '                    output = new BufferedOutputStream(new FileOutputStream(outputFile), 32768);',
    '',
    '                    byte[] buffer = new byte[16384];',
    '                    long downloaded = 0;',
    '                    int count;',
    '                    long lastEmitMs = 0;',
    '                    emitProgress(0, 0, totalLength, false);',
    '',
    '                    while ((count = input.read(buffer)) != -1) {',
    '                        output.write(buffer, 0, count);',
    '                        downloaded += count;',
    '                        long now = System.currentTimeMillis();',
    '                        if (now - lastEmitMs >= 120) {',
    '                            lastEmitMs = now;',
    '                            int pct = totalLength > 0 ? (int) Math.min(99, (downloaded * 100L) / totalLength) : 0;',
    '                            emitProgress(pct, downloaded, totalLength, false);',
    '                        }',
    '                    }',
    '                    output.flush();',
    '                    output.close();',
    '                    output = null;',
    '                    input.close();',
    '                    input = null;',
    '                    conn.disconnect();',
    '                    conn = null;',
    '',
    '                    final long finalSize = downloaded;',
    '                    emitProgress(100, finalSize, totalLength > 0 ? totalLength : finalSize, true);',
    '',
    '                    final File apkFile = outputFile;',
    '                    runOnUiThread(() -> {',
    '                        try {',
    '                            Uri apkUri = FileProvider.getUriForFile(',
    '                                MainActivity.this,',
    '                                getPackageName() + ".fileprovider",',
    '                                apkFile',
    '                            );',
    '                            Intent intent = new Intent(Intent.ACTION_VIEW);',
    '                            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");',
    '                            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);',
    '                            startActivity(intent);',
    '                        } catch (Exception e) {',
    '                            emitError(e.getMessage());',
    '                        }',
    '                    });',
    '                } catch (Exception e) {',
    '                    emitError(e.getMessage());',
    '                } finally {',
    '                    try { if (output != null) output.close(); } catch (Exception ignored) {}',
    '                    try { if (input != null) input.close(); } catch (Exception ignored) {}',
    '                    if (conn != null) conn.disconnect();',
    '                }',
    '            }).start();',
    '        }',
    '    }',
    '',
    '    private class MediaSaverBridge {',
    '        @JavascriptInterface',
    '        public String beginSave(final String fileName, final String mimeType) {',
    '            try {',
    '                String safeName = (fileName == null || fileName.trim().isEmpty()) ? "foxcut-video.mp4" : fileName.replaceAll("[<>:\\"/\\\\\\\\|?*]+", "_");',
    '                String safeMime = (mimeType == null || mimeType.trim().isEmpty()) ? "video/mp4" : mimeType;',
    '                SaveSession session = new SaveSession();',
    '                session.mimeType = safeMime;',
    '',
    '                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {',
    '                    ContentResolver resolver = getContentResolver();',
    '                    ContentValues values = new ContentValues();',
    '                    values.put(MediaStore.Video.Media.DISPLAY_NAME, safeName);',
    '                    values.put(MediaStore.Video.Media.MIME_TYPE, safeMime);',
    '                    values.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/FoxCut");',
    '                    values.put(MediaStore.Video.Media.IS_PENDING, 1);',
    '                    Uri uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values);',
    '                    if (uri == null) return "";',
    '                    OutputStream rawOut = resolver.openOutputStream(uri);',
    '                    if (rawOut == null) return "";',
    '                    session.out = new BufferedOutputStream(rawOut, 65536);',
    '                    session.contentUri = uri;',
    '                    session.displayPath = "Movies/FoxCut/" + safeName;',
    '                } else {',
    '                    File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "FoxCut");',
    '                    if (!dir.exists()) dir.mkdirs();',
    '                    File file = new File(dir, safeName);',
    '                    session.out = new BufferedOutputStream(new FileOutputStream(file), 65536);',
    '                    session.legacyFile = file;',
    '                    session.displayPath = "Movies/FoxCut/" + safeName;',
    '                }',
    '',
    '                String id = UUID.randomUUID().toString();',
    '                saveSessions.put(id, session);',
    '                return id;',
    '            } catch (Exception e) {',
    '                return "";',
    '            }',
    '        }',
    '',
    '        @JavascriptInterface',
    '        public boolean writeChunk(final String sessionId, final String base64Chunk) {',
    '            if (sessionId == null || base64Chunk == null) return false;',
    '            SaveSession session = saveSessions.get(sessionId);',
    '            if (session == null || session.out == null) return false;',
    '            try {',
    '                byte[] data = Base64.decode(base64Chunk, Base64.DEFAULT);',
    '                session.out.write(data);',
    '                return true;',
    '            } catch (Exception e) {',
    '                return false;',
    '            }',
    '        }',
    '',
    '        @JavascriptInterface',
    '        public String finishSave(final String sessionId) {',
    '            if (sessionId == null) return "";',
    '            SaveSession session = saveSessions.remove(sessionId);',
    '            if (session == null) return "";',
    '            try {',
    '                if (session.out != null) {',
    '                    session.out.flush();',
    '                    session.out.close();',
    '                }',
    '                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && session.contentUri != null) {',
    '                    ContentValues doneValues = new ContentValues();',
    '                    doneValues.put(MediaStore.Video.Media.IS_PENDING, 0);',
    '                    getContentResolver().update(session.contentUri, doneValues, null, null);',
    '                } else if (session.legacyFile != null) {',
    '                    MediaScannerConnection.scanFile(getApplicationContext(), new String[]{session.legacyFile.getAbsolutePath()}, new String[]{session.mimeType}, null);',
    '                }',
    '                return session.displayPath;',
    '            } catch (Exception e) {',
    '                return "";',
    '            }',
    '        }',
    '',
    '        @JavascriptInterface',
    '        public void abortSave(final String sessionId) {',
    '            if (sessionId == null) return;',
    '            SaveSession session = saveSessions.remove(sessionId);',
    '            if (session == null) return;',
    '            try {',
    '                if (session.out != null) session.out.close();',
    '            } catch (Exception ignored) {}',
    '            try {',
    '                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && session.contentUri != null) {',
    '                    getContentResolver().delete(session.contentUri, null, null);',
    '                } else if (session.legacyFile != null && session.legacyFile.exists()) {',
    '                    session.legacyFile.delete();',
    '                }',
    '            } catch (Exception ignored) {}',
    '        }',
    '    }',
    '}',
    '',
  ].join('\n');
  fs.writeFileSync(mainActPath, mainActivityCode);
  console.log('Injected KeepAwake, MediaSaver, and AppUpdater bridges into MainActivity.java.');
}

// 4. Configure versionCode, versionName, and Release Signing in android/app/build.gradle
const gradlePath = 'android/app/build.gradle';
if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, 'utf8');

  const envVersionCode = Number(process.env.APP_VERSION_CODE || 0);
  const envVersionName = (process.env.APP_VERSION_NAME || '').trim();
  if (envVersionCode > 0) {
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${envVersionCode}`);
  }
  if (envVersionName) {
    gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${envVersionName}"`);
  }

  // Ensure BuildConfig is generated for AGP 8+
  if (!gradle.includes('buildFeatures')) {
    gradle = gradle.replace(
      'defaultConfig {',
      'buildFeatures {\n        buildConfig true\n    }\n    defaultConfig {'
    );
  }

  const keystorePath = 'android/app/release-keystore.jks';
  if (fs.existsSync(keystorePath) && !gradle.includes('signingConfigs {')) {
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
    console.log('Configured Gradle release signingConfigs.');
  }

  fs.writeFileSync(gradlePath, gradle);
  console.log(
    `Updated android/app/build.gradle (versionCode=${envVersionCode || 'default'}, versionName=${envVersionName || 'default'}).`
  );
}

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

// 2. Inject native Android Keep-Screen-On + Streaming Gallery Video Saver into MainActivity.java
const mainActPath = 'android/app/src/main/java/com/redfox/foxcut/MainActivity.java';
if (fs.existsSync(mainActPath)) {
  const mainActivityCode = [
    'package com.redfox.foxcut;',
    '',
    'import android.content.ContentResolver;',
    'import android.content.ContentValues;',
    'import android.media.MediaScannerConnection;',
    'import android.net.Uri;',
    'import android.os.Build;',
    'import android.os.Bundle;',
    'import android.os.Environment;',
    'import android.provider.MediaStore;',
    'import android.util.Base64;',
    'import android.view.WindowManager;',
    'import android.webkit.JavascriptInterface;',
    'import com.getcapacitor.BridgeActivity;',
    'import java.io.BufferedOutputStream;',
    'import java.io.File;',
    'import java.io.FileOutputStream;',
    'import java.io.OutputStream;',
    'import java.util.UUID;',
    'import java.util.concurrent.ConcurrentHashMap;',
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
  console.log('Injected AndroidKeepAwake + AndroidMediaSaver into MainActivity.java.');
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

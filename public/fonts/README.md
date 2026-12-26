# Offline Bundled Arabic Fonts (`public/fonts`)

Place offline `.woff2` font files in this directory so FoxCut renders Arabic typography identically with zero internet connection inside the Android APK and offline WebView.

## Expected Filenames

| Font Family | Recommended Files | Weights |
| :--- | :--- | :--- |
| **Cairo** | `Cairo-Regular.woff2`, `Cairo-Bold.woff2`, `Cairo-ExtraBold.woff2` | `500`, `700`, `800` |
| **Tajawal** | `Tajawal-Medium.woff2`, `Tajawal-Bold.woff2`, `Tajawal-ExtraBold.woff2` | `500`, `700`, `800` |
| **Almarai** | `Almarai-Regular.woff2`, `Almarai-Bold.woff2`, `Almarai-ExtraBold.woff2` | `500`, `700`, `800` |
| **Amiri** | `Amiri-Regular.woff2`, `Amiri-Bold.woff2` | `500`, `700`, `800` |

## Behavior When Files Are Missing

FoxCut checks availability gracefully via `src/engine/arabicFonts.ts` (no 404 console spam and no build failure) and falls back cleanly to system Arabic sans/serif fonts (`"Noto Sans Arabic"`, `"IBM Plex Sans Arabic"`, `"Segoe UI"`, `Tahoma`, `sans-serif`) when local `.woff2` files have not been placed yet.

Once you copy the `.woff2` files above into `public/fonts/`, rebuild with `npm run build` (and push to trigger OTA or APK packaging) — Vite automatically bundles them into `dist/fonts/` and FoxCut loads them offline on startup and before offscreen PNG text overlay exports.

#!/usr/bin/env bash
set -euo pipefail

# Usage: ./packaging/macos/package_macos.sh <target_triple> <arch_label> <version>
# Example: ./packaging/macos/package_macos.sh aarch64-apple-darwin arm64 2.0.0

TARGET="${1:?target triple required}"
ARCH_LABEL="${2:?arch label required (arm64 or x64)}"
VERSION="${3:?version required}"

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
DIST_DIR="${ROOT_DIR}/dist"
BIN_PATH="${ROOT_DIR}/src-tauri/target/${TARGET}/release/FlowDL"
APP_DIR="${DIST_DIR}/FlowDL.app"
DMG_NAME="FlowDL-macOS-${ARCH_LABEL}.dmg"
ZIP_NAME="FlowDL-macOS-${ARCH_LABEL}.zip"
DMG_STAGE="${DIST_DIR}/dmg_stage_${ARCH_LABEL}"

if [[ ! -f "${BIN_PATH}" ]]; then
  echo "ERROR: binary not found at ${BIN_PATH}" >&2
  exit 1
fi

rm -rf "${APP_DIR}" "${DMG_STAGE}" "${DIST_DIR}/${DMG_NAME}" "${DIST_DIR}/${ZIP_NAME}"
mkdir -p "${APP_DIR}/Contents/MacOS" "${APP_DIR}/Contents/Resources" "${DMG_STAGE}"

# Copy binary & assets
cp "${BIN_PATH}" "${APP_DIR}/Contents/MacOS/FlowDL"
chmod +x "${APP_DIR}/Contents/MacOS/FlowDL"
cp "${ROOT_DIR}/src-tauri/icons/icon.icns" "${APP_DIR}/Contents/Resources/FlowDL.icns"
sed "s/__VERSION__/${VERSION}/g" "${ROOT_DIR}/packaging/macos/Info.plist.in" > "${APP_DIR}/Contents/Info.plist"

# Write APPL???? PkgInfo
printf "APPL????" > "${APP_DIR}/Contents/PkgInfo"

# Code signing:
# - If APPLE_SIGNING_IDENTITY is configured (Developer ID Application), perform full hardened runtime signing + optional notarization.
# - Otherwise, perform ad-hoc signing (required on Apple Silicon so macOS accepts the binary).
if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  echo "Signing FlowDL.app with Developer ID: ${APPLE_SIGNING_IDENTITY}"
  codesign --force --deep --options runtime --timestamp \
    --entitlements "${ROOT_DIR}/packaging/macos/entitlements.plist" \
    --sign "${APPLE_SIGNING_IDENTITY}" \
    "${APP_DIR}"
else
  echo "No Developer ID identity configured: applying ad-hoc signature for ${ARCH_LABEL}"
  codesign --force --deep --sign - \
    --entitlements "${ROOT_DIR}/packaging/macos/entitlements.plist" \
    "${APP_DIR}"
fi

codesign --verify --verbose=2 "${APP_DIR}" || true

# Create ZIP archive
(cd "${DIST_DIR}" && ditto -c -k --sequesterRsrc --keepParent "FlowDL.app" "${ZIP_NAME}")

# Create DMG installer with /Applications symlink
cp -R "${APP_DIR}" "${DMG_STAGE}/FlowDL.app"

if command -v create-dmg >/dev/null 2>&1; then
  create-dmg \
    --volname "FlowDL ${VERSION} (${ARCH_LABEL})" \
    --volicon "${ROOT_DIR}/src-tauri/icons/icon.icns" \
    --window-pos 200 120 \
    --window-size 600 400 \
    --icon-size 100 \
    --icon "FlowDL.app" 160 190 \
    --hide-extension "FlowDL.app" \
    --app-drop-link 440 190 \
    --no-internet-enable \
    "${DIST_DIR}/${DMG_NAME}" \
    "${DMG_STAGE}" || {
      echo "create-dmg failed, falling back to hdiutil"
      ln -sfn /Applications "${DMG_STAGE}/Applications"
      hdiutil create -volname "FlowDL ${VERSION}" -srcfolder "${DMG_STAGE}" -ov -format UDZO "${DIST_DIR}/${DMG_NAME}"
    }
else
  ln -sfn /Applications "${DMG_STAGE}/Applications"
  hdiutil create -volname "FlowDL ${VERSION}" -srcfolder "${DMG_STAGE}" -ov -format UDZO "${DIST_DIR}/${DMG_NAME}"
fi

# Optional Apple Notarization if credentials are provided in GitHub Secrets
if [[ -n "${APPLE_SIGNING_IDENTITY:-}" && -n "${APPLE_ID:-}" && -n "${APPLE_APP_PASSWORD:-}" && -n "${APPLE_TEAM_ID:-}" ]]; then
  echo "Submitting ${DMG_NAME} for Apple notarization..."
  xcrun notarytool submit "${DIST_DIR}/${DMG_NAME}" \
    --apple-id "${APPLE_ID}" \
    --password "${APPLE_APP_PASSWORD}" \
    --team-id "${APPLE_TEAM_ID}" \
    --wait
  xcrun stapler staple "${DIST_DIR}/${DMG_NAME}"
  echo "Notarization & stapling complete!"
fi

rm -rf "${DMG_STAGE}"
echo "Packaged ${DIST_DIR}/${DMG_NAME} and ${DIST_DIR}/${ZIP_NAME}"

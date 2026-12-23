# FlowDL

Téléchargeur vidéo, audio et miniature pour macOS et Windows.

Site officiel et téléchargements : https://n2geek.github.io/FlowDL/

## Téléchargements

Chaque version publie automatiquement :
- `FlowDL-macOS-arm64.dmg` et `.zip` (Apple Silicon M1 à M4)
- `FlowDL-macOS-x64.dmg` et `.zip` (Mac Intel)
- `FlowDL_Setup_x64.exe` et `FlowDL-Windows-x64-portable.zip` (Windows 10/11)
- `release-notes.json` et `SHA256SUMS.txt`

## Publier une version

Tout passe par `package.json` :
1. Mettre à jour `"version"` et `"releaseNotes"` (texte court, captures réelles dans `ui/assets/release/`).
2. Pousser le commit et le nouveau tag uniquement :
   ```bash
   git add -A
   git commit -m "chore: release vX.Y.Z"
   git tag -a vX.Y.Z -m "FlowDL vX.Y.Z"
   git push origin main
   git push origin refs/tags/vX.Y.Z
   ```

Le site `website/` se déploie automatiquement sur GitHub Pages via `.github/workflows/pages.yml`.

*Configuration unique du dépôt GitHub :* dans **Settings > Pages > Source**, choisir **GitHub Actions**.

## Développement local

```bash
# Vérifications rapides
node --check ui/renderer.js && node --check ui/api-bridge.js && node --check website/app.js
cargo test --manifest-path src-tauri/Cargo.toml

# Build release
cargo build --manifest-path src-tauri/Cargo.toml --release

# Packaging macOS (Apple Silicon)
./packaging/macos/package_macos.sh aarch64-apple-darwin arm64 2.1.0
```

## Signature Apple (optionnel)

Ajouter dans **Settings > Secrets and variables > Actions** : `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_APP_PASSWORD`, `APPLE_TEAM_ID`.

## Licence

MIT, © 2026 FlowDL / n2geek

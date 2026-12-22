# FlowDL v2.0 — Cœur Natif Rust + Interface Identique (Windows & macOS)

FlowDL v2 conserve **exactement l'interface habituelle** (onglets Vidéos, Audios, Miniatures, Historique, Paramètres, modales, journal console) tout en remplaçant intégralement Electron/Node.js par un **cœur 100 % Rust (Tauri v2)**.

- **Zéro Electron, zéro Chromium embarqué** — WebView native système (WebView2 sous Windows, WebKit sous macOS).
- **Zéro compte, zéro serveur tiers** — utilisation immédiate, 100 % locale et privée.
- **Multi-plateforme & natif** — Windows 10/11 (`x64`), macOS Apple Silicon (`ARM64` M1–M4) et macOS Intel (`x86_64`).
- **Moteurs auto-gérés par architecture** — télécharge `yt-dlp` et le `FFmpeg` natif adapté au processeur (avec retrait automatique de la quarantaine macOS).
- **Release Notes visuelles intégrées** — affichées **avant** chaque mise à jour et **automatiquement au premier démarrage** d'une nouvelle version (avec bannières et images).

---

## Publier une nouvelle version (1 seul fichier à modifier !)

À chaque nouvelle version, il suffit d'éditer **`package.json`** :

1. Changez `"version"` (ex: `"2.0.1"`).
2. Mettez à jour `"releaseNotes"` (`title`, `subtitle`, `date`, `heroImage`, `highlights`, `improvements`, `fixes`).
   - Les images locales vont dans `ui/assets/release/` (ex: `"image": "assets/release/ma-feature.png"`).
   - `tauri.conf.json` lit automatiquement `"version": "../package.json"`.
   - Rust embarque automatiquement `releaseNotes` pour la fenêtre *« Nouveautés »* au premier lancement.
   - GitHub Actions (`packaging/generate_release_notes.py`) génère automatiquement `release-notes.json` (avec URLs d'images absolues) et la description Markdown de la GitHub Release.
3. Commitez, taguez et poussez :
   ```bash
   git add .
   git commit -m "chore: release v2.0.1"
   git tag v2.0.1
   git push origin main --tags
   ```

GitHub Actions compile et publie automatiquement :
- `FlowDL_Setup_x64.exe` (installateur Windows Inno Setup)
- `FlowDL-Windows-x64-portable.zip` (portable Windows)
- `FlowDL-macOS-arm64.dmg` & `.zip` (Apple Silicon M1–M4)
- `FlowDL-macOS-x64.dmg` & `.zip` (Mac Intel x86_64)
- `release-notes.json` (notes de version visuelles lues par l'updater)
- `SHA256SUMS.txt`

---

## Développement local

```bash
# Tests unitaires Rust
cargo test --manifest-path src-tauri/Cargo.toml

# Build release optimisé
cargo build --manifest-path src-tauri/Cargo.toml --release
```

---

## Optionnel : signature & notarisation Apple Developer ID

Par défaut, les builds macOS utilisent une signature **ad-hoc** (`codesign --sign -`) pour tourner sur Apple Silicon sans certificat payant. L'ajout des secrets suivants dans **Settings → Secrets and variables → Actions** active automatiquement la signature officielle et la notarisation Apple :

- `APPLE_CERTIFICATE` (`.p12` en base64)
- `APPLE_CERTIFICATE_PASSWORD`
- `APPLE_SIGNING_IDENTITY`
- `APPLE_ID`
- `APPLE_APP_PASSWORD`
- `APPLE_TEAM_ID`

---

## Licence

MIT — © 2026 FlowDL / n2geek

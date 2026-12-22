# FlowDL — Instructions Projet (Antigravity)

Ce fichier est chargé automatiquement par Antigravity sur n'importe quelle machine (Windows ou macOS) afin de conserver tout le contexte et les règles du projet.

## Architecture
- **`src-tauri/`** : cœur **100 % Rust (Tauri v2)** — téléchargement `yt-dlp` / `FFmpeg`, gestion multi-OS/arch (`platform.rs`), persistance atomique (`storage.rs`), updater GitHub Releases (`updater.rs`), notes de version embarquées (`release_notes.rs`), tray icon et menus natifs.
- **`ui/`** : interface web originale v1.x restaurée à l'identique (`index.html`, `styles.css`, `renderer.js`, `api-bridge.js`, `assets/release/`). Embarquée dans le binaire via Tauri (`frontendDist: "../ui"`, `custom-protocol` activé par défaut).
- **`package.json`** : **unique source de vérité** pour `"version"` et `"releaseNotes"` (lus par `src-tauri/tauri.conf.json`, embarqués par `src-tauri/src/release_notes.rs` via `include_str!("../../package.json")`, et extraits par `packaging/generate_release_notes.py` lors des releases).
- **`packaging/`** : scripts de packaging macOS (`package_macos.sh`, `Info.plist.in`, `entitlements.plist`, `generate_icns.py`), Windows (`windows/FlowDL.iss`) et générateur de release notes (`generate_release_notes.py`).
- **`website/`** : site statique autonome (sans PHP/SQL/comptes) avec détection OS/arch, hydratation live des releases GitHub et guides visuels Gatekeeper/SmartScreen.
- **`legacy_python/`** : archive conservée intacte. Ne pas modifier sauf demande explicite.
- **`server/`** et **`website/api/config.local.php`** : fichiers locaux non suivis par Git (ne pas supprimer / ne pas commiter).

## Règles produit impératives
1. **Langue** : toujours répondre à l'utilisateur en **français**.
2. **Pas de mention de la stack dans l'app** : ne jamais afficher `Rust`, `Tauri` ou `GPUI` dans l'interface desktop (`ui/`, barre de titre, Paramètres, À propos, menu tray, ni le texte de `releaseNotes` dans `package.json`). Le site web (`website/`), lui, parle bien de la réécriture Rust et de la sortie macOS.
3. **Interface identique à l'originale** : conserver la structure, le style, les onglets, les modales et les contrôles de `ui/` (les boutons de fenêtre Windows sont masqués automatiquement sur macOS via `html.is-mac`).
4. **Zéro système de compte** : aucun login, auth, PHP, PHPMailer ou base SQL dans l'app ou le site.
5. **1 seul fichier pour publier une version** : à chaque nouvelle version, éditer uniquement `package.json` (`version` + `releaseNotes`). Les images locales des notes de version vont dans `ui/assets/release/` (ex: `"assets/release/v2.1.png"`).

## Commandes utiles (macOS & Windows)
```bash
# Vérifications rapides
node --check ui/renderer.js && node --check ui/api-bridge.js && node --check website/app.js
cargo test --manifest-path src-tauri/Cargo.toml

# Build release natif
cargo build --manifest-path src-tauri/Cargo.toml --release

# Packaging local macOS (.app, .dmg, .zip) — sur Mac Apple Silicon :
./packaging/macos/package_macos.sh aarch64-apple-darwin arm64 2.0.0
# Sur Mac Intel :
./packaging/macos/package_macos.sh x86_64-apple-darwin x64 2.0.0

# Test local de l'extraction des release notes
python3 packaging/generate_release_notes.py v2.0.0 /tmp/flowdl-meta
```

## Publication d'une release GitHub
Dépôt officiel : `https://github.com/n2geek/FlowDL.git`
```bash
git add -A
git commit -m "chore: release vX.Y.Z"
git tag -a vX.Y.Z -m "FlowDL vX.Y.Z"
git push origin main
git push origin refs/tags/vX.Y.Z
```
Toujours pousser **uniquement le nouveau tag** (`refs/tags/vX.Y.Z`) plutôt que `--tags` afin de ne pas repousser d'anciens tags locaux.

## Notes CI/CD GitHub Actions
- **`macos-14` a été retiré** par GitHub en novembre 2026.
- Le pool public de runners macOS ARM64 (`macos-15` / `macos-latest`) étant régulièrement saturé, les workflows **`ci.yml`** et **`release.yml`** cross-compilent **`aarch64-apple-darwin`** directement sur **`macos-15-intel`** avec `MACOSX_DEPLOYMENT_TARGET=12.0`.
- Par défaut, les builds macOS sont signés en **ad-hoc** (`codesign --sign -`). Ajouter les secrets `APPLE_*` dans GitHub active automatiquement la signature Developer ID et la notarisation.
- Respecter les fins de ligne définies dans `.gitattributes` (`LF` pour `*.sh`, `*.plist*`, `*.yml`, `*.yaml` ; `CRLF` pour `*.iss`).
- Les workflows utilisent `concurrency` pour annuler automatiquement les runs remplacés.

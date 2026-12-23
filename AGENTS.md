# FlowDL : Instructions projet

Ce fichier conserve le contexte et les règles produit du dépôt pour toutes les sessions.

## Architecture
- `src-tauri/` : cœur applicatif (téléchargements `yt-dlp` / `FFmpeg`, gestion multi-OS, persistance locale, updater GitHub Releases, barre des menus / notification, gestion du plein écran et du masquage du Dock sur macOS).
- `ui/` : interface desktop locale (Poppins embarquée dans `ui/fonts/`, icônes SVG inline, aucune dépendance externe).
- `package.json` : source unique de `"version"` et `"releaseNotes"` (lus par `src-tauri/tauri.conf.json`, embarqués par `src-tauri/src/release_notes.rs`, extraits par `packaging/generate_release_notes.py`).
- `packaging/` : scripts de packaging macOS, installateur Windows (`windows/FlowDL.iss`) et générateur de notes de version.
- `website/` : site statique autonome déployé sur GitHub Pages via `.github/workflows/pages.yml` (`https://n2geek.github.io/FlowDL/`).
- `legacy_python/` : archive intacte, ne pas modifier sauf demande explicite.
- `server/` et `website/api/config.local.php` : fichiers locaux ignorés par Git, ne pas supprimer ni commiter.

## Règles produit impératives
1. **Langue** : toujours répondre à l'utilisateur en français.
2. **Aucun tiret cadratin** : ne jamais utiliser le caractère U+2014 (tiret cadratin) nulle part (app, site, README, release notes, scripts, commentaires, réponses).
3. **Zéro jargon technique dans le contenu visible** : ne pas mentionner de stack technique ni de termes internes dans l'application, les release notes ou le site.
4. **Ne pas transformer les consignes en slogans** : ne jamais écrire de commentaires ou badges du type « sans compte », « sans pub », « sans serveur » dans l'app ou sur le site.
5. **Style sobre et fidèle** : conserver la palette sombre bleu/violet FlowDL et la police **Poppins**. Éviter les effets glow, le glassmorphism excessif et les boîtes imbriquées inutiles.
6. **macOS** :
   - Navigation centrée dans la barre de titre (`grid-template-columns: 1fr auto 1fr`).
   - Boutons de fenêtre (traffic lights) alignés proprement.
   - Marge gauche retirée automatiquement en plein écran (`html.is-fullscreen`).
   - Paramètre « Masquer du Dock en arrière-plan » (`hideDockIconWhenHidden`).
7. **Release notes courtes** : aller à l'essentiel, quelques lignes lisibles en quelques secondes.
8. **Captures réelles uniquement** : toute image du site, du guide d'installation ou des release notes doit être une vraie capture basée sur l'application (ou du système réel). Ne jamais dessiner de fausses interfaces en HTML ni générer par IA des images sans rapport avec l'app.
9. **Gestion complète** : l'assistant gère l'intégration, les builds, les tests, les captures et la publication des releases.

## Publication d'une release
Mettre à jour uniquement `package.json` (`version` + `releaseNotes`) et ajouter les vraies captures dans `ui/assets/release/` (ainsi que `Cargo.toml` si besoin pour aligner la version), puis :
```bash
git add -A
git commit -m "chore: release vX.Y.Z"
git tag -a vX.Y.Z -m "FlowDL vX.Y.Z"
git push origin main
git push origin refs/tags/vX.Y.Z
```
Toujours pousser uniquement le nouveau tag (`refs/tags/vX.Y.Z`), jamais `--tags`.

## Notes CI/CD
- macOS Intel (`x86_64-apple-darwin`) est figé sur la dernière version stable `v2.2.1` ; `ci.yml` et `release.yml` compilent uniquement `aarch64-apple-darwin` (cross-compilé sur `macos-15-intel`, qui démarre en quelques secondes contrairement à la file `macos-15` ARM64) avec `MACOSX_DEPLOYMENT_TARGET=12.0` et `x86_64-pc-windows-msvc`.
- `ci.yml` et `release.yml` partagent le même cache Cargo release (`shared-key: flowdl-<target>`, sauvegardé uniquement sur `main`) : `ci.yml` réchauffe le cache release sur `main` et `release.yml` le réutilise directement sur les tags `v*` sans recompiler toutes les dépendances ni perdre de temps en sauvegarde sur tag.
- Les tests unitaires Rust s'exécutent en profil `--release --lib` sur Windows (le binaire ARM64 ne s'exécute pas sur le runner Intel).
- `ci.yml` ignore les modifications dans `website/**`, `docs/**`, `README.md` et `AGENTS.md`.
- `pages.yml` déploie `website/` sur GitHub Pages à chaque push sur `main`.
- Fins de ligne définies dans `.gitattributes` (`LF` pour `*.sh`, `*.plist*`, `*.yml`, `*.yaml` ; `CRLF` pour `*.iss`).

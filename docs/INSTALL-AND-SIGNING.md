# Packaging, Apple Notarization & Homebrew Distribution

SHOWDECK is designed so non-technical creators never need Terminal, Node, or Bun.

## 1. Automated Cross-Platform Releases (GitHub Actions)

Tag and push a version to automatically build and publish macOS `.dmg` (Apple Silicon & Intel), Windows `.zip`, Linux `.tar.gz`, and `SHA256SUMS.txt` on GitHub Releases:

```bash
git tag v0.4.0
git push origin v0.4.0
```

You can also trigger a build manually anytime from **GitHub → Actions → Release SHOWDECK Installers → Run workflow**.

## 2. Building a Local macOS `.dmg` (with Optional Apple Developer Signing)

Requires Bun (`curl -fsSL https://bun.sh/install | bash`):

```bash
sh scripts/package.sh 0.4.0
```

Output: `dist/SHOWDECK-0.4.0-macos-arm64.dmg` (self-contained `SHOWDECK.app` with `ui/` and `SHOWDECK.icns` bundled inside, writing user settings/sessions/sounds to `~/Library/Application Support/SHOWDECK`).

### Signing & Notarizing with Your Apple Developer Account

Once you are on a Mac with your **Developer ID Application** certificate installed in Keychain:

1. Save a notarytool keychain profile once:
   ```bash
   xcrun notarytool store-credentials "showdeck-notary" \
     --apple-id "you@example.com" \
     --team-id "YOURTEAMID" \
     --password "xxxx-xxxx-xxxx-xxxx"
   ```
2. Find your signing identity:
   ```bash
   security find-identity -v -p codesigning
   ```
3. Build a signed + notarized `.dmg` that opens with a single click and zero Gatekeeper warnings:
   ```bash
   APPLE_SIGN_IDENTITY="Developer ID Application: Your Name (YOURTEAMID)" \
   APPLE_NOTARY_PROFILE="showdeck-notary" \
     sh scripts/package.sh 0.4.0
   ```

## 3. Publishing on Homebrew (`brew install --cask`)

1. Create a public repo named `funstuie-bit/homebrew-tap`.
2. Copy `packaging/homebrew/showdeck.rb` into `Casks/showdeck.rb` in that repo.
3. Paste the `sha256` hashes from your GitHub Release's `SHA256SUMS.txt`.
4. Anyone on macOS can now install and update SHOWDECK with:
   ```bash
   brew install --cask funstuie-bit/tap/showdeck
   ```

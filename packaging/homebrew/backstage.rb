# Homebrew Cask formula for BACKSTAGE.
#
# To publish via Homebrew:
#   1. Create a public repo: https://github.com/funstuie-bit/homebrew-tap
#   2. Copy this file to Casks/backstage.rb inside that repo
#   3. After tagging a release (e.g. git tag v0.4.0 && git push --tags),
#      update `version` and the two `sha256` values from SHA256SUMS.txt
#   4. Anyone on macOS can install with:
#        brew install --cask funstuie-bit/tap/backstage

cask "backstage" do
  arch arm: "arm64", intel: "x64"

  version "0.4.0"
  sha256 arm:   "REPLACE_WITH_ARM64_DMG_SHA256",
         intel: "REPLACE_WITH_X64_DMG_SHA256"

  url "https://github.com/funstuie-bit/backstage/releases/download/v#{version}/BACKSTAGE-#{version}-macos-#{arch}.dmg"
  name "BACKSTAGE"
  desc "Local-first creator studio for live streamers (TikTok LIVE, OBS, overlays & clips)"
  homepage "https://github.com/funstuie-bit/backstage"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "BACKSTAGE.app"

  zap trash: [
    "~/Library/Application Support/BACKSTAGE",
  ]
end

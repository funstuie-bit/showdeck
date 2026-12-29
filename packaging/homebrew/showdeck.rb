# Homebrew Cask formula for SHOWDECK.
#
# To publish via Homebrew:
#   1. Create a public repo: https://github.com/funstuie-bit/homebrew-tap
#   2. Copy this file to Casks/showdeck.rb inside that repo
#   3. After tagging a release (e.g. git tag v0.4.0 && git push --tags),
#      update `version` and the two `sha256` values from SHA256SUMS.txt
#   4. Anyone on macOS can install with:
#        brew install --cask funstuie-bit/tap/showdeck

cask "showdeck" do
  arch arm: "arm64", intel: "x64"

  version "0.12.0"
  sha256 arm:   "236c41e2363f398e99f04bc67b9209e8dac5a9ad0404384c8d28930a6cd9515b",
         intel: "64405945ba0677e32899e983a55266e6bea4fdb71f5714507e1d0a7be762c882"

  url "https://github.com/funstuie-bit/showdeck/releases/download/v#{version}/SHOWDECK-#{version}-macos-#{arch}.dmg"
  name "SHOWDECK"
  desc "Local-first creator studio for live streamers (TikTok LIVE, OBS, overlays & clips)"
  homepage "https://github.com/funstuie-bit/showdeck"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "SHOWDECK.app"

  zap trash: [
    "~/Library/Application Support/SHOWDECK",
  ]
end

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

  version "0.6.0"
  sha256 arm:   "5b13319006b1835ce177b5589271330f13acd40519b57f7ac4ce6f9a56b944b2",
         intel: "7fde4cab76f50e25f09c9b70c5ee730cdf7d330045689669e9c53d3abbd975ae"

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

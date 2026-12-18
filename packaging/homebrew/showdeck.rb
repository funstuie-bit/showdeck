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

  version "0.5.0"
  sha256 arm:   "55878683a92fd5044f7861e9816eb40ed360d3d6304a01853f799d3e4eb88afc",
         intel: "fea0cd8b543759d0281b628a679505acc7a95bacec0022da3c2132cfa31593f4"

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

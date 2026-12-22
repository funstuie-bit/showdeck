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

  version "0.8.0"
  sha256 arm:   "2733b29c2257479944c6ece4d8ab6ba2b106bd89e9aec8b2b5f0a9948fcf4db2",
         intel: "00d5ce1d72998b81e8e49ce5ae24a9274c8ab9912534ff4f8ce153ca20684a7f"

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

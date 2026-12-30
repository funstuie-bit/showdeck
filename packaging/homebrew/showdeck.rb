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

  version "0.12.1"
  sha256 arm:   "7911a979417aed58bed0803653ff1cd0e86d8ebcd597f30396d115c406d48615",
         intel: "daa8218e1c91d82a6cce9a07a613b0ebc84a800269451a04555cbac128b8d95f"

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

#!/bin/bash
# Sets up macOS signing and notarization for the release workflow, then starts a signed release.
#
#   scripts/setup-mac-signing.sh                 # use the Developer ID certificate in your keychain
#                                                # (create it in Xcode first), or make one via the website
#   scripts/setup-mac-signing.sh existing.p12    # reuse a Developer ID .p12 you already have
#
# It sets MAC_CSC_LINK, MAC_CSC_KEY_PASSWORD, APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and
# APPLE_TEAM_ID on the repository. Passwords are read from the terminal and passed to gh on
# stdin, never as arguments. The key and .p12 stay in ~/.open-bunq-signing: back them up.
set -euo pipefail

REPO="${REPO:-darasus/open-bunq}"
SIBLING_REPO="darasus/open-trading-212"
DIR="$HOME/.open-bunq-signing"
G2_CA_URL="https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

command -v gh >/dev/null || die "Install the GitHub CLI first: brew install gh"
command -v openssl >/dev/null || die "openssl not found"
gh auth status >/dev/null 2>&1 || die "Run 'gh auth login' first"
gh repo view "$REPO" >/dev/null || die "Cannot access $REPO"

mkdir -p "$DIR"
chmod 700 "$DIR"

# OpenSSL 3 writes .p12 files with AES by default, which macOS `security import` rejects.
LEGACY=()
if openssl version | grep -q '^OpenSSL 3'; then LEGACY=(-legacy); fi

if [ $# -ge 1 ]; then
  # --- Reuse an existing .p12 ---
  P12="$1"
  [ -f "$P12" ] || die "No such file: $P12"
  read -r -s -p "Password of $P12: " P12_PASSWORD; echo
  CERT_PEM="$(openssl pkcs12 ${LEGACY[@]+"${LEGACY[@]}"} -in "$P12" -nokeys -clcerts -passin fd:3 3<<<"$P12_PASSWORD" 2>/dev/null)" \
    || die "Could not open $P12 with that password"
else
  STAMP="$(date +%Y%m%d-%H%M%S)"
  KEY="$DIR/developer-id-$STAMP.key"
  P12="$DIR/developer-id-$STAMP.p12"
  WORK="$(mktemp -d "$DIR/work.XXXXXX")"
  trap 'rm -rf "$WORK"' EXIT

  if security find-identity -v -p codesigning | grep -q '"Developer ID Application: '; then
    # --- Export the Developer ID Application identity already in the keychain (from Xcode) ---
    say "Exporting your Developer ID Application certificate from the login keychain"
    echo "macOS asks to allow 'security' to export each signing key: enter your Mac login password"
    echo "and click Allow (once per key, so you may see more than one prompt)."
    EXPORT_PW="$(openssl rand -hex 16)"
    security export -k "$HOME/Library/Keychains/login.keychain-db" -t identities -f pkcs12 \
      -P "$EXPORT_PW" -o "$WORK/all.p12" >/dev/null
    # The export holds every identity in the keychain; split it into one file per cert and key.
    openssl pkcs12 ${LEGACY[@]+"${LEGACY[@]}"} -in "$WORK/all.p12" -nokeys -clcerts -passin fd:3 3<<<"$EXPORT_PW" \
      | awk -v d="$WORK" '/BEGIN CERTIFICATE/{n++; f=d"/cert-"n".pem"} f{print >f} /END CERTIFICATE/{f=""}'
    openssl pkcs12 ${LEGACY[@]+"${LEGACY[@]}"} -in "$WORK/all.p12" -nocerts -nodes -passin fd:3 3<<<"$EXPORT_PW" 2>/dev/null \
      | awk -v d="$WORK" '/BEGIN .*PRIVATE KEY/{n++; f=d"/key-"n".pem"} f{print >f} /END .*PRIVATE KEY/{f=""}'
    # Use the Developer ID Application certificate that is still valid the longest.
    BEST="" BEST_END=0
    for c in "$WORK"/cert-*.pem; do
      [ -f "$c" ] || continue
      openssl x509 -noout -subject -in "$c" | grep -q 'Developer ID Application' || continue
      openssl x509 -noout -checkend 0 -in "$c" >/dev/null || continue
      END="$(date -j -f '%b %e %T %Y %Z' "$(openssl x509 -noout -enddate -in "$c" | cut -d= -f2)" +%s 2>/dev/null || echo 1)"
      if [ "$END" -gt "$BEST_END" ]; then BEST="$c" BEST_END="$END"; fi
    done
    [ -n "$BEST" ] || die "No valid Developer ID Application certificate in the keychain export"
    CERT_PEM="$(cat "$BEST")"
    CERT_MOD="$(openssl x509 -noout -modulus -in "$BEST" | openssl md5)"
    for k in "$WORK"/key-*.pem; do
      [ -f "$k" ] || continue
      if [ "$(openssl rsa -noout -modulus -in "$k" 2>/dev/null | openssl md5)" = "$CERT_MOD" ]; then
        cp "$k" "$KEY"
        break
      fi
    done
    [ -f "$KEY" ] || die "Found the certificate but not its private key in the keychain"
    chmod 600 "$KEY"
  else
    # --- Create a new Developer ID Application certificate through the developer website ---
    CSR="$DIR/developer-id-$STAMP.certSigningRequest"
    read -r -p "Your Apple ID email (used in the certificate request and for notarization): " APPLE_ID
    [ -n "$APPLE_ID" ] || die "Apple ID is required"

    say "Generating a private key and certificate signing request"
    openssl genrsa -out "$KEY" 2048 2>/dev/null
    chmod 600 "$KEY"
    openssl req -new -key "$KEY" -out "$CSR" -subj "/emailAddress=$APPLE_ID/CN=open-bunq Developer ID/C=NL"
    echo "CSR: $CSR"

    say "Now in your browser (opening it for you):"
    cat <<EOF
  1. Pick "Developer ID Application" and click Continue.
     (No certificate types listed? Create it in Xcode instead: Settings → Accounts →
     Manage Certificates → + → Developer ID Application, then run this script again.)
  2. Choose "G2 Sub-CA", upload:
       $CSR
  3. Download the certificate (developerID_application.cer).
EOF
    open "https://developer.apple.com/account/resources/certificates/add" 2>/dev/null || true
    open -R "$CSR" 2>/dev/null || true

    DEFAULT_CER="$HOME/Downloads/developerID_application.cer"
    read -r -p "Path to the downloaded .cer [$DEFAULT_CER]: " CER
    CER="${CER:-$DEFAULT_CER}"
    CER="${CER/#\~/$HOME}"
    [ -f "$CER" ] || die "No such file: $CER"

    CERT_PEM="$(openssl x509 -inform DER -in "$CER" 2>/dev/null || openssl x509 -in "$CER")"
    # The certificate must belong to the key we just made.
    [ "$(openssl x509 -noout -modulus <<<"$CERT_PEM" | openssl md5)" = "$(openssl rsa -noout -modulus -in "$KEY" 2>/dev/null | openssl md5)" ] \
      || die "That certificate was not issued for $CSR. Upload this run's CSR and download again."
  fi

  say "Packing the key, certificate and Apple's Developer ID G2 CA into a .p12"
  curl -fsSL "$G2_CA_URL" | openssl x509 -inform DER -out "$DIR/DeveloperIDG2CA.pem"
  P12_PASSWORD="$(openssl rand -base64 24)"
  openssl pkcs12 -export ${LEGACY[@]+"${LEGACY[@]}"} -inkey "$KEY" -in <(printf '%s\n' "$CERT_PEM") \
    -certfile "$DIR/DeveloperIDG2CA.pem" -name "Developer ID Application" \
    -out "$P12" -passout fd:3 3<<<"$P12_PASSWORD"
  chmod 600 "$P12"
  printf '%s\n' "$P12_PASSWORD" >"$P12.password"
  chmod 600 "$P12.password"
fi

SUBJECT="$(openssl x509 -noout -subject -nameopt multiline <<<"$CERT_PEM")"
grep -q 'Developer ID Application' <<<"$SUBJECT" \
  || die "This is not a Developer ID Application certificate:
$SUBJECT"
TEAM_ID="$(sed -n 's/^ *organizationalUnitName *= *//p' <<<"$SUBJECT" | head -n 1)"
[ -n "$TEAM_ID" ] || read -r -p "Team ID (10 characters, developer.apple.com → Membership): " TEAM_ID
echo "Certificate: $(sed -n 's/^ *commonName *= *//p' <<<"$SUBJECT")"
echo "Team ID:     $TEAM_ID"

if [ -z "${APPLE_ID:-}" ]; then
  read -r -p "Your Apple ID email: " APPLE_ID
fi

say "App-specific password for notarization"
echo "Create one at account.apple.com → Sign-In and Security → App-Specific Passwords."
open "https://account.apple.com/account/manage" 2>/dev/null || true
read -r -s -p "App-specific password (xxxx-xxxx-xxxx-xxxx): " APP_PASSWORD; echo
[ -n "$APP_PASSWORD" ] || die "App-specific password is required"

if xcrun --find notarytool >/dev/null 2>&1; then
  say "Checking the notarization credentials with Apple"
  # notarytool only takes the password as an argument; it is briefly visible to local `ps`.
  if xcrun notarytool history --apple-id "$APPLE_ID" --team-id "$TEAM_ID" --password "$APP_PASSWORD" >/dev/null 2>&1; then
    echo "OK"
  else
    die "Apple rejected the Apple ID, team ID or app-specific password"
  fi
fi

set_secrets() {
  local repo="$1"
  say "Setting secrets on $repo"
  base64 -i "$P12" | tr -d '\n' | gh secret set MAC_CSC_LINK -R "$repo"
  printf '%s' "$P12_PASSWORD" | gh secret set MAC_CSC_KEY_PASSWORD -R "$repo"
  printf '%s' "$APPLE_ID" | gh secret set APPLE_ID -R "$repo"
  printf '%s' "$APP_PASSWORD" | gh secret set APPLE_APP_SPECIFIC_PASSWORD -R "$repo"
  printf '%s' "$TEAM_ID" | gh secret set APPLE_TEAM_ID -R "$repo"
}

set_secrets "$REPO"

read -r -p "Also use this certificate for $SIBLING_REPO? [y/N] " SIBLING
case "$SIBLING" in [yY]*) set_secrets "$SIBLING_REPO" ;; esac

read -r -p "Import the certificate into your login keychain for local signed builds? [y/N] " IMPORT
case "$IMPORT" in
  [yY]*) security import "$P12" -k "$HOME/Library/Keychains/login.keychain-db" -P "$P12_PASSWORD" -T /usr/bin/codesign ;;
esac

read -r -p "Start a signed release of $REPO from main now? [Y/n] " RELEASE
case "$RELEASE" in
  [nN]*) ;;
  *)
    gh workflow run release.yml -R "$REPO" --ref main
    echo "Started. Follow it with: gh run watch -R $REPO \$(gh run list -R $REPO -w release.yml -L 1 --json databaseId -q '.[0].databaseId')"
    ;;
esac

say "Done"
echo "Back up $P12 and its password (in $P12.password) in your password manager."
echo "Later releases must be signed with this certificate for auto-updates to keep working."

#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
script="$PWD/ops/jenkins/miku-release"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export GIT_CONFIG_GLOBAL="$work/gitconfig" GIT_CONFIG_NOSYSTEM=1
git config --global user.name test
git config --global user.email test@example.com
git config --global init.defaultBranch main

expect() { [ "$2" = "$3" ] || { echo "FAILED $1: expected '$3', got '$2'" >&2; exit 1; }; echo "ok  $1"; }
ask() { printf '%s\n' "$1" | RELEASE_SETTINGS="$work/release.conf" "$script" 2>&1; }
refuses() {
    local output
    output="$(ask "$2")" && { echo "FAILED $1: it was accepted" >&2; exit 1; }
    [[ "$output" == *"$3"* ]] || { echo "FAILED $1: $output" >&2; exit 1; }
    echo "ok  $1"
}
calls() { cat "$work/calls" 2> /dev/null || true; rm -f "$work/calls"; }
commit() { git -C "$work/source" commit --quiet --allow-empty --message "$1"; git -C "$work/source" rev-parse HEAD; }

mkdir -p "$work/source/ops/miku"
git -C "$work" init --quiet source
cat > "$work/source/ops/miku/miku" <<TEXT
#!/usr/bin/env bash
echo "\$(basename "\$PWD") \$*" >> "$work/calls"
[ ! -e "$work/fail-\$1" ]
TEXT
chmod +x "$work/source/ops/miku/miku"
git -C "$work/source" add .
first="$(commit first)"
git clone --quiet "$work/source" "$work/live"
git clone --quiet "$work/source" "$work/staging"
printf 'LIVE=%s\nSTAGING=%s\nSETTLE_SECONDS=0\nIMAGE_MINUTES=0\n' "$work/live" "$work/staging" > "$work/release.conf"
second="$(commit second)"
git -C "$work/source" switch --quiet --create other
stranger="$(commit stranger)"
git -C "$work/source" switch --quiet main

refuses "nothing" '' 'Not a request'
refuses "another command" "deploy $second" 'Not a request'
refuses "a short commit" "stage ${second:0:12}" 'Not a request'
refuses "more after the request" "stage $second; id" 'Not a request'
refuses "a name on anything but a release" "stage $second aza" 'Not a request'
refuses "a release nobody approved" "release $second" 'who approved it'
refuses "a commit that is not on main" "stage $stranger" 'is not on main'
refuses "an unknown commit" "stage $(printf '%040d' 1)" 'is not on main'
if RELEASE_SETTINGS="$work/release.conf" "$script" stage < /dev/null > /dev/null 2>&1; then echo "FAILED: took an argument" >&2; exit 1; fi
expect "none of those ran anything" "$(calls)" ''

ask "stage $second" > /dev/null
expect "staging: deploy, rehearse on live data, then check" "$(calls)" "staging fetch $second
staging deploy $second --migrate
live rehearse $second
staging smoke"
expect "staging has the commit" "$(git -C "$work/staging" rev-parse HEAD)" "$second"
expect "live does not yet" "$(git -C "$work/live" rev-parse HEAD)" "$first"

ask "changes $second" > /dev/null
expect "changes are asked of live" "$(calls)" "live changes $second"

touch "$work/fail-approve"
refuses "a release that did not pass" "release $second aza" ''
expect "nothing after the refusal" "$(calls)" "live approve $second --by aza"
expect "live did not move" "$(git -C "$work/live" rev-parse HEAD)" "$first"
rm "$work/fail-approve"

ask "release $second aza" > /dev/null
expect "live: approve, deploy, then check" "$(calls)" "live approve $second --by aza
live deploy $second --migrate
live check"
expect "live has the commit" "$(git -C "$work/live" rev-parse HEAD)" "$second"

touch "$work/fail-check"
refuses "a release that is not well afterwards" "release $second aza" 'To go back'
rm "$work/fail-check" "$work/calls"
refuses "an older commit" "release $first aza" 'already has something newer'
calls > /dev/null

third="$(commit third)"
touch "$work/fail-rehearse"
refuses "a migration that fails on live data" "stage $third" ''
[[ "$(calls)" != *smoke* ]] || { echo "FAILED: smoke ran after a failed rehearsal" >&2; exit 1; }
rm "$work/fail-rehearse"
touch "$work/fail-fetch"
refuses "an image that never comes" "stage $third" 'No image after 0 minutes'
calls > /dev/null
git -C "$work/live" switch --quiet --detach
rm "$work/fail-fetch"
refuses "a checkout that is not on main" "release $third aza" 'does not have main checked out'

version="$PWD/ops/jenkins/release-version"
released() { (cd "$work/source" && "$version" "$@"); }
write_version() {
    printf '{\n  "name": "miku",\n  "version": "%s",\n  "private": true\n}\n' "$1" > "$work/source/package.json"
    git -C "$work/source" add package.json
}
if released > /dev/null 2>&1; then echo "FAILED: answered without a version" >&2; exit 1; fi
write_version 1.0.0
commit "start counting" > /dev/null
write_version 1.1.0
release="$(commit "release 1.1.0")"
expect "a commit with a new version is a release" "$(released)" v1.1.0
expect "the next commit is not" "$(commit "more work" > /dev/null; released)" ''
expect "an earlier commit can be asked about" "$(released "$release")" v1.1.0
git -C "$work/source" switch --quiet --create next
commit "work on a branch" > /dev/null
write_version 1.2.0
commit "release 1.2.0" > /dev/null
git -C "$work/source" switch --quiet main
git -C "$work/source" merge --quiet --no-ff --message "merge the release" next
expect "a merged release is a release" "$(released)" v1.2.0
printf '\nAll release checks passed\n'

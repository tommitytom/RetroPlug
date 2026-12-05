#!/usr/bin/env bash
#
# First-time devcontainer setup: pull submodules, configure CMake. Building
# is left to the user / CMake-tools so this finishes fast (~30s).
#
# After this completes the workspace is ready to build:
#   pnpm build         # full build (all plugin formats + CLI)
#   pnpm smoke         # mGB chord smoke render
#   pnpm screenshot    # capture the standalone UI

set -e

# Allow the current user to create sibling worktrees
sudo chmod 775 /workspaces
sudo chown "$(id -u):$(id -g)" /workspaces

cd "$(dirname "$0")/.."

# Claude Code state lives in /workspaces/.claude on the host bind mount (one
# level above the repo), so it survives container rebuilds without a Docker
# volume. Symlink Claude's expected paths to it.
echo "==> Wiring Claude Code state to /workspaces/.claude..."
mkdir -p /workspaces/.claude
[ -e /workspaces/.claude.json ] || echo '{}' > /workspaces/.claude.json
ln -sfn /workspaces/.claude       "${HOME}/.claude"
ln -sfn /workspaces/.claude.json  "${HOME}/.claude.json"

# Git and gh state live in /workspaces/.config the same way, so pushing works without VS Code's forwarded SSH
# agent or credential helper. ~/.config/gh holds gh's login (`gh auth login` once; its token is the git
# credential), and ~/.config/git/config - which git reads as global config - holds the identity, gh as the
# github.com credential helper, and a rewrite of git@github.com: to https:// so SSH remotes and submodules
# (deps/dpf.js) go over HTTPS. A fresh /workspaces/.config/git/config is seeded once; edit it, not ~/.gitconfig.
echo "==> Wiring git + gh state to /workspaces/.config..."
mkdir -p /workspaces/.config/gh /workspaces/.config/git
chmod 700 /workspaces/.config /workspaces/.config/gh /workspaces/.config/git
mkdir -p "${HOME}/.config"
[ -d "${HOME}/.config/gh" ] && [ ! -L "${HOME}/.config/gh" ] && cp -a --update=none "${HOME}/.config/gh/." /workspaces/.config/gh/ && rm -rf "${HOME}/.config/gh"
ln -sfn /workspaces/.config/gh  "${HOME}/.config/gh"
ln -sfn /workspaces/.config/git "${HOME}/.config/git"
GITCFG=/workspaces/.config/git/config
if [ ! -f "$GITCFG" ]; then
    git config --file "$GITCFG" url."https://github.com/".insteadOf "git@github.com:"
    git config --file "$GITCFG" --add url."https://github.com/".insteadOf "ssh://git@github.com/"
    git config --file "$GITCFG" credential."https://github.com".helper ""
    git config --file "$GITCFG" --add credential."https://github.com".helper "!/usr/bin/gh auth git-credential"
    chmod 600 "$GITCFG"
    echo "post-create: seeded $GITCFG - set user.name / user.email there, and run 'gh auth login' if gh is not logged in"
fi

# Orca's profile lives in /workspaces/.orca-state on the host bind mount, the
# same idiom as .claude above: `orca serve` runs in this container (see
# start-orca-serve.sh) and its paired devices, settings and worktree metadata
# have to outlive a rebuild. ~/.orca-remote is where the desktop app installs
# its SSH-side runtime, kept here so an SSH session does not re-download it.
echo "==> Wiring Orca state to /workspaces/.orca-state..."
mkdir -p /workspaces/.orca-state/home /workspaces/.orca-state/profile /workspaces/.orca-state/remote
mkdir -p "${HOME}/.config"
for pair in "${HOME}/.orca:home" "${HOME}/.config/orca:profile" "${HOME}/.orca-remote:remote"; do
    link="${pair%:*}"
    dest="/workspaces/.orca-state/${pair##*:}"
    # A real directory from a pre-Orca-state container is migrated, not shadowed:
    # ln -sfn onto an existing dir would plant the link *inside* it.
    if [ -d "$link" ] && [ ! -L "$link" ]; then
        cp -a --update=none "$link/." "$dest/" && rm -rf "$link"
    fi
    ln -sfn "$dest" "$link"
done

# Install the self-updating native Claude CLI for this user (~/.local/bin, first
# on PATH) so the terminal `claude` matches the VSCode extension's version and
# shares the same ~/.claude state — instead of a root-owned npm global the user
# can't update. Non-fatal: a failed install (e.g. offline) must not block setup.
echo "==> Installing the native Claude CLI (per-user, self-updating)..."
if curl -fsSL https://claude.ai/install.sh -o /tmp/claude-install.sh \
   && bash /tmp/claude-install.sh; then
    rm -f /tmp/claude-install.sh
else
    echo "WARNING: native Claude CLI install failed (offline?); skipping." >&2
fi

# The extension runs its own onboarding and never writes this flag, so a fresh
# standalone CLI would otherwise show its first-run wizard. Set it in the shared
# config (tolerates an empty/missing .claude.json on a fresh state dir).
python3 - <<'PY' || echo "WARNING: could not set hasCompletedOnboarding" >&2
import json, os, tempfile
real = os.path.realpath(os.path.expanduser('~/.claude.json'))
try:
    with open(real) as f:
        d = json.load(f)
    if not isinstance(d, dict):
        d = {}
except (FileNotFoundError, json.JSONDecodeError):
    d = {}
if not d.get('hasCompletedOnboarding'):
    d['hasCompletedOnboarding'] = True
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(real), prefix='.claude.json.')
    with os.fdopen(fd, 'w') as f:
        json.dump(d, f, indent=2)
    os.replace(tmp, real)
PY

# Seed pi's provider config for the host's local LLM server. Copy only when
# absent: this file is the starting point, not the source of truth — pi rewrites
# ~/.pi/agent/models.json itself, and the apt-pi-state volume carries hand edits
# across rebuilds. Overwriting here would silently revert them every rebuild.
PI_MODELS="$HOME/.pi/agent/models.json"
if [ ! -f "$PI_MODELS" ]; then
    echo "post-create: seeding $PI_MODELS from .devcontainer/pi-models.json"
    mkdir -p "$(dirname "$PI_MODELS")"
    cp .devcontainer/pi-models.json "$PI_MODELS"
else
    echo "post-create: $PI_MODELS exists, leaving it alone"
fi

unset NODE_OPTIONS

echo "==> Configuring git-lfs..."
git lfs install
git lfs pull

echo "==> Initializing git submodules..."
git submodule update --init --recursive

echo "==> Installing workspace deps (pnpm)..."
# Root is a pnpm workspace (packages/*) that consumes the generic dpf.js
# framework via a `link:` dep to the ../dpf.js sibling repo (resolved at CMake
# configure time by `require.resolve`). pnpm is provided by corepack (see
# Dockerfile) and resolved from the "packageManager" field.
if [ ! -d node_modules ]; then
    pnpm install
fi

# The UI bundle's react/react-reconciler/scheduler (and @types/react for IDE)
# resolve from ../dpf.js/deps/lv_binding_js/node_modules: the lv_binding_js
# renderer lives in the dpf.js repo since restructure-07, and that repo owns its
# own dependency install. Nothing to install here.

echo "==> Configuring CMake..."
mkdir -p build
cmake -S . -B build

cat <<'EOF'

==> Devcontainer ready.

Next steps:
  pnpm configure                          # cmake configure (enables tests + CLI)
  pnpm build                              # full build (all plugin formats + CLI)
  pnpm smoke                              # smoke-test retroplug-cli end-to-end
  pnpm screenshot                         # capture standalone UI -> /tmp/retroplug.png

Agent tooling docs: see AGENTS.md ("Agent workflows" section).
EOF

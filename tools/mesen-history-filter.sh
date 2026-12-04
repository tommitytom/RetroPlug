#!/usr/bin/env bash
# Rewrites a branch of a SCRATCH clone of RetroPlug into the Mesen repo's layout (docs/downloadable-packs-part2b-plan.md):
#   packages/mesen/...                  -> ...                        (the package at the root)
#   deps/mesen/...                      -> deps/mesen/...             (the core, before it moved into the package)
#   packages/native/src/system/mesen/...-> native/src/system/mesen/... (the package code's two earlier homes)
#   src/system/mesen/...                -> native/src/system/mesen/...
# Everything else is dropped, a commit left with nothing to change is pruned, and each commit gains a
# `RetroPlug-commit: <its RetroPlug sha>` trailer. When one tree holds two prefixes that land on the same path, the newer
# layout wins (the order above). The rewrite is deterministic, so a branch that shares history with an earlier cut
# rewrites its shared commits to the same ones, and its own commits port onto the Mesen repo.
#
#   tools/mesen-history-filter.sh <scratch-repo> <branch>   rewrite <branch> in place (refs/original/ keeps the old)
#   tools/mesen-history-filter.sh --self-test               prove the mapping on a repo it builds in a temp folder
#
# It refuses a repo with more than one local branch: a fresh `git clone --single-branch` has one, and a working
# checkout never does, so it cannot rewrite one. Linux only (bash, mawk or gawk).
set -euo pipefail

self="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

# The index filter: runs once per commit inside filter-branch, with GIT_INDEX_FILE set to that commit's index.
map_index() {
    local listing mapped
    listing="$(git -c core.quotepath=off ls-files -s)"
    # A path git still quotes (a tab, a newline or a quote in it) cannot be mapped by a line parser: refuse it.
    if printf '%s\n' "$listing" | grep -q "$(printf '\t')\""; then
        echo "mesen-history-filter: a path git quotes is in commit $GIT_COMMIT; map it by hand" >&2
        exit 1
    fi
    mapped="$GIT_INDEX_FILE.mesen"
    printf '%s\n' "$listing" | awk -F'\t' '
        $2 == "" { next }
        {
            path = $2; t = ""; p = 0
            if (index(path, "packages/mesen/") == 1)                        { t = substr(path, 16); p = 4 }
            else if (index(path, "deps/mesen/") == 1)                       { t = path; p = 3 }
            else if (index(path, "packages/native/src/system/mesen/") == 1) { t = "native/src/system/mesen/" substr(path, 34); p = 2 }
            else if (index(path, "src/system/mesen/") == 1)                 { t = "native/src/system/mesen/" substr(path, 18); p = 1 }
            if (p > best[t] + 0) { best[t] = p; line[t] = $1 "\t" t }
        }
        END { for (t in line) print line[t] }' >"$mapped"
    rm -f "$GIT_INDEX_FILE"
    git update-index --index-info <"$mapped"
    rm -f "$mapped"
}

rewrite() {
    local repo="$1" branch="$2" heads
    heads="$(git -C "$repo" for-each-ref --format='%(refname)' refs/heads | wc -l)"
    if [ "$heads" -ne 1 ]; then
        echo "mesen-history-filter: $repo has $heads local branches; run it on a fresh single-branch clone" >&2
        exit 1
    fi
    git -C "$repo" rev-parse --verify --quiet "refs/heads/$branch" >/dev/null ||
        { echo "mesen-history-filter: no branch $branch in $repo" >&2; exit 1; }
    FILTER_BRANCH_SQUELCH_WARNING=1 git -C "$repo" filter-branch --prune-empty \
        --index-filter "\"$self\" --map-index" \
        --msg-filter 'git interpret-trailers --trailer "RetroPlug-commit: $GIT_COMMIT"' \
        -- "$branch"
}

self_test() {
    local t; t="$(mktemp -d)"
    trap 'rm -rf "$t"' RETURN
    git init -q -b main "$t/r"
    cd "$t/r"
    git config user.name test; git config user.email test@example.invalid
    put() { mkdir -p "$(dirname "$1")"; printf '%s\n' "$2" >"$1"; }
    # c1: the old root layout, beside a file that is not Mesen's
    put src/system/mesen/A.cpp a1; put other/x.txt x1
    git add -A; git commit -qm c1
    # c2: the shell moved under packages/native; the core arrives
    git mv src/system/mesen packages/native/src/system/mesen 2>/dev/null || { mkdir -p packages/native/src/system; git mv src/system/mesen packages/native/src/system/mesen; }
    put packages/native/src/system/mesen/A.cpp a2; put deps/mesen/Core/B.cpp b1
    git add -A; git commit -qm c2
    # c3: the package exists while the old folder still does: the package's copy must win
    put packages/mesen/native/src/system/mesen/A.cpp new; put packages/mesen/package.json '{}'
    git add -A; git commit -qm c3
    # c4: the core moves into the package and the old folder goes: same mapped tree, so pruned
    git rm -rq packages/native/src/system/mesen
    mkdir -p packages/mesen/deps; git mv deps/mesen packages/mesen/deps/mesen
    git commit -qm c4
    # c5: touches nothing of Mesen's: pruned
    put other/x.txt x2; git add -A; git commit -qm c5
    local cut; cut="$(git rev-parse HEAD)"
    rewrite "$t/r" main
    local fail=0
    check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got [$2] want [$3]"; fail=1; fi; }
    check "tree equals the package's"  "$(git rev-parse 'main^{tree}')" "$(git rev-parse "$cut:packages/mesen")"
    check "three commits kept"         "$(git rev-list --count main)" 3
    check "c1 mapped the root layout"  "$(git show main~2:native/src/system/mesen/A.cpp)" a1
    check "c2 mapped packages/native"  "$(git show main~1:native/src/system/mesen/A.cpp)" a2
    check "c2 kept the core's path"    "$(git show main~1:deps/mesen/Core/B.cpp)" b1
    check "c3 preferred the package"   "$(git show main:native/src/system/mesen/A.cpp)" new
    check "nothing else came across"   "$(git ls-tree -r --name-only main~2 | tr '\n' ' ')" "native/src/system/mesen/A.cpp "
    check "every commit has a trailer" "$(git log --format=%B main | grep -c '^RetroPlug-commit: [0-9a-f]\{40\}$')" 3
    cd - >/dev/null
    return "$fail"
}

case "${1:-}" in
    --map-index) map_index ;;
    --self-test) self_test ;;
    "" | -h | --help) sed -n '2,16p' "$self" ;;
    *) [ $# -eq 2 ] || { echo "usage: $0 <scratch-repo> <branch> | --self-test" >&2; exit 2; }; rewrite "$1" "$2" ;;
esac

#!/usr/bin/env bash
# Rewrites a branch of a SCRATCH clone of RetroPlug into the Mesen repo's layout
# (docs/downloadable-packs-part2b-plan.md):
#   packages/mesen/...                   -> ...                         (the package at the root)
#   deps/mesen/...                       -> deps/mesen/...              (the core, before it moved into the package)
#   packages/native/src/system/mesen/... -> native/src/system/mesen/... (the package code's earlier home)
# Everything else is dropped. A commit left with nothing to change is pruned, and so is a merge left with a single
# parent that adds nothing: a parent that is an ancestor of another kept parent is dropped from the merge. Each commit
# keeps its message byte for byte and gains a `RetroPlug-commit: <its RetroPlug sha>` trailer. When one tree holds two
# prefixes that land on the same path, the newer layout wins (the order above). The rewrite is deterministic, so a
# branch that shares history with an earlier cut rewrites its shared commits to the same ones, and its own commits
# port onto the Mesen repo.
#
#   tools/mesen-history-filter.sh <scratch-repo> <branch>   rewrite <branch> in place (refs/original/ keeps the old)
#   tools/mesen-history-filter.sh --self-test               prove the mapping on repos it builds in a temp folder
#
# It refuses a repo unless refs/heads/<branch> is the ONLY ref in it (no other branch, tag, remote-tracking ref,
# refs/original or stash) and no remote is configured, so a working checkout is refused: tags and other refs would keep
# the whole RetroPlug history alive in the result. Make the scratch repo with `git clone --single-branch --no-tags`,
# then `git remote remove origin` and `git tag -d` anything left. It also refuses a commit where packages/mesen is a
# submodule (cut from a commit before the swap), and a path that git quotes. Linux only (bash, mawk or gawk).
set -euo pipefail

self="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

# The index filter: runs once per commit inside filter-branch, with GIT_INDEX_FILE set to that commit's index.
map_index() {
    local listing mapped tab
    if [ -z "${GIT_COMMIT:-}" ] || [ -z "${GIT_INDEX_FILE:-}" ]; then
        echo "mesen-history-filter: --map-index runs inside filter-branch only (GIT_COMMIT, GIT_INDEX_FILE)" >&2
        exit 2
    fi
    tab="$(printf '\t')"
    listing="$(git -c core.quotepath=off ls-files -s)"
    # A path git still quotes (a tab, a newline or a quote in it) cannot be mapped by a line parser: refuse it.
    if grep -q "$tab\"" <<<"$listing"; then
        printf '\nmesen-history-filter: a path git quotes is in commit %s; map it by hand\n' "$GIT_COMMIT" >&2
        exit 1
    fi
    # After the swap packages/mesen is a submodule: nothing maps from it, and the result would delete everything.
    if grep -q "^160000 [0-9a-f]* 0${tab}packages/mesen\$" <<<"$listing"; then
        printf '\nmesen-history-filter: packages/mesen is a submodule here (commit %s): %s\n' \
            "$GIT_COMMIT" "cut from a commit before the swap" >&2
        exit 1
    fi
    mapped="$GIT_INDEX_FILE.mesen"
    printf '%s\n' "$listing" | awk -F'\t' '
        $2 == "" { next }
        {
            path = $2; t = ""; p = 0
            if (index(path, "packages/mesen/") == 1)                        { t = substr(path, 16); p = 3 }
            else if (index(path, "deps/mesen/") == 1)                       { t = path; p = 2 }
            else if (index(path, "packages/native/src/system/mesen/") == 1) {
                t = "native/src/system/mesen/" substr(path, 34); p = 1
            }
            if (p > best[t] + 0) { best[t] = p; line[t] = $1 "\t" t }
        }
        END { for (t in line) print line[t] }' >"$mapped"
    rm -f "$GIT_INDEX_FILE"
    git update-index --index-info <"$mapped"
    rm -f "$mapped"
}

# The parent filter: reads `-p A -p B ...` (the already rewritten parents) and prints the list without any parent that
# is an ancestor of another kept one, so a merge whose side brought no Mesen change collapses to one parent.
map_parents() {
    local line i j drop p q
    local -a words parents kept
    if [ -z "${GIT_COMMIT:-}" ]; then
        echo "mesen-history-filter: --map-parents runs inside filter-branch only (GIT_COMMIT)" >&2
        exit 2
    fi
    read -r line || true
    read -r -a words <<<"$line"
    parents=()
    for ((i = 0; i + 1 < ${#words[@]}; i += 2)); do parents+=("${words[i + 1]}"); done
    kept=()
    for ((i = 0; i < ${#parents[@]}; i++)); do
        p="${parents[i]}"; drop=0
        for ((j = 0; j < ${#parents[@]}; j++)); do
            q="${parents[j]}"
            [ "$i" -ne "$j" ] || continue
            if [ "$p" = "$q" ]; then
                [ "$j" -lt "$i" ] && drop=1
            elif git merge-base --is-ancestor "$p" "$q"; then
                drop=1
            fi
        done
        [ "$drop" -eq 1 ] || kept+=("$p")
    done
    for p in ${kept[@]+"${kept[@]}"}; do printf ' -p %s' "$p"; done
    printf '\n'
}

rewrite() {
    local repo="$1" branch="$2" refs remotes qself
    refs="$(git -C "$repo" for-each-ref --format='%(refname)')"
    if [ "$refs" != "refs/heads/$branch" ]; then
        echo "mesen-history-filter: $repo must hold refs/heads/$branch and no other ref; it has:" >&2
        printf '%s\n' "$refs" | sed 's/^/    /' >&2
        exit 1
    fi
    remotes="$(git -C "$repo" remote)"
    if [ -n "$remotes" ]; then
        echo "mesen-history-filter: $repo has a remote ($remotes); run it on a scratch repo with none" >&2
        exit 1
    fi
    printf -v qself '%q' "$self"
    FILTER_BRANCH_SQUELCH_WARNING=1 git -C "$repo" filter-branch --prune-empty \
        --index-filter "$qself --map-index" \
        --parent-filter "$qself --map-parents" \
        --msg-filter 'cat; printf "\nRetroPlug-commit: %s\n" "$GIT_COMMIT"' \
        -- "$branch"
}

self_test() {
    local t; t="$(mktemp -d)"
    trap 'rm -rf "$t"' RETURN
    local fail=0
    check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got [$2] want [$3]"; fail=1; fi; }
    new_repo() {
        git init -q -b main "$1"
        git -C "$1" config user.name test; git -C "$1" config user.email test@example.invalid
    }
    put() { mkdir -p "$(dirname "$1")"; printf '%s\n' "$2" >"$1"; }
    commit() { git add -A; git commit -qm "$1"; }
    new_repo "$t/r"
    cd "$t/r"
    # c1: the code's earlier home, beside a file that is not Mesen's
    put packages/native/src/system/mesen/A.cpp a1; put other/x.txt x1
    commit c1
    # c2: the core arrives and the code changes; its body ends in trailer-shaped lines that git's trailer tool would
    # reflow
    put packages/native/src/system/mesen/A.cpp a2; put deps/mesen/Core/B.cpp b1
    printf 'sdl:smoke c2\n\nVerified: x\nsdl:smoke y\n' >"$t/c2.msg"
    git add -A; git commit -q -F "$t/c2.msg"; local c2sha; c2sha="$(git rev-parse HEAD)"
    # c3: the package exists while the old folder still does: the package's copy must win
    put packages/mesen/native/src/system/mesen/A.cpp new; put packages/mesen/package.json '{}'
    commit c3
    # c4: the core moves into the package and the old folder goes: same mapped tree, so pruned
    git rm -rq packages/native/src/system/mesen
    mkdir -p packages/mesen/deps; git mv deps/mesen packages/mesen/deps/mesen
    git commit -qm c4
    # c5: touches nothing of Mesen's: pruned
    put other/x.txt x2; commit c5
    # a merge whose side touches only a non-Mesen file: both the side's commit and the merge must vanish
    git checkout -q -b side1
    put other/y.txt y1; commit s1
    git checkout -q main
    put packages/mesen/package.json '{"a":1}'; commit c6
    git merge -q --no-ff -m m1 side1
    # a real merge: its side changes a Mesen file, so it stays a merge
    git checkout -q -b side2
    put packages/mesen/native/src/system/mesen/C.cpp c; commit s2
    git checkout -q main
    put packages/mesen/package.json '{"a":2}'; commit c7
    git merge -q --no-ff -m m2 side2
    git branch -q -D side1 side2
    local cut; cut="$(git rev-parse HEAD)"
    rewrite "$t/r" main
    at() { git log -1 --format=%H --grep="^$1\$" main; }
    check "tree equals the package's"  "$(git rev-parse 'main^{tree}')" "$(git rev-parse "$cut:packages/mesen")"
    check "seven commits kept"         "$(git rev-list --count main)" 7
    check "c1 mapped packages/native"  "$(git show "$(at c1)":native/src/system/mesen/A.cpp)" a1
    check "c2 mapped packages/native"  "$(git show "$(at 'sdl:smoke c2')":native/src/system/mesen/A.cpp)" a2
    check "c2 kept the core's path"    "$(git show "$(at 'sdl:smoke c2')":deps/mesen/Core/B.cpp)" b1
    check "c3 preferred the package"   "$(git show "$(at c3)":native/src/system/mesen/A.cpp)" new
    local only; only="$(git ls-tree -r --name-only "$(at c1)" | tr "\n" " ")"
    check "nothing else came across"   "$only" "native/src/system/mesen/A.cpp "
    check "every commit has a trailer" "$(git log --format=%B main | grep -c '^RetroPlug-commit: [0-9a-f]\{40\}$')" 7
    { cat "$t/c2.msg"; printf '\nRetroPlug-commit: %s\n' "$c2sha"; } >"$t/want.msg"
    git cat-file commit "$(at 'sdl:smoke c2')" | sed '1,/^$/d' >"$t/got.msg"
    # the trailing x keeps $(...) from stripping the final newline, so the bytes compare exactly
    check "messages kept byte for byte" "$(cat "$t/got.msg"; echo x)" "$(cat "$t/want.msg"; echo x)"
    check "the empty merge is gone"    "$(git log --format=%s main | grep -c '^m1$\|^s1$')" 0
    check "only the real merge stays"  "$(git log --merges --format=%s main | tr '\n' ' ')" "m2 "
    check "the real merge has 2 parents" "$(git log --merges --format=%P main | wc -w | tr -d ' ')" 2
    cd - >/dev/null

    # a commit after the swap (packages/mesen a submodule) must be refused, and the repo left as it was
    new_repo "$t/g"
    ( cd "$t/g"
      put packages/mesen/a.txt a; commit g1
      git rm -q -r --cached packages/mesen
      git update-index --add --cacheinfo "160000,$(git rev-parse HEAD),packages/mesen"
      git commit -qm g2 )
    local gbefore gout grc=0; gbefore="$(git -C "$t/g" rev-parse main)"
    gout="$("$self" "$t/g" main 2>&1)" || grc=$?
    local gok=; if [ "$grc" -ne 0 ] && grep -q "is a submodule here" <<<"$gout"; then gok=refused; fi
    check "a submodule commit is refused" "$gok" refused
    check "the refused repo is unchanged" "$(git -C "$t/g" rev-parse main)" "$gbefore"

    # a path git quotes under a mapped prefix must be refused
    local name n=0
    for name in 'packages/mesen/a"b' "packages/mesen/a$(printf '\t')b"; do
        n=$((n + 1)); new_repo "$t/q$n"
        ( cd "$t/q$n"
          put packages/mesen/ok.txt ok; git add -A
          git update-index --add --cacheinfo "100644,$(printf x | git hash-object -w --stdin),$name"
          git commit -qm q; git reset -q --hard )
        local qrc=0 qout; qout="$("$self" "$t/q$n" main 2>&1)" || qrc=$?
        local qok=; if [ "$qrc" -ne 0 ] && grep -q "a path git quotes" <<<"$qout"; then qok=refused; fi
        check "a quoted path is refused ($n)" "$qok" refused
    done

    # a repo with a tag, a remote or a second branch is refused before anything runs
    new_repo "$t/t"
    ( cd "$t/t"; put packages/mesen/a.txt a; commit t1; git tag v1 )
    local trc=0; "$self" "$t/t" main >/dev/null 2>&1 || trc=$?
    check "a repo holding a tag is refused" "$([ "$trc" -ne 0 ] && echo refused)" refused
    git -C "$t/t" tag -d v1 >/dev/null
    git -C "$t/t" remote add origin "$t/g"
    trc=0; "$self" "$t/t" main >/dev/null 2>&1 || trc=$?
    check "a repo with a remote is refused" "$([ "$trc" -ne 0 ] && echo refused)" refused
    git -C "$t/t" remote remove origin
    git -C "$t/t" branch side
    local tbefore; tbefore="$(git -C "$t/t" rev-parse main)"
    trc=0; "$self" "$t/t" main >/dev/null 2>&1 || trc=$?
    check "a repo with a second branch is refused" "$([ "$trc" -ne 0 ] && echo refused)" refused
    check "the refused branch repo is unchanged" "$(git -C "$t/t" rev-parse main)" "$tbefore"
    return "$fail"
}

case "${1:-}" in
    --map-index) map_index ;;
    --map-parents) map_parents ;;
    --self-test) self_test ;;
    "" | -h | --help) sed -n '2,/^set -/{/^set -/!p}' "$self" ;;
    *) [ $# -eq 2 ] || { echo "usage: $0 <scratch-repo> <branch> | --self-test" >&2; exit 2; }; rewrite "$1" "$2" ;;
esac

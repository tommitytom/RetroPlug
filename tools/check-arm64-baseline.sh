#!/usr/bin/env bash
#
# The arm64 binaries RetroPlug ships target ARMv8.0-A, the ISA of the Cortex-A53 handhelds and the Raspberry Pi 3/4,
# so no instruction an ARMv8.0 core lacks may sit on a path it can reach. This disassembles every aarch64 ELF under the
# given paths and fails on any such instruction:
#
#   lse      ARMv8.1 atomics (cas, casp, swp, ld<op>, st<op>): mimalloc emits them at its startup ctor when its
#            MI_OPT_ARCH (-march=armv8.1-a) is on, and the binary dies with SIGILL before main
#   v8.1+    RDM (sqrdmlah), dot product, i8mm, bf16, FHM, RCpc (ldapr, ldapur), complex FP, non-hint pointer
#            authentication, MTE, flag manipulation, frint32/64, sb, LORegions (ldlar, stllr), dc cvap/cvadp
#   fp16    half-precision arithmetic (an f* instruction on an h register or .4h/.8h lanes; fcvt/fcvtl/fcvtn are v8.0)
#   sve      a z or predicate register, suffixed (z0.s, p0/m) or bare (ldr z0, [x0])
#   crypto   AES, SHA, SM3/SM4, SHA3 and 64-bit pmull, and CRC32: optional in ARMv8.0 (a Pi 3/4 has no AES)
#
# Code that picks an instruction at run time is allowed, by function name and only for the class it dispatches:
#   __aarch64_*       libgcc's outline atomics (-moutline-atomics, gcc's aarch64 default): LSE only after reading
#                     __aarch64_have_lse_atomics, the hwcap the loader filled in
#   mbedtls_aesce_*   mbedtls's AES/GCM on the crypto extension, reached only when mbedtls_aesce_has_support() saw
#                     HWCAP_AES
#
# A run that finds no aarch64 ELF fails rather than passing vacuously. The disassembler is $OBJDUMP, else
# aarch64-linux-gnu-objdump, else objdump (a native arm64 host's).
#
# Usage: tools/check-arm64-baseline.sh [file-or-dir ...]     (default: build/bin)
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PATHS=("$@")
[ "${#PATHS[@]}" -eq 0 ] && PATHS=("$ROOT/build/bin")

OBJDUMP="${OBJDUMP:-}"
if [ -z "$OBJDUMP" ]; then
    OBJDUMP=objdump
    command -v aarch64-linux-gnu-objdump >/dev/null 2>&1 && OBJDUMP=aarch64-linux-gnu-objdump
fi

# An ELF whose e_machine (bytes 18-19, little-endian) is EM_AARCH64 (183, 0xb7).
is_aarch64_elf() {
    local h
    h="$(od -An -tx1 -N20 "$1" 2>/dev/null | tr -d ' \n')"
    [ "${h:0:8}" = "7f454c46" ] && [ "${h:36:4}" = "b700" ]
}

FILES=()
for p in "${PATHS[@]}"; do
    if [ -d "$p" ]; then
        while IFS= read -r -d '' f; do
            is_aarch64_elf "$f" && FILES+=("$f")
        done < <(find "$p" -type f -print0 | sort -z)
    elif [ -f "$p" ]; then
        is_aarch64_elf "$p" && FILES+=("$p")
    else
        echo "arm64 baseline: no such file or directory: $p" >&2
        exit 2
    fi
done
if [ "${#FILES[@]}" -eq 0 ]; then
    echo "arm64 baseline: FAIL (no aarch64 ELF under ${PATHS[*]})" >&2
    exit 1
fi

# Reads `objdump -d --no-show-raw-insn` and prints one line per offending function: count, class, function, and the
# first offending address and instruction.
scan() {
    awk -F'\t' '
        BEGIN {
            atomic = "(add|clr|eor|set|smax|smin|umax|umin)"
            LSE = "^(casp?|swp|ld" atomic "|st" atomic ")(a|l|al)?(b|h)?$"
            # RDM, dot product, i8mm, FHM, bf16
            V81 = "^(sqrdml[as]h|(s|u|us|su)dot|(s|u|us)mmla|fml[as]l2?|bf(dot|mmla|mlalb|mlalt|cvt|cvtn|cvtn2)"
            # RCpc, complex FP, JSCVT
            V81 = V81 "|ldapr[bh]?|ldapur(s?[bhw])?|stlur[bh]?|fcmla|fcadd|fjcvtzs"
            # LORegions (v8.1)
            V81 = V81 "|ldlar[bh]?|stllr[bh]?"
            # pointer authentication outside the hint space (paciasp and autiasp are NOPs on ARMv8.0)
            V81 = V81 "|reta[ab]|bra[ab]z?|blra[ab]z?|ereta[ab]|ldra[ab]|(pac|aut)[id](a|b|za|zb)|xpac[id]|pacga"
            # flag manipulation, frint32/64, MTE, sb
            V81 = V81 "|cfinv|rmif|setf8|setf16|axflag|xaflag|frint(32|64)[xz]"
            V81 = V81 "|irg|gmi|addg|subg|subps?|stz?2?g|stgp|ldgm?|stz?gm|sb)$"
            CRYPTO = "^(aes(d|e|imc|mc)|sha(1|256|512)[a-z0-9]*|sm3[a-z0-9]*|sm4e(key)?|eor3|bcax|xar|rax1"
            CRYPTO = CRYPTO "|crc32c?[bhwx])$"
        }
        /^[0-9a-f]+ <.*>:$/ { fn = $0; sub(/^[0-9a-f]+ </, "", fn); sub(/>:$/, "", fn); next }
        $1 !~ /^ +[0-9a-f]+:$/ { next }
        {
            mn = $2; sub(/ +$/, "", mn)
            ops = $3; sub(/ *\/\/.*$/, "", ops); gsub(/<[^>]*>/, "", ops)
            cls = ""
            if (mn ~ LSE)
                cls = "lse"
            else if (mn ~ V81 || (mn == "dc" && ops ~ /^cvad?p([ ,]|$)/))
                cls = "v8.1+"
            else if (mn ~ /^f/ && mn !~ /^(fcvt|fcvtl2?|fcvtn2?)$/ &&
                     (ops ~ /(^|[ ,{])h[0-9]+([ ,]|$)/ || ops ~ /\.[48]?h([ ,}]|\[|$)/))
                cls = "fp16"
            else if (ops ~ /(^|[ ,{\[])[zp][0-9]+(\.[bhsdq]|\/[mz]|[ ,\]}]|$)/)
                cls = "sve"
            else if (mn ~ CRYPTO || (mn ~ /^pmull2?$/ && ops ~ /\.1q/))
                cls = "crypto"
            if (cls == "") next
            if (cls == "lse" && fn ~ /^__aarch64_/) next
            if (cls == "crypto" && fn ~ /^mbedtls_aesce_/) next
            key = cls "\t" fn
            if (!(key in n)) first[key] = $1 " " mn " " ops
            n[key]++
        }
        END { for (k in n) { split(k, kf, "\t"); printf "%6d  %-7s %s  (%s)\n", n[k], kf[1], kf[2], first[k] } }
    '
}

fail=0
for f in "${FILES[@]}"; do
    rel="${f#"$ROOT"/}"
    err="$(mktemp)"
    bad="$("$OBJDUMP" -d --no-show-raw-insn "$f" 2>"$err" | scan | sort -k3; exit "${PIPESTATUS[0]}")"
    rc=$?
    if [ "$rc" -ne 0 ]; then
        msg="$(grep -m1 . "$err")"
        rm -f "$err"
        echo "arm64 baseline: FAIL $rel: $OBJDUMP could not disassemble it: ${msg:-exit $rc}" >&2
        fail=1
        continue
    fi
    rm -f "$err"
    if [ -n "$bad" ]; then
        total="$(printf '%s\n' "$bad" | awk '{ s += $1 } END { print s }')"
        nfn="$(printf '%s\n' "$bad" | wc -l)"
        echo "arm64 baseline: FAIL $rel: $total instruction(s) above ARMv8.0-A in $nfn function(s):"
        printf '%s\n' "$bad" | head -40
        [ "$nfn" -gt 40 ] && echo "    ... and $((nfn - 40)) more function(s)"
        fail=1
    else
        echo "arm64 baseline: ok   $rel"
    fi
done
exit "$fail"

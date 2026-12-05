# retroplug_strict_warnings(<target>...): the warning level RetroPlug holds its own targets to on MSVC, shared by
# RetroPlug's configure (packages/native/cmake/warnings.cmake, which names the targets) and the pack SDK's
# (cmake/sdk/RetroPlugSDKConfig.cmake, which reaches a pack repo's targets), so a pack that builds clean on its own
# builds clean in RetroPlug. Nothing happens off MSVC. A name that is not a target, and a target that compiles nothing
# (an INTERFACE library), are skipped, so a caller may pass a list without checking it.
#
# /W4, plus /WX unless RETROPLUG_WERROR is off. Windows is the one platform whose compiler ever sees the
# `#if defined(_WIN32)` half of a platform guard, so a warning there is often the only signal that that half has
# rotted while linux and macos stayed green. Scoped to our own targets, never global: the vendored subtrees warn freely
# and are silenced with per-number /wd rather than fixed.
#
# MSVC rejects a SECOND /W-family flag with command-line warning D9025, which is not itself /wd-able, so an unwanted
# warning is disabled by NUMBER, never by lowering the level.
option(RETROPLUG_WERROR "Treat compiler warnings as errors in RetroPlug's own targets (MSVC)" ON)

function(retroplug_strict_warnings)
    if(NOT MSVC)
        return()
    endif()
    set(_flags
        /W4
        # Padding from an explicit alignas() is the POINT of the alignas (SpscRing pads its head and
        # tail indices onto separate cache lines); warning about it is noise.
        /wd4324
        # The rest are warnings raised INSIDE dependency headers our TUs include -- not our code to
        # change, and each is pinned to exactly one header so a new one still shows up:
        /wd4201   # nameless struct/union      -- r8brain CDSPSincFilterGen.h
        /wd4200   # zero-sized array in struct -- libwebsockets lws-dht.h (via txiki)
        /wd4245   # enum -> uint32_t mismatch  -- DPF DistrhoDetails.hpp
        /wd4206   # empty translation unit     -- DPF-generated _dpf_empty.c
        # MSVC version-dependent: 14.44 reports this in rpcpp, 14.51 does not. CI and the dev box
        # both run 14.51 now (windows-2025-vs2026), so this one is for anyone still on a 14.44
        # toolchain -- and a reminder that the two versions disagree about what a warning is.
        /wd4127)  # conditional expression is constant -- rpcpp TypedRpcServer.h
    if(RETROPLUG_WERROR)
        list(APPEND _flags /WX)
    endif()
    foreach(_t IN LISTS ARGN)
        if(NOT TARGET ${_t})
            continue()
        endif()
        get_target_property(_type ${_t} TYPE)
        if(_type STREQUAL "INTERFACE_LIBRARY")
            continue()
        endif()
        target_compile_options(${_t} PRIVATE ${_flags})
        # The tree deliberately uses the portable CRT (fopen/strncpy/...) rather than the _s
        # variants, which do not exist off Windows. C4996 on them is advice we are declining.
        target_compile_definitions(${_t} PRIVATE _CRT_SECURE_NO_WARNINGS)
    endforeach()
endfunction()

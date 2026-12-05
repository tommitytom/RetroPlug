# The compile settings a pack's module must share with the host that loads it (docs/downloadable-packs-loading-design.md
# section 2: the SDK fixes the toolchain per platform), and the root's other tree-wide settings that every target of
# ours compiles with. Included by the root CMakeLists.txt right after project(), and by the pack SDK's config file
# (cmake/sdk/RetroPlugSDKConfig.cmake), so a pack built against the SDK compiles as the in-tree pack does.

set(CMAKE_CXX_STANDARD 20)

# Windows/MSVC: the static CRT (/MT) across the whole tree, so each module has a heap of its own and everything linked
# into one agrees (LNK4098 otherwise). After project() so it wins over anything the vcpkg toolchain set during project
# init. CMP0091 NEW, which makes this the mechanism, is the including project's to set before project().
if(MSVC)
    set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>"
        CACHE STRING "MSVC runtime library" FORCE)
endif()

# A non-executable stack on Linux ELF outputs. Without it, one unmarked assembly object in WAMR (txiki's wasm runtime,
# invokeNative_em64_simd.s) leaks the "needs executable stack" attribute into every plugin .so we link, and Renoise
# refuses to dlopen such a module ("cannot enable executable stack as shared object requires").
if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
    add_link_options(-Wl,-z,noexecstack)
endif()

# <windows.h> defines min()/max() macros that break std::numeric_limits<T>::max() and std::min/max. NOMINMAX suppresses
# them; unlike WIN32_LEAN_AND_MEAN it removes no headers, so it is global.
if(WIN32)
    add_compile_definitions(NOMINMAX)
endif()

# MSVC reports __cplusplus as 199711L regardless of /std:c++NN unless told otherwise; dpf-widgets' LVGL.hpp #errors when
# it sees < 201103L.
if(MSVC AND CMAKE_CXX_COMPILER_ID STREQUAL "MSVC")
    add_compile_options($<$<COMPILE_LANGUAGE:CXX>:/Zc:__cplusplus>)
endif()

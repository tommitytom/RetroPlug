# Included by packages/native/CMakeLists.txt, which is the only caller. `include()` keeps the
# CURRENT directory scope, so ${CMAKE_CURRENT_SOURCE_DIR} still means packages/native/ here and every
# relative source path below resolves exactly as it did inline. (add_subdirectory would NOT: it opens
# a child scope and re-roots that variable, which is the trap this split is avoiding.)
#
# The DPF plugin: every format, the editor, and the per-platform packaging.

# --- _rp_dpf_plugin(<name> LIST <product list> TARGETS <dpf formats> [EXCLUDE_FROM_ALL]): one DPF plugin hosting the
# Engine + control plane, with the React UI on the shared LVGL editor widget, as a product on the named list.
# Its generated registries, its modules' tree and its four bundles are made from that list (a list of its own, so its
# bundles are its own: the desktop's minus the Launchpad and the bridge beside it for `plugin`, docs/modular-graph-
# phase-f5a-design.md section 7). Made here, before dpf_add_plugin embeds the control plane and the UI.
# DPF names every target after the plugin: <name> (the static base library), <name>-dsp, <name>-ui and
# <name>-<format>; the product's providers header lives under the plugin's own name.
function(_rp_dpf_plugin name)
    cmake_parse_arguments(P "EXCLUDE_FROM_ALL" "LIST" "TARGETS" ${ARGN})
    set_property(GLOBAL PROPERTY RP_BUNDLE_PACKAGES_${P_LIST} "${RP_PRODUCT_PACKAGES_${P_LIST}}")
    retroplug_bundles(${P_LIST})

    dpf_add_plugin(${name}
        TARGETS ${P_TARGETS}
        USE_FILE_BROWSER                    # DPF's own (helper-free) file dialog is the fallback when no pfd helper
                                            # exists; also auto-enables DGL_USE_FILE_DROP for drag-and-drop
                                            # (uiFileDropped)
        FILES_DSP
            plugin/PluginDSP.cpp
            ${RP_BUNDLE_${P_LIST}_CP_C}      # the embedded control-plane bytecode (rp_cp_bundle)
            ${RP_BUNDLE_${P_LIST}_MODULES_C} # the app's shared modules (rp_app_modules)
        FILES_UI
            plugin/PluginUI.cpp
            ${CMAKE_CURRENT_SOURCE_DIR}/src/host/input/GamepadManager.cpp  # SDL gamepad poll (shared UI-thread input)
            ${RP_BUNDLE_${P_LIST}_UI_C}      # the embedded React UI bytecode (rp_ui_bundle)
            ${DPFJS_PATH}/deps/dpf-widgets/generic/LVGL.cpp)  # the generic DPF<->LVGL base widget

    # plugin/ FIRST so DPF resolves OUR DistrhoPluginInfo.h ahead of DPF's own default. The `src` root
    # (for "host/input/GamepadManager.hpp") arrives transitively PUBLIC via retroplug-backend.
    # dpf-widgets/generic resolves "LVGL.hpp".
    target_include_directories(${name} BEFORE PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/plugin)
    target_include_directories(${name} PUBLIC ${DPFJS_PATH}/deps/dpf-widgets/generic)
    # portable-file-dialogs (header-only): the OS-native picker backing __rp_openFileBrowser (via NativeFileDialog),
    # shared with retroplug-sdl. No link libs on Linux/macOS; Windows pulls comdlg32/ole32 through its header.
    target_include_directories(${name} PUBLIC ${CMAKE_SOURCE_DIR}/deps/portable-file-dialogs)

    # This static library is the PLUGIN product's own (every format is built from it), so its links, includes and
    # sources are judged against the plugin's package list rather than its directory package's manifest
    # (cmake/packages.cmake's generic rule): a link of anything the list does not carry, the Launchpad among them, is
    # refused at configure. The formats' own link line is held by the assertions below.
    set_target_properties(${name} PROPERTIES RP_BOUNDARY_PACKAGES ${P_LIST})
    target_link_libraries(${name} PUBLIC
        retroplug-backend  # Engine/Backend + (transitively) the cores + rpcpp
        # The plugin's control plane runs on the txiki host (PluginDSP.cpp) and its config/bindings/ROM watcher is
        # efsw behind HostRpcService's FileWatcher (PluginDSP.cpp hands one over): two libraries of the shell's,
        # linked here because this is the product that uses them. The UI library inherits both (it PUBLIC-links this
        # one).
        retroplug-tjs-runtime
        retroplug-file-watcher
        lvgl-js-native                # LVGL + LvglJsEngine + lv_binding_js + lodepng (the editor)
        dpfjs::core                   # DPF Plugin + UI base
        # The N8 pack's desktop half: the provider PluginDSP.cpp starts through its generated rp_start_providers (the
        # physical Everdrive N8 Pro, Settings > N8, all formats) and the facet header rp_register_package_rpc mounts.
        # Here as well as through the product, as the DSP library's own sources include the product's providers
        # header.
        retroplug-n8-desktop)

    target_compile_definitions(${name} PUBLIC DPFJS_ENV_PREFIX="RETROPLUG_")

    # The plugin is one product (cmake/packages.cmake): every binary DPF builds from the plugin's DSP or UI library
    # composes the engine, so each gets the product's generated rp_register_packages(). They are read from what
    # dpf_add_plugin made rather than listed by format, since a format can make more than its own module (on macOS
    # `au` also builds <name>-export, the executable its POST_BUILD runs to write the component's Info.plist) and a
    # format added later must not be missed. Matched on THIS plugin's own -dsp and -ui libraries, so two plugins in one
    # directory never pick up each other's binaries. (Not on DPF's static `${name}` library: an archive's object would
    # sit before the backend that calls it on a single-pass linker's command line.) A static format would have to make
    # its consumer the product, so it is refused here until one needs it.
    set(_binaries "")
    get_property(_dir_targets DIRECTORY PROPERTY BUILDSYSTEM_TARGETS)
    foreach(_t IN LISTS _dir_targets)
        get_target_property(_type ${_t} TYPE)
        if(_type STREQUAL "INTERFACE_LIBRARY")  # builds nothing, and has no LINK_LIBRARIES to read
            continue()
        endif()
        get_target_property(_links ${_t} LINK_LIBRARIES)
        if(NOT ("${name}-dsp" IN_LIST _links OR "${name}-ui" IN_LIST _links))
            continue()
        endif()
        if(_type STREQUAL "EXECUTABLE" OR _type STREQUAL "MODULE_LIBRARY" OR _type STREQUAL "SHARED_LIBRARY")
            list(APPEND _binaries ${_t})
        else()
            message(FATAL_ERROR "plugin.cmake: DPF's ${_t} is a ${_type} built from the plugin; it cannot be a product")
        endif()
    endforeach()
    # PROVIDERS n8: the plugin starts the N8 pack's provider (Settings > N8, all formats) and no other. The Launchpad
    # pack is not in the plugin's list at all, so no format links a MIDI port library and none mounts a
    # control-surface facet: a DAW host gives the plugin its MIDI, and the pack's ports are a standalone's
    # (docs/modular-graph-phase-f3-design.md section 11). The list is the root package.json's.
    retroplug_product(${name} LIST ${P_LIST} PROVIDERS n8 TARGETS ${_binaries})
    # The product's generated providers header (rp_product_providers.hpp), which PluginDSP.cpp includes:
    # retroplug_product() puts its directory on the product's TARGETS, the format binaries, and the DSP library that
    # compiles PluginDSP.cpp is not one of them.
    target_include_directories(${name} PUBLIC "${RP_PRODUCTS_DIR}/${name}")

    # The selection is a linking one too, and the product that would hide a mistake: NO format links the Launchpad
    # pack at all, neither its node types (the list carries neither package) nor its desktop half's ports, threads and
    # system frameworks, and the plugin's own static library names neither either: the backend links no Launchpad code
    # (the generic boundary check holds that), and this file's own library is the one target the boundary check
    # vouches for, so the property is restated here. A format that named one has left the product's list behind.
    foreach(_t IN LISTS _binaries name)
        get_target_property(_links ${_t} LINK_LIBRARIES)
        foreach(_link IN LISTS _links)
            if(_link MATCHES "^retroplug-launchpad")
                message(FATAL_ERROR "plugin.cmake: ${_t} links ${_link}: the plugin's product list carries no "
                                    "Launchpad, so no format links its node types or its desktop half")
            endif()
        endforeach()
    endforeach()

    # The embedded bundles must exist before the plugin compiles them.
    add_dependencies(${name} ${RP_BUNDLE_${P_LIST}_CP_TARGET} ${RP_BUNDLE_${P_LIST}_UI_TARGET})

    get_property(_listUsed GLOBAL PROPERTY RP_DPF_PLUGIN_LIST_USED_${P_LIST})
    set_property(GLOBAL PROPERTY RP_DPF_PLUGIN_LIST_USED_${P_LIST} TRUE)
    if(P_EXCLUDE_FROM_ALL)
        # The bundle targets are custom ALL targets with no output, so they would rerun in every default build. A
        # list another plugin already built from shares that plugin's bundles, which the default build must keep.
        set(_bundleTargets "")
        if(NOT _listUsed)
            set(_bundleTargets ${RP_BUNDLE_${P_LIST}_CP_TARGET} ${RP_BUNDLE_${P_LIST}_UI_TARGET})
        endif()
        foreach(_t ${name} ${name}-dsp ${name}-ui ${_binaries} ${_bundleTargets})
            if(TARGET ${_t})
                set_target_properties(${_t} PROPERTIES EXCLUDE_FROM_ALL TRUE)
            endif()
        endforeach()
    endif()
endfunction()

# retroplug.{vst3,clap,vst2,au} + the jack standalone, on the `plugin` list.
_rp_dpf_plugin(retroplug LIST plugin
    TARGETS clap vst3 vst2 au jack)  # au is macOS-only (DPF gates it to APPLE; a no-op elsewhere)

# retroplug-plugin-packs: the VST3 on the plugin list (the same list, loading Mesen and the carts as packs), which
# carries no cart, so every console beyond the Game Boy comes as a pack: the plugin's own proof that a pack loads in a DAW and reaches every instance
# (`pnpm reaper:two-instances-pack`, docs/downloadable-packs-m5d-plan.md). Built by name only. Its bundles are the
# plugin's own, shared with it.
_rp_dpf_plugin(retroplug-plugin-packs LIST plugin TARGETS vst3 EXCLUDE_FROM_ALL)

# Windows only: the standalone (retroplug-jack, OUTPUT_NAME "retroplug") exports
# symbols, so link.exe emits an import library "retroplug.lib" — the same name,
# in the same dir, as DPF's base plugin library "retroplug.lib" that the exe also
# links, tripping LNK1149 ("output filename matches input filename"). Executables
# never emit import libraries on Linux/macOS, so this is Windows-specific. Give
# the standalone's implib a distinct name; nothing links against it.
if(WIN32 AND TARGET retroplug-jack)
    # Product-cased exe (RetroPlug.exe) to match RetroPlug.app + the branded plugin
    # bundles. Keep the implib named retroplug-jack: with OUTPUT_NAME "RetroPlug"
    # link.exe would emit RetroPlug.lib, which on the case-insensitive Windows FS
    # still collides with DPF's base "retroplug.lib" (LNK1149) — nothing links this
    # implib anyway.
    set_target_properties(retroplug-jack PROPERTIES
        OUTPUT_NAME "RetroPlug"
        ARCHIVE_OUTPUT_NAME retroplug-jack)

    # No console window when the standalone is launched directly. DPF's main() already attaches to a
    # parent console when there is one (AttachConsole(ATTACH_PARENT_PROCESS) in DistrhoPluginJACK.cpp),
    # but the exe links as a CONSOLE-subsystem app, so Windows always spawns a console. Build it as a
    # GUI-subsystem app instead: double-clicking shows no console, while running it from a terminal still
    # prints there (DPF's attach picks up the launching shell) — so debugging via `retroplug.exe` in a
    # console still works. main() (not WinMain) stays the entry via /ENTRY:mainCRTStartup.
    if(MSVC)
        target_link_options(retroplug-jack PRIVATE /SUBSYSTEM:WINDOWS /ENTRY:mainCRTStartup)
    endif()
elseif(APPLE AND TARGET retroplug-jack)
    # No terminal window when the standalone is launched from Finder. DPF builds the JACK standalone as a
    # bare Mach-O executable (bin/retroplug); double-clicking a bare executable in Finder opens it inside
    # Terminal.app — the macOS analogue of the Windows console popup. Package it as a .app bundle instead:
    # Finder / `open` launches it as a proper GUI app with no terminal, while running the binary inside the
    # bundle (bin/RetroPlug.app/Contents/MacOS/RetroPlug) from a shell still prints stdout/stderr there — so
    # console debugging still works. Same trade-off as the Windows /SUBSYSTEM:WINDOWS build above. The UI is
    # compiled into the binary (rp_ui_bundle), so the bundle needs no external Resources.
    #
    # OUTPUT_NAME is the bundle's on-disk name, which is what Finder / the Applications folder display — so
    # override DPF's lowercase "retroplug" to the product-cased "RetroPlug" (RetroPlug.app). This runs after
    # dpf_add_plugin, so it wins. CFBundleExecutable is derived from OUTPUT_NAME automatically. (The plugin
    # bundle DIRS are branded separately, post-build, further down — hosts key on the plugin's VST3 class /
    # CLAP id / AU codes, not the bundle filename, so that rename is purely cosmetic.)
    set_target_properties(retroplug-jack PROPERTIES
        MACOSX_BUNDLE TRUE
        OUTPUT_NAME "RetroPlug"
        MACOSX_BUNDLE_BUNDLE_NAME "RetroPlug"
        MACOSX_BUNDLE_GUI_IDENTIFIER "net.tommitytom.retroplug")  # matches DISTRHO_PLUGIN_CLAP_ID + the AU bundle
endif()

# Windows: the single-file plugin outputs (CLAP + VST2 are plain modules there,
# not bundle dirs) take the branded name straight from OUTPUT_NAME → RetroPlug.clap
# / RetroPlug.dll. VST3 is a bundle DIR even on Windows, so it's branded via the
# post-build rename below instead. Linux keeps the lowercase Unix names.
if(WIN32)
    if(TARGET retroplug-clap)
        set_target_properties(retroplug-clap PROPERTIES OUTPUT_NAME "RetroPlug")  # RetroPlug.clap
    endif()
    if(TARGET retroplug-vst2)
        set_target_properties(retroplug-vst2 PROPERTIES OUTPUT_NAME "RetroPlug")  # RetroPlug.dll
    endif()
endif()

# macOS: give the vst3/clap/vst bundles our CFBundleIdentifier. DPF generates the AU (.component) Info.plist
# via DistrhoPluginExport, which correctly uses DISTRHO_PLUGIN_CLAP_ID (net.tommitytom.retroplug); but the
# vst3/clap/vst bundles are configure_file'd from DPF's shared template, which hardcodes the framework
# author's placeholder domain (studio.kx.distrho.<name>). Rather than fork the generic template, rewrite the
# identifier post-build so every RetroPlug bundle is consistent under our domain. Keep this value in sync
# with DISTRHO_PLUGIN_CLAP_ID (plugin/DistrhoPluginInfo.h) — the single source of truth for the AU + CLAP id.
if(APPLE)
    set(_rp_bundle_id "net.tommitytom.retroplug")
    # target -> on-disk bundle dir (the vst2 target's bundle extension is .vst, not .vst2)
    foreach(_pair "retroplug-vst3:retroplug.vst3" "retroplug-clap:retroplug.clap" "retroplug-vst2:retroplug.vst")
        string(REPLACE ":" ";" _p "${_pair}")
        list(GET _p 0 _tgt)
        list(GET _p 1 _bundle)
        if(TARGET ${_tgt})
            add_custom_command(TARGET ${_tgt} POST_BUILD
                COMMAND /usr/bin/plutil -replace CFBundleIdentifier -string "${_rp_bundle_id}"
                        "${CMAKE_BINARY_DIR}/bin/${_bundle}/Contents/Info.plist"
                COMMENT "Setting CFBundleIdentifier=${_rp_bundle_id} on ${_bundle}"
                VERBATIM)
        endif()
    endforeach()
endif()

# macOS distribution: embed SDL2.framework into every SDL2-linked bundle.
# ---------------------------------------------------------------------------
# The framework build (RETROPLUG_SDL2_FRAMEWORK) links SDL2 by its install name
# @rpath/SDL2.framework/Versions/A/SDL2 (GamepadManager + backend pull SDL2 into
# the standalone AND every plugin format). Nothing on an end-user machine
# provides that framework, so copy the (universal) framework into each bundle's
# Contents/Frameworks and add an @loader_path/../Frameworks rpath to resolve it.
# The embedded framework is re-signed with our Developer ID by the CI codesign
# step (.github/workflows/release.yml). retroplug-cli links no SDL2, so it is
# excluded. The dev build (pkg-config / Homebrew SDL2) needs none of this — the
# machine already has SDL2 — so this is gated on RETROPLUG_SDL2_FRAMEWORK.
if(APPLE AND RETROPLUG_SDL2_FRAMEWORK)
    # ${SDL2_FRAMEWORK} is the .framework directory (find_library return, root
    # CMakeLists). target -> on-disk bundle dir (vst2's extension is .vst).
    foreach(_pair "retroplug-jack:RetroPlug.app" "retroplug-vst3:retroplug.vst3"
                  "retroplug-clap:retroplug.clap" "retroplug-vst2:retroplug.vst"
                  "retroplug-au:retroplug.component")
        string(REPLACE ":" ";" _p "${_pair}")
        list(GET _p 0 _tgt)
        list(GET _p 1 _bundle)
        if(TARGET ${_tgt})
            # Resolve @rpath/SDL2.framework/... against the embedded copy. dyld
            # tries each rpath in turn, so the build-machine's absolute framework
            # rpath (added automatically by CMake) still works locally.
            set_property(TARGET ${_tgt} APPEND PROPERTY
                BUILD_RPATH "@loader_path/../Frameworks")
            # cp -R preserves the framework's Versions/Current symlink structure
            # (CMake's copy_directory would flatten it and break codesign).
            add_custom_command(TARGET ${_tgt} POST_BUILD
                COMMAND ${CMAKE_COMMAND} -E rm -rf
                        "${CMAKE_BINARY_DIR}/bin/${_bundle}/Contents/Frameworks/SDL2.framework"
                COMMAND ${CMAKE_COMMAND} -E make_directory
                        "${CMAKE_BINARY_DIR}/bin/${_bundle}/Contents/Frameworks"
                COMMAND /bin/cp -R "${SDL2_FRAMEWORK}"
                        "${CMAKE_BINARY_DIR}/bin/${_bundle}/Contents/Frameworks/"
                COMMENT "Embedding SDL2.framework into ${_bundle}"
                VERBATIM)
        endif()
    endforeach()
endif()

# Brand the on-disk plugin bundle NAMES to the product casing on the GUI platforms
# (macOS + Windows — both case-insensitive filesystems). DPF hardcodes the lowercase
# plugin name into each bundle's DIRECTORY path (bin/retroplug.vst3/…), which
# OUTPUT_NAME can't override, so rename the outer directory post-build to RetroPlug.*.
# Only the directory name changes — the inner binary + Info.plist (CFBundleExecutable)
# stay "retroplug", so the code-signature / notarization seal (which covers Contents/,
# not the directory name) and host loading (via CFBundleExecutable) are unaffected.
# `cmake -E rename` is an idempotent no-op on later builds (source and dest are the
# same inode on a case-insensitive FS). Linux stays lowercase (Unix convention +
# case-sensitive FS); its single-file CLAP/VST2 — and Windows' — are branded via
# OUTPUT_NAME above, so only the bundle DIRS need renaming here.
if(APPLE OR WIN32)
    set(_rp_renames "")
    if(APPLE)
        list(APPEND _rp_renames
            "retroplug-vst3:retroplug.vst3:RetroPlug.vst3"
            "retroplug-clap:retroplug.clap:RetroPlug.clap"
            "retroplug-au:retroplug.component:RetroPlug.component"
            "retroplug-vst2:retroplug.vst:RetroPlug.vst")
    elseif(WIN32)
        list(APPEND _rp_renames "retroplug-vst3:retroplug.vst3:RetroPlug.vst3")
    endif()
    foreach(_triple ${_rp_renames})
        string(REPLACE ":" ";" _t "${_triple}")
        list(GET _t 0 _tgt)
        list(GET _t 1 _from)
        list(GET _t 2 _to)
        if(TARGET ${_tgt})
            # Registered after the CFBundleIdentifier + SDL2-embed POST_BUILD steps
            # above, so those run against the lowercase dir first, then this renames.
            add_custom_command(TARGET ${_tgt} POST_BUILD
                COMMAND ${CMAKE_COMMAND} -E rename
                        "${CMAKE_BINARY_DIR}/bin/${_from}"
                        "${CMAKE_BINARY_DIR}/bin/${_to}"
                COMMENT "Branding bundle name: ${_from} -> ${_to}"
                VERBATIM)
        endif()
    endforeach()
endif()

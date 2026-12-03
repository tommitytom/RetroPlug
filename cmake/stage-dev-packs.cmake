# cmake -DSRC=<a pack's version folder> -DDESTS=<a file of binary folders, one per line> -P cmake/stage-dev-packs.cmake
#
# The pack at SRC (build/packs/<id>/<version>/) copied to <folder>/packs/<id>/<version>/ for each folder DESTS lists:
# where a host looks for the development packs beside its binary (host/packs/PackDirs.hpp's bundledPackDirs,
# docs/downloadable-packs-part2-design.md section 2). Another version of the id is removed there first, since the
# loader would offer both and refuse the second. file(COPY) keeps timestamps and skips a file whose copy already has
# them, so a build that changed nothing copies nothing.
if(NOT SRC OR NOT DESTS)
    message(FATAL_ERROR "stage-dev-packs.cmake: -DSRC=<version folder> and -DDESTS=<file of folders> are required")
endif()
if(NOT EXISTS "${SRC}/pack.json")
    message(FATAL_ERROR "stage-dev-packs.cmake: ${SRC} has no pack.json: build the pack first")
endif()
get_filename_component(_version "${SRC}" NAME)
get_filename_component(_idDir "${SRC}" DIRECTORY)
get_filename_component(_id "${_idDir}" NAME)
file(STRINGS "${DESTS}" _folders)
list(REMOVE_DUPLICATES _folders)
foreach(_folder IN LISTS _folders)
    if(_folder STREQUAL "")
        continue()
    endif()
    set(_to "${_folder}/packs/${_id}")
    file(GLOB _staged LIST_DIRECTORIES true "${_to}/*")
    foreach(_old IN LISTS _staged)
        get_filename_component(_name "${_old}" NAME)
        if(NOT _name STREQUAL _version)
            file(REMOVE_RECURSE "${_old}")
        endif()
    endforeach()
    # file(COPY) leaves a file that has gone from SRC (a renamed half, a dropped module): remove each file in the staged
    # version folder with no counterpart in SRC, so the staged pack is the built one and no stale file loads.
    set(_stagedVersion "${_to}/${_version}")
    if(IS_DIRECTORY "${_stagedVersion}")
        file(GLOB_RECURSE _have RELATIVE "${_stagedVersion}" "${_stagedVersion}/*")
        foreach(_file IN LISTS _have)
            if(NOT EXISTS "${SRC}/${_file}")
                file(REMOVE "${_stagedVersion}/${_file}")
            endif()
        endforeach()
    endif()
    file(COPY "${SRC}/" DESTINATION "${_to}/${_version}" PATTERN "pack.lock" EXCLUDE)
endforeach()

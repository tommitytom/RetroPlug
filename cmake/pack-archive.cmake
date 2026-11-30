# cmake -DDIR=<version folder> -DOUT=<file.rppack> -P cmake/pack-archive.cmake
#
# A pack's version folder as a .rppack (docs/downloadable-packs-m4a-design.md section 1): a zip of the folder's
# contents,
# pack.json at its root beside native/, js/, assets/ and LICENSE as the folder has them. A process's hold, pack.lock, is
# never a pack's and is left out. Written to a temporary file beside OUT and renamed over it, so a reader never sees
# half
# an archive. retroplug_pack()'s archive target runs it (cmake/packs.cmake), and so does the CLI harness for the TS
# fixture packs (tools/run-cli-ts-tests.sh).
if(NOT DIR OR NOT OUT)
    message(FATAL_ERROR "pack-archive.cmake: -DDIR=<version folder> and -DOUT=<file> are required")
endif()
if(NOT EXISTS "${DIR}/pack.json")
    message(FATAL_ERROR "pack-archive.cmake: ${DIR} has no pack.json")
endif()
file(GLOB _entries RELATIVE "${DIR}" "${DIR}/*")
list(REMOVE_ITEM _entries pack.lock)
list(SORT _entries)
get_filename_component(_outdir "${OUT}" DIRECTORY)
file(MAKE_DIRECTORY "${_outdir}")
set(_tmp "${OUT}.tmp")
file(REMOVE "${_tmp}")
execute_process(COMMAND "${CMAKE_COMMAND}" -E tar cf "${_tmp}" --format=zip ${_entries}
                WORKING_DIRECTORY "${DIR}" RESULT_VARIABLE _rc)
if(NOT _rc EQUAL 0)
    file(REMOVE "${_tmp}")
    message(FATAL_ERROR "pack-archive.cmake: cmake -E tar could not zip ${DIR} (${_rc})")
endif()
file(RENAME "${_tmp}" "${OUT}")

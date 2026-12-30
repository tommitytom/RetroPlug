# The N8 wire (docs/modular-graph-phase-f5a-design.md section 4): what a real Everdrive N8 Pro cart and the emulated
# NES FIFO that stands in for it have to agree on, and what neither owns - BlipToaster's reliable link, the one sender
# (rp::N8ReliableSender) each side drives over its own transport: the cart's desktop link (packages/n8's N8Link) in wall
# time, the Pico box's cart link (pico/n8-host's BoxCartLink) in its main loop's microseconds, a NES pack's emulated
# FIFO in emulated CPU time - and the expansion-volume range the emulated chip and the cart's master-volume register
# are both set from. Added by retroplug_package(n8-wire) (cmake/packages.cmake), and published in the pack SDK: `n8`
# lists it and a NES pack built against the SDK does, and neither lists the other, so the console and the cartridge
# meet at a package that is nobody's own.
#
# Header-only, so an INTERFACE target: a consumer gets this package's include root, where the headers keep the paths
# they are included by ("transport/N8ReliableLink.hpp", "transport/N8LinkProbe.hpp", "transport/N8MenuGuard.hpp",
# "n8wire/ExpansionVolume.hpp"). All are the standard library's alone and heap-free (the link's window is a ring inside
# the sender, and the link probe and the menu guard's decisions do no I/O), so the Pico box's firmware links the link,
# its probe and the guard under the device build's trap; node-sdk's headers, which this package declares as every native
# package does, come along with the link below and are included by none of them. A build adds it too, between node-sdk
# and the packages that list it.
add_library(retroplug-n8-wire INTERFACE)
target_include_directories(retroplug-n8-wire INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/src)
target_link_libraries(retroplug-n8-wire INTERFACE retroplug-node-sdk-headers)

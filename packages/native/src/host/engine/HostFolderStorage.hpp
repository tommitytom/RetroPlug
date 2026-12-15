// rp.system.storage/1 over a host folder: what the engine answers, at once on the control thread, for an emulated
// system whose core reports a folder (SystemBase::storageRootInto), so a core reports a folder and does no file work
// itself (docs/n8-sd-card-dma-design.md section 4.2). Paths are rp_storage_path_ok's; every one resolved stays under
// the root after weakly_canonical, so a symlink out of the folder is refused.
#pragma once
#include <cstdint>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace rp::host {

struct StorageAnswer {
    bool                      ok = false;
    std::vector<std::uint8_t> bytes;  // the result: JSON for info and list, the file for read, empty otherwise
    std::string               error;  // why, when !ok
};

// One operation (info, list, read, write, mkdir, delete) on `root`, whose label is `label`. `name` is the path the job
// names, `bytes` a write's content.
StorageAnswer hostFolderStorage(const std::string& root, std::string_view label, const std::string& op,
                                const std::string& name, std::span<const std::uint8_t> bytes);

}  // namespace rp::host

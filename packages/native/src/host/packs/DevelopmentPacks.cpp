#include "host/packs/DevelopmentPacks.hpp"

#include <rfl.hpp>

#include "graph/CanonicalJson.hpp"

namespace rp::host::packs {

std::vector<std::filesystem::path> developmentPacksFrom(std::string_view configJson,
                                                        std::vector<std::string>* skipped) {
    std::vector<std::filesystem::path> out;
    const auto skip = [&](std::string reason) {
        if (skipped) skipped->push_back(std::move(reason));
    };
    const auto whole = rp::graph::parseJson(configJson);
    if (!whole) return out;
    const auto top = whole->to_object();
    if (!top) return out;
    const auto packs = top->get("packs");
    if (!packs) return out;
    const auto packsObject = packs->to_object();
    if (!packsObject) return out;
    const auto list = packsObject->get("development");
    if (!list) return out;
    const auto items = list->to_array();
    if (!items) return out;
    for (std::size_t i = 0; i < items->size(); ++i) {
        const std::string at = "packs.development[" + std::to_string(i) + "]";
        const auto text = (*items)[i].to_string();
        if (!text) {
            skip(at + " is not a string");
            continue;
        }
        std::filesystem::path dir;
        try {
            // UTF-8 on every platform: a Windows path's wide form comes from the char8_t spelling.
            dir = std::filesystem::path(std::u8string(reinterpret_cast<const char8_t*>(text->data()), text->size()));
        } catch (...) {
            skip(at + " is not a path");
            continue;
        }
        if (!dir.is_absolute()) {
            skip(at + " (" + rp::graph::jsonString(*text) + ") is not an absolute folder");
            continue;
        }
        out.push_back(std::move(dir));
    }
    return out;
}

}  // namespace rp::host::packs

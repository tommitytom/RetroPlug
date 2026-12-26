#include "host/packs/PackScript.hpp"

#include "host/packs/PackDirs.hpp"
#include "script/MqjsHost.hpp"

namespace fs = std::filesystem;

namespace rp::host::packs {

std::unique_ptr<ScriptPart> compileScriptPart(const fs::path& dir, const PackManifest& manifest, std::string* why) {
    const ScriptSpec& spec = *manifest.script;
    const std::string& wholeFile = manifest.parts.at("script");
    const auto whole = readTextFile(dir / fs::path(wholeFile), why);
    if (!whole) return nullptr;
    const auto runtime = readTextFile(dir / fs::path(spec.runtime), why);
    if (!runtime) return nullptr;
    // The names the device-pack toolchain compiles the two bundles under (the bytecode records its file's name), so a
    // compile error names the file as the toolchain's would.
    const std::string wholeName = manifest.id + ".js";
    const std::string runtimeName = manifest.id + ".device.js";
    std::string err;
    auto control = rp::mqjs::compileScript(*whole, wholeName.c_str(), false, &err);
    if (!control) {
        if (why) *why = "its script part (" + wholeFile + ") does not compile: " + err;
        return nullptr;
    }
    auto device = rp::mqjs::compileScript(*runtime, runtimeName.c_str(), false, &err);
    auto box = device ? rp::mqjs::compileScript(*runtime, runtimeName.c_str(), true, &err) : std::nullopt;
    if (!device || !box) {
        if (why) *why = "its script part's runtime (" + spec.runtime + ") does not compile: " + err;
        return nullptr;
    }
    auto part = std::make_unique<ScriptPart>();
    part->name = manifest.id;
    part->runtime = std::move(*device);
    part->control = std::move(*control);
    part->typeIds = spec.nodeTypes;
    for (const auto& t : part->typeIds) part->typeIdPtrs.push_back(t.c_str());
    part->source = rp_mqjs_pack_source{part->name.c_str(),
                                       part->runtime.data(),
                                       static_cast<std::uint32_t>(part->runtime.size()),
                                       spec.heapBytes,
                                       static_cast<std::uint32_t>(part->typeIdPtrs.size()),
                                       part->typeIdPtrs.data(),
                                       static_cast<std::uint32_t>(box->size()),
                                       part->control.data(),
                                       static_cast<std::uint32_t>(part->control.size())};
    return part;
}

bool registerScriptPart(ScriptPart& part, std::string* why) {
    std::string refusal;
    part.package = rp::mqjs::package(part.source, &refusal);
    if (part.package == nullptr) {
        if (why) *why = "its script part is refused: " + refusal;
        return false;
    }
    return true;
}

}  // namespace rp::host::packs

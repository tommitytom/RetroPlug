// Compiles the node rig's header-only helpers (SystemTwin.hpp, SettingsOracle.hpp) inside a target RetroPlug holds to
// its strict warning level, and instantiates their templates over rp::testing::NodeRig. A test binary compiles them
// too, but a pack's or RetroPlug's own may not be held to /W4 /WX, and the SDK ships the headers to pack repos whose
// Windows legs would otherwise be the first to judge them. Never called.
#include "testing/NodeRig.hpp"
#include "testing/SettingsOracle.hpp"
#include "testing/SystemTwin.hpp"

namespace rp::testing {

std::string headerCheck(NodeRig& rig, const SettingsOracle& oracle);

std::string headerCheck(NodeRig& rig, const SettingsOracle& oracle) {
    Direct direct({}, 2, {});
    Direct control({}, 2, {});
    std::uint64_t first = 0;
    std::string   out = compare(rig, direct, 0.0, once(0.0, [] {}, rig.rate), &control, &first);
    out += std::to_string(info(64, rig.rate).frames);
    const auto schema = settingsSchema(rig, "rp.test.level");
    out += std::to_string(labelsOf(knobSchema(schema, "level")).size());
    out += std::to_string(oracle.tsValues("X").size() + oracle.tsRange("a", "b").size());
    out += constructJson(oracle.tsConstructFields("t"));
    return out;
}

}  // namespace rp::testing

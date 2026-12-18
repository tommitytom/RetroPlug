#pragma once

// The TS settings oracle: what a system node's knobs must agree with is TS's own declarations (a role schema's enum
// labels and clamped ranges, a console descriptor's setting fields and construct-time fallbacks), so a case reads them
// out of the TS sources and holds the node's descriptor to them. Each reader fails the case (REQUIRE) where a name is
// declared by no source or by two, since the stale copy of a moved enum is exactly what would otherwise be compared.
//
// The sources are a file listing one path a line, which the oracle reads at run time (a package's new TS file rewrites
// the list and leaves the test binary alone), and the root their repo-relative names resolve against: a `where` such as
// "packages/sameboy/ts/app.ts" or "src/systemSettings.ts" names the one listed source whose path, relative to the root,
// contains it. A path outside the root is matched whole.

#include <algorithm>
#include <cctype>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iterator>
#include <optional>
#include <sstream>
#include <string>
#include <utility>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#include "graph/CanonicalJson.hpp"

namespace rp::testing {

// A construct-time field of a node type's console descriptor, with the fallback a document names when the stored config
// holds none the node takes, e.g. `n8LinkRttUs: { takes: intIn(0, 100'000), fallback: 2200 },`. Both are read out of
// the descriptor's constructFields, so a field added there is one the case must cover: the fallback is the JSON token
// after `fallback:`, so a label comes back with its quotes and a number or a flag as written.
struct TsConstructField {
    std::string name;
    std::string fallback;
};

// A listed source's text.
inline std::string readText(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    return std::string(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
}

class SettingsOracle {
public:
    // `list` is the file of source paths, `root` the folder the names a case gives resolve against.
    SettingsOracle(const std::string& list, std::string root) : root_(std::move(root)) {
        const std::string listing = readText(list);
        INFO("the settings TS list " << list << " is missing or empty");
        REQUIRE_FALSE(listing.empty());
        std::istringstream lines(listing);
        for (std::string path; std::getline(lines, path);) {
            if (!path.empty() && path.back() == '\r') path.pop_back();  // a list written on Windows
            if (!path.empty()) sources_.push_back(path);
        }
    }

    const std::vector<std::string>& sources() const { return sources_; }

    // The one listed source whose path contains `where` - how a case names a package's or the app's file without the
    // configure having to name each one. Two matches would read the first of them in some run and the other in the
    // next.
    std::string source(const std::string& where) const {
        // A listed path itself (what descriptorSource answers) names its own source.
        if (std::find(sources_.begin(), sources_.end(), where) != sources_.end()) return where;
        std::vector<std::string> hits;
        for (const auto& path : sources_)
            if (relative(path).find(where) != std::string::npos) hits.push_back(path);
        INFO("settings TS source named by \"" << where << "\"");
        REQUIRE(hits.size() == 1);
        return hits.front();
    }

    // The console descriptor that declares `type`: the one listed source whose text names it, which is the package's
    // consoles.ts. A node type two sources declare fails, as an enum two do.
    std::string descriptorSource(const std::string& type) const {
        const std::string line = "nodeType: \"" + type + "\"";
        std::vector<std::string> hits;
        for (const auto& path : sources_)
            if (readText(path).find(line) != std::string::npos) hits.push_back(path);
        std::string where;
        for (const auto& path : hits) where += (where.empty() ? ": " : " and ") + path;
        INFO("the console descriptor of " << type << " is declared by " << hits.size() << " source(s)" << where);
        REQUIRE(hits.size() == 1);
        return hits.front();
    }

    // The quoted strings of `export const <name> = [...] as const;`, read from whichever source declares it: an enum
    // lives with the package that owns the knob reading it. A name no source spells leaves the case failing on an empty
    // list; one two sources spell fails too.
    std::vector<std::string> tsValues(const std::string& name) const {
        const std::string head = "export const " + name + " = [";
        std::vector<std::string> declared;
        for (const auto& path : sources_) {
            const std::string ts = readText(path);
            if (ts.find(head) == std::string::npos) continue;
            declared.push_back(path);
            if (declared.size() > 1) break;  // the refusal names both, and reading further says nothing more
        }
        std::string where;
        for (const auto& path : declared) where += (where.empty() ? ": " : " and ") + path;
        INFO("enum " << name << " is declared by " << declared.size() << " source(s)" << where);
        REQUIRE(declared.size() == 1);
        const std::string ts = readText(declared[0]);
        const auto start = ts.find(head);
        const auto end = ts.find("] as const;", start);
        std::vector<std::string> values;
        for (auto q = ts.find('"', start); q < end; q = ts.find('"', q + 1)) {
            const auto close = ts.find('"', q + 1);
            values.push_back(ts.substr(q + 1, close - q - 1));
            q = close;
        }
        return values;
    }

    // The numbers a TS field's own entry spells: `name: helper(<numbers>)`, e.g. `lightTemperature: within(-1, 1)` in
    // buildGraph.ts's SETTING_FIELDS, or `expansionVolume: clampedInt(0, 200, 100)` in a role schema. A knob's entry
    // has the range's two, a zod clamped field those and its default. A match behind a `//` is skipped, so a comment
    // above the entry may spell it too; the first match outside one wins, and no match leaves the case failing on an
    // empty list.
    std::vector<double> tsNumbers(const std::string& where, const std::string& entry) const {
        const std::string ts = readText(source(where));
        auto at = ts.find(entry);
        while (at != std::string::npos) {
            const auto lineStart = ts.rfind('\n', at);
            const auto comment = ts.find("//", lineStart == std::string::npos ? 0 : lineStart);
            if (comment == std::string::npos || comment > at) break;
            at = ts.find(entry, at + entry.size());
        }
        if (at == std::string::npos) return {};
        const auto open = ts.find('(', at);
        const auto close = ts.find(')', open);
        if (open == std::string::npos || close == std::string::npos) return {};
        const std::string args = ts.substr(open + 1, close - open - 1);
        std::vector<double> out;
        for (const char* p = args.c_str(); *p;) {
            char* end = nullptr;
            const double value = std::strtod(p, &end);
            if (end == p) break;
            out.push_back(value);
            p = end;
            while (*p == ' ' || *p == ',') ++p;
        }
        return out;
    }

    // The range a knob's numbers spell: its first two, whether or not a default follows.
    std::vector<double> tsRange(const std::string& where, const std::string& entry) const {
        const auto numbers = tsNumbers(where, entry);
        return numbers.size() >= 2 ? std::vector<double>{numbers[0], numbers[1]} : std::vector<double>{};
    }

    // The number an exported TS constant spells, e.g. systemSettings.ts's `export const GAIN_MIN = -90;`.
    double tsConstant(const std::string& where, const std::string& name) const {
        const std::string ts = readText(source(where));
        const auto at = ts.find("export const " + name + " =");
        if (at == std::string::npos) return 0.0;
        return std::strtod(ts.c_str() + ts.find('=', at) + 1, nullptr);
    }

    std::vector<TsConstructField> tsConstructFields(const std::string& type) const {
        const std::string ts = readText(descriptorSource(type));
        // One source may declare several descriptors (a package's consoles.ts holds its console's three), so the block
        // is the one after the node type's own line and before the next descriptor's: `constructFields` is optional, so
        // a descriptor that omits it must not read the next one's table.
        const auto nodeType = ts.find("nodeType: \"" + type + "\"");
        if (nodeType == std::string::npos) return {};
        const auto at = ts.find("constructFields: {", nodeType);
        if (at == std::string::npos) return {};
        const auto next = ts.find("nodeType: \"", nodeType + 1);
        if (next != std::string::npos && at > next) return {};
        const auto open = ts.find('{', at);
        if (open == std::string::npos) return {};
        std::size_t depth = 0;
        std::size_t close = open;
        for (; close < ts.size(); ++close) {
            if (ts[close] == '{') ++depth;
            else if (ts[close] == '}' && --depth == 0) break;
        }
        if (close >= ts.size()) return {};
        const std::string entry = ts.substr(open + 1, close - open - 1);
        std::vector<TsConstructField> fields;
        for (auto takes = entry.find(": { takes:"); takes != std::string::npos;
             takes = entry.find(": { takes:", takes + 1)) {
            auto name = takes;
            while (name > 0 && (std::isalnum(static_cast<unsigned char>(entry[name - 1])) || entry[name - 1] == '_'))
                --name;
            const auto fallback = entry.find("fallback:", takes);
            if (fallback == std::string::npos) continue;
            const auto start = entry.find_first_not_of(' ', fallback + std::strlen("fallback:"));
            const auto end = entry.find_first_of(",}\n", start);
            if (start == std::string::npos || end == std::string::npos) continue;
            std::string value = entry.substr(start, end - start);
            while (!value.empty() && value.back() == ' ') value.pop_back();
            fields.push_back({entry.substr(name, takes - name), value});
        }
        return fields;
    }

private:
    // `path` relative to the root, or whole when it sits outside it.
    std::string relative(const std::string& path) const {
        if (!root_.empty() && path.compare(0, root_.size(), root_) == 0) {
            std::size_t from = root_.size();
            while (from < path.size() && (path[from] == '/' || path[from] == '\\')) ++from;
            return path.substr(from);
        }
        return path;
    }

    std::string              root_;
    std::vector<std::string> sources_;
};

// The construct-time fields as a settings body: `"field":value` for each, in the table's order.
inline std::string constructJson(const std::vector<TsConstructField>& fields) {
    std::string out;
    for (const auto& field : fields) {
        if (!out.empty()) out += ",";
        out += "\"" + field.name + "\":" + field.fallback;
    }
    return out;
}

// The settings schema of a type a rig's registry holds, at its $defs entry: the one entry with properties, the settings
// struct (a resource ref's schema is a string inline, node.hpp). `Rig` is a NodeRig, or one holding its `registry`.
template <class Rig>
rfl::Generic::Object settingsSchema(Rig& rig, const char* type) {
    const rp_node_type* const nodeType = rig.registry.find(type)->type;
    const auto descriptor = rp::graph::parseJson(nodeType->descriptor(nodeType));
    REQUIRE(descriptor);
    const auto settings = descriptor->to_object()->get("settings")->to_object();
    REQUIRE(settings);
    const auto defs = settings->get("$defs")->to_object();
    REQUIRE(defs);
    std::optional<rfl::Generic::Object> settingsDef;
    for (const auto& [name, def] : *defs)
        if (const auto entry = def.to_object(); entry && entry->get("properties")) {
            REQUIRE_FALSE(settingsDef);  // one entry has properties: the settings struct
            settingsDef = *entry;
        }
    REQUIRE(settingsDef);
    return *settingsDef;
}

// A property's schema: the non-null branch of the anyOf an optional field is.
inline rfl::Generic::Object knobSchema(const rfl::Generic::Object& schema, const char* knob) {
    const auto property = schema.get("properties")->to_object()->get(knob)->to_object();
    REQUIRE(property);
    const auto branches = property->get("anyOf")->to_array();
    REQUIRE(branches);
    REQUIRE(branches->size() == 2);
    return *(*branches)[0].to_object();
}

inline std::vector<std::string> labelsOf(const rfl::Generic::Object& knob) {
    std::vector<std::string> labels;
    const auto values = knob.get("enum")->to_array();
    REQUIRE(values);
    for (const auto& v : *values) labels.push_back(*v.to_string());
    return labels;
}

}  // namespace rp::testing

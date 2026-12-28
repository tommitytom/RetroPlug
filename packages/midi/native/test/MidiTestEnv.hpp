#pragma once

// The environment scopes of retroplug-midi-test's port-filter cases: RP_MIDI_PORT_ALLOW cleared for a whole file and
// set for one case, each putting back what it found. Used by the MidiPortSelect and MidiStream tests.

#include <cstdlib>
#include <string>

namespace rp::midi::test {

/** Clears RP_MIDI_PORT_ALLOW while it lives and puts back whatever it found. A test file holds one at file scope. */
struct UnfilteredFileScope {
    UnfilteredFileScope() {
        const char* was = std::getenv("RP_MIDI_PORT_ALLOW");
        had_            = was != nullptr;
        if (had_) was_ = was;
#if defined(_WIN32)
        _putenv_s("RP_MIDI_PORT_ALLOW", "");
#else
        unsetenv("RP_MIDI_PORT_ALLOW");
#endif
    }
    ~UnfilteredFileScope() {
#if defined(_WIN32)
        _putenv_s("RP_MIDI_PORT_ALLOW", had_ ? was_.c_str() : "");
#else
        if (had_) setenv("RP_MIDI_PORT_ALLOW", was_.c_str(), 1);
        else unsetenv("RP_MIDI_PORT_ALLOW");
#endif
    }
    bool        had_ = false;
    std::string was_;
};

/** RP_MIDI_PORT_ALLOW for one case, put back as it was when it goes (the filter reads it on every call). */
struct PortAllowList {
    explicit PortAllowList(const char* spec) {
        const char* was = std::getenv("RP_MIDI_PORT_ALLOW");
        had_            = was != nullptr;
        if (had_) was_ = was;
#if defined(_WIN32)
        _putenv_s("RP_MIDI_PORT_ALLOW", spec);
#else
        setenv("RP_MIDI_PORT_ALLOW", spec, 1);
#endif
    }
    ~PortAllowList() {
#if defined(_WIN32)
        _putenv_s("RP_MIDI_PORT_ALLOW", had_ ? was_.c_str() : "");
#else
        if (had_) setenv("RP_MIDI_PORT_ALLOW", was_.c_str(), 1);
        else unsetenv("RP_MIDI_PORT_ALLOW");
#endif
    }
    PortAllowList(const PortAllowList&)            = delete;
    PortAllowList& operator=(const PortAllowList&) = delete;

    bool        had_ = false;
    std::string was_;
};

}  // namespace rp::midi::test

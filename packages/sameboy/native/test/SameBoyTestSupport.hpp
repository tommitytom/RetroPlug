#pragma once

// What retroplug-sameboy-test's files share: the mGB ROM (RP_MGB_ROM_PATH, packages/mgb/rom/mGB.gb) read into memory.
// Used by the Stems, SerialTiming and Models tests.

#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <vector>

#include <catch2/catch_test_macros.hpp>

#ifndef RP_MGB_ROM_PATH
#error "RP_MGB_ROM_PATH must be defined (path to packages/mgb/rom/mGB.gb)"
#endif

namespace rp::sameboy::test {

inline std::vector<std::uint8_t> readRom() {
    std::FILE* f = std::fopen(RP_MGB_ROM_PATH, "rb");
    REQUIRE(f != nullptr);
    std::fseek(f, 0, SEEK_END);
    const long n = std::ftell(f);
    std::fseek(f, 0, SEEK_SET);
    REQUIRE(n > 0);
    std::vector<std::uint8_t> bytes(static_cast<std::size_t>(n));
    REQUIRE(std::fread(bytes.data(), 1, bytes.size(), f) == bytes.size());
    std::fclose(f);
    return bytes;
}

}  // namespace rp::sameboy::test

#pragma once

// The test nodes (rp.test.feed, rp.test.probe, rp.test.level) are the SDK's: packages/testing/native's node rig
// registers them for every pack's tests, RetroPlug's own among them. This header keeps the names this directory's cases
// use, in the namespace they use them in.

#include "testing/TestNodes.hpp"

namespace rp::host::test {

using rp::testing::Feed;
using rp::testing::kFeedCapacity;
using rp::testing::Level;
using rp::testing::LevelSettings;
using rp::testing::Message;
using rp::testing::Probe;
using rp::testing::testPackage;

}  // namespace rp::host::test

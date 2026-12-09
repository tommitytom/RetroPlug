// The pair variant's second package (CMakeLists.txt's packfixture-pair): FixtureNodes.cpp compiled again in the same
// module under its own prefix, package id and entry, so the pack's library returns two packages. This test binary
// links it statically too (retroplug-packfixture-second-nodes): an Engine given that copy holds the second package's
// types and must keep the whole pair out, the first package with it.
#undef RP_PACKFIXTURE_PREFIX
#undef RP_PACKFIXTURE_PACKAGE
#undef RP_PACKFIXTURE_ENTRY
#define RP_PACKFIXTURE_PREFIX "rp.packfixture-pair.second"
#ifdef RP_PACKFIXTURE_SECOND_PACKAGE  // the static copy takes a package id of its own, so a clash is the types' alone
#define RP_PACKFIXTURE_PACKAGE RP_PACKFIXTURE_SECOND_PACKAGE
#else
#define RP_PACKFIXTURE_PACKAGE "rp.packfixture-pair-second"
#endif
#define RP_PACKFIXTURE_ENTRY rp_packfixture_second_package
#include "FixtureNodes.cpp"

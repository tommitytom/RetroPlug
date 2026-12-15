#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include <rfl/Bytestring.hpp>

#include "host/rpc/BackendTypes.hpp"  // RpcCoreCounter
#include "system/CpuState.hpp"        // rp::CpuRegister
#include "system/DebugTarget.hpp"     // rp::ApuState / PpuState / DebugEvent / TraceLine / BreakInfo /
                                      // BreakpointSpec / ProfiledFunction / DisasmLine / CallFrame
#include "system/SystemBase.hpp"      // CoreTransportStats

class Engine;

// The live-core debug / inspection surface (spec/09-cli-debugging.md) as a THIN RPC layer over the
// Engine. Unlike the emulator snapshot reads (EngineRpcService), these resolve the LIVE core via
// engine_.findSystem (NOT the snapshot registry), so — like dspAllocStats — they are only valid on the
// control thread while the audio thread is not started: the CLI's single-threaded direct-render regime.
// Most route through the system's rp::IDebugTarget (a Mesen NES target; null on SameBoy/GBA →
// empty/false); the CPU peek/poke/step and register/runUntilPc are plain SystemBase virtuals. Only the
// CLI binds this facet (registerDebugRpc); the plugin/UI channels never expose it.
class DebugRpcService {
public:
    explicit DebugRpcService(Engine& engine) : engine_(engine) {}

    // --- live-core reads ---
    // getApuState/getPpuState/drainEvents need a Mesen NES debug target (empty on SameBoy/GBA); the CPU
    // peek + register/step reads are SystemBase virtuals (null/empty when a backend can't serve).
    rp::ApuState                 getApuState(std::uint32_t id);
    rp::ExpansionAudioState       getExpansionAudioState(std::uint32_t id);
    rp::PpuState                 getPpuState(std::uint32_t id);
    std::optional<std::uint8_t>  readCpu(std::uint32_t id, std::uint32_t addr);
    bool                         writeCpu(std::uint32_t id, std::uint32_t addr, std::uint32_t value);
    rfl::Bytestring              readMemory(std::uint32_t id, std::uint32_t memType);
    std::vector<rp::CpuRegister> getCpuRegisters(std::uint32_t id);
    std::uint64_t                stepInstruction(std::uint32_t id);
    std::vector<rp::DebugEvent>  drainEvents(std::uint32_t id);

    // The core→host raw byte stream since the last drain: on the NES, what the ROM sent through the
    // N8 FIFO with CMD_USB_WR (the cartridge's back-channel — on hardware the MCU forwards it out of
    // the USB port). A plain SystemBase virtual, no debug target needed; empty on cores without one.
    rfl::Bytestring              drainCoreBytes(std::uint32_t id);

    // What that transport is holding and what it has lost: on the NES the N8 FIFO's two stages plus
    // its cumulative dropped-byte count. The only way a test can SEE the transport drop a byte rather
    // than infer it from garbled output: the emulated queue is permissive by default, and a lossy
    // one is opted into with the "mesen" role's `fifo` profile. Zeroes on cores without a transport.
    CoreTransportStats           getCoreTransportStats(std::uint32_t id);
    // A core's own counters by name (SystemBase::coreCountersInto): empty for a core that keeps none, or a gone id.
    std::vector<RpcCoreCounter>  getCoreCounters(std::uint32_t id);

    // Load a cc65 `.dbg` symbol file so profiler/disassembly output shows function names. Needs a Mesen
    // NES debug target (false on SameBoy/GBA, a gone id, or read/parse failure).
    bool loadLabels(std::uint32_t id, std::string path);
    // A loaded symbol's CPU address by name (a C name incl. statics, or the assembler label); nullopt
    // (JS null) when nothing is loaded, the name is unknown, or there is no debug target.
    std::optional<std::uint32_t> symbolAddress(std::uint32_t id, std::string name);

    // --- writes / control-flow (plain SystemBase virtuals; false when the id is gone / unsupported) ---
    // setCpuRegister writes one register by name; runUntilPc single-steps until PC == target.
    bool setCpuRegister(std::uint32_t id, std::string name, std::uint32_t value);
    bool runUntilPc(std::uint32_t id, std::uint32_t target, std::uint64_t maxCycles);

    // --- breakpoints / run-until-break (needs a Mesen NES debug target; false/empty on SameBoy/GBA) ---
    // setBreakpoints installs the whole set at once (replacing any prior set); each spec is execute/read/
    // write over [start,end] with an optional Mesen condition expression. runUntilBreak steps the core
    // until a breakpoint fires or `maxCycles` elapses (broke=false + defaults on the cap / no target).
    bool          setBreakpoints(std::uint32_t id, std::vector<rp::BreakpointSpec> bps);
    rp::BreakInfo runUntilBreak(std::uint32_t id, std::uint64_t maxCycles);

    // The breakpoint firings recorded during ORDINARY rendering since the last call, oldest first:
    // the passive twin of runUntilBreak. Install a conditional watchpoint, render the timeline as
    // usual, then ask what tripped: that makes a Mesen condition ("value > 15", "scanline < 240") a
    // CONTINUOUS invariant rather than something only a single-stepping run can see. `overflow`
    // counts firings past the capture cap, which a badly-scoped watchpoint will hit.
    rp::BreakHitBatch drainBreakHits(std::uint32_t id);

    // --- execution trace + single-step (needs a Mesen NES debug target; empty/false on SameBoy/GBA) ---
    // setTrace toggles Mesen's per-instruction trace logger; readTrace returns up to `count` most-recent
    // rows (each a pc + formatted disassembly). stepInto/Over/Out advance one instruction / over a call /
    // out of the current frame, returning the resulting BreakInfo (broke=false + defaults when unserved).
    bool                       setTrace(std::uint32_t id, bool on);
    std::vector<rp::TraceLine> readTrace(std::uint32_t id, std::uint32_t count);
    rp::BreakInfo              stepInto(std::uint32_t id);
    rp::BreakInfo              stepOver(std::uint32_t id);
    rp::BreakInfo              stepOut(std::uint32_t id);

    // --- profiler + disassembler + call stack (needs a Mesen NES debug target; empty/false on else) ---
    // beginProfile inits the debugger + clears the profiler (drive execution via the render window, then
    // readProfile returns the per-function stats hottest-first). disassemble decodes `count` instructions
    // from `addr`. getCallStack returns the current frames (outermost first).
    bool                              beginProfile(std::uint32_t id);
    std::vector<rp::ProfiledFunction> readProfile(std::uint32_t id);
    std::vector<rp::DisasmLine>       disassemble(std::uint32_t id, std::uint32_t addr, std::uint32_t count);
    std::vector<rp::CallFrame>        getCallStack(std::uint32_t id);

private:
    Engine& engine_;
};

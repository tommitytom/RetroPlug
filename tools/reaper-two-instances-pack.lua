-- Drives the live-load leg (tools/run-reaper-two-instances-pack.sh): two instances of the packs plugin in one Reaper,
-- instance 1's editor floated, instance 2's closed with a MIDI item playing a note on its track. The plugin's own
-- probe (RETROPLUG_LIVE_LOAD_TEST, plugin/LiveLoadProbe.hpp) loads the packs from instance 1's editor idle and writes
-- the file RETROPLUG_LIVE_LOAD_SIGNAL once every instance caught up; then this script plays the project.
--
-- Signal files in RP_TWO_SIGDIR:
--   e-shown   (we write)  both instances inserted, instance 1's editor floated
--   played    (we write)  the playback finished
--   giveup    (we write)  the plugin was not found
-- A heartbeat file (hb) shows the main thread alive.
local SIG_DIR = os.getenv("RP_TWO_SIGDIR") or "/tmp"
local LOAD_SIGNAL = os.getenv("RETROPLUG_LIVE_LOAD_SIGNAL") or "/tmp/rp-live-load-signal"
local FXNAME = os.getenv("RP_TWO_FX") or "VST3i: RetroPlug"
local PLAY_SECS = 6

local function L(s)
  local f = io.open(SIG_DIR .. "/two-pack-lua.log", "a")
  if f then f:write(s .. "\n"); f:close() end
end
local function touch(p) local f = io.open(p, "w"); if f then f:write("1"); f:close() end end
local function exists(p) local f = io.open(p, "r"); if f then f:close(); return true end; return false end

local function addInstance(n, showEditor)
  reaper.InsertTrackAtIndex(n - 1, false)
  local tr = reaper.GetTrack(0, n - 1)
  if not tr then return nil end
  local idx = reaper.TrackFX_AddByName(tr, FXNAME, false, -1)
  if idx < 0 then reaper.DeleteTrack(tr); return nil end
  if showEditor then reaper.TrackFX_Show(tr, idx, 3) end -- 3 = float the FX window (creates the editor)
  L("instance " .. n .. (showEditor and " floated" or " inserted, no editor"))
  return tr
end

local phase, tries = "add", 0
local beats, lastBeat, playStart = 0, 0, 0

local function loop()
  local now = reaper.time_precise()

  if phase == "add" then
    tries = tries + 1
    local t1 = addInstance(1, true)
    if t1 then
      local t2 = addInstance(2, false)
      if t2 then
        -- A C4 across seconds 0.5 to 5.5 on channel 1 of instance 2's track.
        local item = reaper.CreateNewMIDIItemInProj(t2, 0, 6)
        local take = reaper.GetActiveTake(item)
        reaper.MIDI_InsertNote(take, false, false,
          reaper.MIDI_GetPPQPosFromProjTime(take, 0.5), reaper.MIDI_GetPPQPosFromProjTime(take, 5.5), 0, 60, 100, false)
        reaper.MIDI_Sort(take)
        touch(SIG_DIR .. "/e-shown")
        phase = "wait-probe"
      else
        reaper.DeleteTrack(t1)
      end
    end
    if phase == "add" and tries >= 300 then
      L("giveup: '" .. FXNAME .. "' not found"); touch(SIG_DIR .. "/giveup"); phase = "beating"
    end
  elseif phase == "wait-probe" then
    if exists(LOAD_SIGNAL) then
      L("probe signalled, playing")
      reaper.SetEditCurPos(0, false, false)
      reaper.OnPlayButton()
      playStart = now
      phase = "playing"
    end
  elseif phase == "playing" then
    if now - playStart >= PLAY_SECS then
      reaper.OnStopButton()
      touch(SIG_DIR .. "/played")
      L("played")
      phase = "beating"
    end
  end

  beats = beats + 1
  if now - lastBeat > 0.25 then
    lastBeat = now
    local f = io.open(SIG_DIR .. "/hb", "w")
    if f then f:write(tostring(beats)); f:close() end
  end

  reaper.defer(loop)
end

loop()

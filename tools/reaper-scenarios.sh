# The Linux Reaper scenarios, sourced by run-reaper-suite.sh (`pnpm reaper:all`, which runs them all) and by
# run-reaper-scenario.sh (the single-scenario `pnpm reaper:*` scripts). Not run by itself.
#
# run-reaper-suite.ps1 (Windows) carries its own copy of the render scenarios, which nothing checks against this one:
# a change to a render scenario here is made there too.

# Render scenarios: name -> author-lua, the command that makes the autoload fixture and the file it makes, .rpp,
# output .wav, a jack period where the default will not do, an optional env for the author lua (the lsdj one keys off
# RP_SCENARIO), and the analyzer command.
declare -A AUTHOR_LUA FIXTURE_CMD FIXTURE RPP WAV JACKP SCEN_ENV ANALYZE
# Render scenarios whose single run deletes the old .wav first: their analyzer would pass on a stale one.
declare -A REMOVE_WAV

RENDER_SCENARIOS=(mgb-smoke mgb-midi-timing lsdj-midi-metro lsdj-arduinoboy-metro lsdj-midi-drift)

AUTHOR_LUA[mgb-smoke]="tools/reaper-mgb-author.lua"
FIXTURE_CMD[mgb-smoke]="node tools/author-rplg.js"
FIXTURE[mgb-smoke]="build/mgb.rplg.zip"
RPP[mgb-smoke]="examples/reaper/mgb_smoke.rpp"
WAV[mgb-smoke]="build/reaper-mgb-smoke.wav"
REMOVE_WAV[mgb-smoke]=1
# No timing to analyze: the WAV carries signal rather than silence, or the check fails.
ANALYZE[mgb-smoke]='tools/assert-nonsilent.py build/reaper-mgb-smoke.wav'

AUTHOR_LUA[mgb-midi-timing]="tools/reaper-mgb-timing-author.lua"
FIXTURE_CMD[mgb-midi-timing]="node tools/author-rplg.js"
FIXTURE[mgb-midi-timing]="build/mgb.rplg.zip"
RPP[mgb-midi-timing]="examples/reaper/mgb_midi_timing.rpp"
WAV[mgb-midi-timing]="build/reaper-mgb-midi-timing.wav"
JACKP[mgb-midi-timing]="8192"
ANALYZE[mgb-midi-timing]='tools/reaper-timing-analyze.py --midi-timing --from-ms 2000 --gap-ms 136.05 --tol-ms 25 build/reaper-mgb-midi-timing.wav'

AUTHOR_LUA[lsdj-midi-metro]="tools/reaper-lsdj-author.lua"
FIXTURE_CMD[lsdj-midi-metro]="node tools/author-lsdj-rplg.js midi-metro"
FIXTURE[lsdj-midi-metro]="build/lsdj_midi-metro.rplg.zip"
RPP[lsdj-midi-metro]="examples/reaper/lsdj_midi_metro.rpp"
WAV[lsdj-midi-metro]="build/reaper-lsdj-midi-metro.wav"
SCEN_ENV[lsdj-midi-metro]="RP_SCENARIO=midi-metro"
ANALYZE[lsdj-midi-metro]='tools/reaper-timing-analyze.py build/reaper-lsdj-midi-metro.wav'

AUTHOR_LUA[lsdj-arduinoboy-metro]="tools/reaper-lsdj-author.lua"
FIXTURE_CMD[lsdj-arduinoboy-metro]="node tools/author-lsdj-rplg.js arduinoboy-metro"
FIXTURE[lsdj-arduinoboy-metro]="build/lsdj_arduinoboy-metro.rplg.zip"
RPP[lsdj-arduinoboy-metro]="examples/reaper/lsdj_arduinoboy_metro.rpp"
WAV[lsdj-arduinoboy-metro]="build/reaper-lsdj-arduinoboy-metro.wav"
SCEN_ENV[lsdj-arduinoboy-metro]="RP_SCENARIO=arduinoboy-metro"
ANALYZE[lsdj-arduinoboy-metro]='tools/reaper-timing-analyze.py build/reaper-lsdj-arduinoboy-metro.wav'

AUTHOR_LUA[lsdj-midi-drift]="tools/reaper-lsdj-author.lua"
FIXTURE_CMD[lsdj-midi-drift]="node tools/author-lsdj-rplg.js midi-drift"
FIXTURE[lsdj-midi-drift]="build/lsdj_midi-drift.rplg.zip"
RPP[lsdj-midi-drift]="examples/reaper/lsdj_midi_drift.rpp"
WAV[lsdj-midi-drift]="build/reaper-lsdj-midi-drift.wav"
SCEN_ENV[lsdj-midi-drift]="RP_SCENARIO=midi-drift"
ANALYZE[lsdj-midi-drift]='tools/reaper-timing-analyze.py build/reaper-lsdj-midi-drift.wav --drift'

# Editor / host scenarios: name -> the standalone script (each judges itself), the env it needs, the env the suite
# pins on top (a single run leaves those to the caller), the build targets it needs where that is not the VST3 alone
# (space-separated; the suite builds every one), and the command that makes the fixture a single run of it needs.
declare -A EDITOR_SCRIPT EDITOR_ENV EDITOR_SUITE_ENV EDITOR_TARGET EDITOR_FIXTURE_CMD
EDITOR_SCENARIOS=(editor editor-reopen editor-autoload params-vst3 params-clap params-autoload
    two-instances two-instances-load two-instances-pack)
EDITOR_SCRIPT[editor]="tools/run-reaper-editor.sh"
EDITOR_SCRIPT[editor-reopen]="tools/run-reaper-editor-reopen.sh"
EDITOR_SCRIPT[editor-autoload]="tools/run-reaper-editor-autoload.sh"
# The suite's mgb render scenarios make this fixture for it.
EDITOR_FIXTURE_CMD[editor-autoload]="node tools/author-rplg.js"
EDITOR_SCRIPT[params-vst3]="tools/run-reaper-params.sh"
EDITOR_SCRIPT[params-clap]="tools/run-reaper-params.sh"
EDITOR_SCRIPT[params-autoload]="tools/run-reaper-params.sh"
EDITOR_SUITE_ENV[params-vst3]="RP_PARAMS_FORMAT=vst3"
EDITOR_ENV[params-clap]="RP_PARAMS_FORMAT=clap"
EDITOR_TARGET[params-clap]="retroplug-clap"
EDITOR_ENV[params-autoload]="RP_PARAMS_ROM=packages/mgb/rom/mGB.gb"
EDITOR_SCRIPT[two-instances]="tools/run-reaper-two-instances.sh"
EDITOR_SUITE_ENV[two-instances]="RP_TWO_FORMAT=vst3"
EDITOR_SCRIPT[two-instances-load]="tools/run-reaper-two-instances-load.sh"
EDITOR_SUITE_ENV[two-instances-load]="RP_TWO_FORMAT=vst3 RP_LOAD_MODE=direct"
EDITOR_SCRIPT[two-instances-pack]="tools/run-reaper-two-instances-pack.sh"
EDITOR_TARGET[two-instances-pack]="retroplug-plugin-packs-vst3 retroplug-consolefix-pack retroplug-ts-fixture-packs"

// The fixture's CLI half: one tool, printing the N8 bridge's flag help (a contract the host owns).
import { defineCliTools } from "@retroplug/core/cliTool";
import { COMMON_FLAGS } from "@retroplug/n8/bridge";

export default defineCliTools([{
  name: "approach-c-flags",
  summary: "Print the N8 bridge's common flags",
  help: "usage: retroplug-cli approach-c-flags",
  run: () => {
    console.log(COMMON_FLAGS.join("\n"));
  },
}]);

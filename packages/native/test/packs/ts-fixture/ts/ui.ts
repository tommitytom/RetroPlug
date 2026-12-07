// The TS fixture pack's UI half: a start-menu row the UI test finds by its label, and a second whose label is built
// with a CLI_UI_IMPORTS module (the readout's byte format), which the host serves to a pack.
import { defineUi } from "@retroplug/ui/contribution";
import { hex2 } from "@retroplug/ui/format";

export default defineUi({
  menus: [{
    placement: "start",
    build: () => [
      { id: "tsfix-row", label: "TS Fixture Row", kind: "action", onSelect: () => {} },
      { id: "tsfix-hex", label: `TS Fixture Hex ${hex2(0x2a)}`, kind: "action", onSelect: () => {} },
    ],
  }],
});

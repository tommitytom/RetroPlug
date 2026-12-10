// BlipToaster's kit bank format: tracker's NES DMC bank (@retroplug/tracker/nes/dmcKitFormat) under BlipToaster's own
// id, which its app half registers and its tool compiles through, so build-kit, import-sample and a patch that builds a
// kit need no other cart's pack.
import { nesDmcKitFormat } from "@retroplug/tracker/nes/dmcKitFormat";

export const BLIPTOASTER_KIT_FORMAT_ID = "bliptoaster";
export const BLIPTOASTER_KIT_FORMAT = nesDmcKitFormat(BLIPTOASTER_KIT_FORMAT_ID);

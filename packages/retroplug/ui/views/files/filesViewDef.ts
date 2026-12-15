// The Files view's registration: a side view the shell contributes itself (viewContributions.ts appends it to the
// packages' side views), open beside each system filesState.ts's filesOpen names.
import type { SideView } from "@retroplug/ui/contribution";
import { reactView } from "@retroplug/ui-react";
import { FilesView } from "./FilesView";
import { filesOpen } from "./filesState";

export const FILES_VIEW: SideView = {
  id: "files",
  label: "Files",
  placement: "side",
  openFor: filesOpen,
  body: reactView(FilesView),
};

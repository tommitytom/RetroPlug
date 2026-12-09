// A TEST FIXTURE: trackfix's views half, the debug readout over its tiles. A manifest member of its own
// (`retroplug.views`) because only the UI bundle may carry a package's views, as risa's is
// (packages/risa/ts/ui/views.ts).
import { defineViews } from "@retroplug/ui/contribution";
import { overlayView } from "./overlay";

export default defineViews({ views: [overlayView] });

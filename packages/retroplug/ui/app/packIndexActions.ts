// Settings > Packs' index actions (Available's Install and Check Now, an installed pack's Update, the launch setting):
// each runs the state module (ui/app/packIndex.ts) and answers an install through the same notice Install from File
// uses, so a refusal reads the same. A check's refusal shows on the state row only: Check Now is a quiet action.
import { installNotice, type Notice } from "../../src/packs/packSettings";
import type { UserConfigStore } from "../../src/userConfigStore";
import { forgetPackListing } from "./packActions";
import { checkNow, install, loadCached, update } from "./packIndex";

export interface PackIndexActionHost {
  readonly notify: (notice: Notice) => void;
  readonly userConfig: Pick<UserConfigStore, "setCheckPackUpdatesAtLaunch">;
}

export interface PackIndexActions {
  installAvailable(id: string): Promise<void>;
  update(id: string): Promise<void>;
  checkNow(): Promise<void>;
  /** Show the cached index (no request). */
  loadCached(): Promise<void>;
  setCheckAtLaunch(on: boolean): void;
}

export function packIndexActions(host: PackIndexActionHost): PackIndexActions {
  return {
    async installAvailable(id) {
      const answer = await install(id);
      forgetPackListing();
      host.notify(installNotice(answer));
    },
    async update(id) {
      const answer = await update(id);
      forgetPackListing();
      host.notify(installNotice(answer));
    },
    checkNow,
    loadCached,
    setCheckAtLaunch(on) {
      host.userConfig.setCheckPackUpdatesAtLaunch(on);
    },
  };
}

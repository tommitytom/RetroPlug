// Settings > Packs' index actions (Available's Install and Check Now, an installed pack's Update, the launch setting):
// each runs the state module (ui/app/packIndex.ts) and answers an install through the same notice Install from File
// uses, so a refusal reads the same. A check's refusal shows on the state row only: Check Now is a quiet action.
import { installNotice, type Notice } from "../../src/packs/packSettings";
import type { UserConfigStore } from "../../src/userConfigStore";
import { resolveContext } from "../../src/packs/resolve/context";
import { decideAvailable } from "./availableInstall";
import type { PackOffer } from "./offerState";
import { forgetPackListing } from "./packActions";
import { checkNow, heldOrCached, install, loadCached, update } from "./packIndex";

export interface PackIndexActionHost {
  readonly notify: (notice: Notice) => void;
  /** Raises the offer modal (a set longer than the asked pack is confirmed there). */
  readonly offerPacks?: (offer: PackOffer) => void;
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
      const index = await heldOrCached();
      if (index !== undefined && host.offerPacks) {
        const decision = decideAvailable(index, resolveContext(), id);
        if (decision.kind === "offer") {
          host.offerPacks(decision.offer);
          return;
        }
      }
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

// The headless menu model (docs/downloadable-packs-part6-design.md): the instance menu buildInstanceMenu composes, as
// data, with its rows run the way the renderer (ui/screens/menu) runs them. The SDK's menuModel builds it over a session
// (ui/headless/menuHost.ts) and the pure tier over MockBackend. What only the renderer owns (focus, which verb an action
// cycler is showing, the overlay's keystrokes) is not here.
//
// Three seams, all inside the stores it is handed:
//   - the backend is wrapped: while a row runs, a file dialog it opens is answered from the run's `browse` list (none
//     left is a cancel) and recorded, and node MIDI it stages is recorded and still delivered. The wrap looks each
//     method up at call time, so a test that patches one on the backend (a counting readFile) is seen;
//   - the N8 link and Launchpad clients are pinned to none, through the globals their modules read first
//     (n8/ts/ui/n8Devices.ts, launchpad/ts/ui/launchpadDevices.ts): a headless menu is a host with no devices, and
//     building the instance menu would otherwise probe them, which lists serial and MIDI ports;
//   - a row's promise chain (browseThen's dialog, then its apply) settles before the run answers, by draining
//     microtasks, not by a timer: a session the CLI runs by path gets a bounded pump.
import type { FileBrowserOpts } from "@retroplug/core/host";
import type { MenuAction, MenuItem, PromptSpec } from "@retroplug/ui/menu";
import type { AppStores } from "../../src/appStores";
import type { ControlPlaneBackend } from "../../src/backend";
import type { SystemView } from "../../src/systemsStore";
import type {
  MenuDialog, MenuModel, MenuNode, MenuRunOptions, MenuRunResult, MenuSnapshot, MenuStaged, MenuVerb,
} from "../../src/menuModelTypes";
import { FileSelection } from "../../src/fileSelection";
import { buildInstanceMenu, type MenuContext } from "../screens/menu/menuDefs";
import { applyCasing } from "../screens/menu/promptCasing";

/** What the run in progress records, and the answers it has left. */
interface Run {
  readonly answers: (string | null)[];
  readonly dialogs: MenuDialog[];
  readonly staged: MenuStaged[];
}

const verbOf = (a: MenuAction): MenuVerb => ({
  id: a.id,
  label: a.label,
  ...(a.keepOpen === true ? { keepOpen: true as const } : {}),
});

function serialise(i: MenuItem): MenuNode {
  const p = i.prompt;
  return {
    id: i.id,
    label: i.label,
    kind: i.kind,
    ...(i.disabled === true ? { disabled: true as const } : {}),
    ...(i.keepOpen === true ? { keepOpen: true as const } : {}),
    ...(i.warn === true ? { warn: true as const } : {}),
    ...(i.children ? { children: i.children.map(serialise) } : {}),
    ...(i.actions ? { actions: i.actions.map(verbOf) } : {}),
    ...(p
      ? {
          prompt: {
            title: p.title,
            ...(p.initial !== undefined ? { initial: p.initial } : {}),
            ...(p.hint !== undefined ? { hint: p.hint } : {}),
            ...(p.confirm === true ? { confirm: true as const } : {}),
            ...(p.casing !== undefined ? { casing: p.casing } : {}),
          },
        }
      : {}),
  };
}

/** The row `id` names, or the actionCycler row whose verb it names. */
function find(items: readonly MenuItem[], id: string): { item: MenuItem; verb?: MenuAction } | null {
  for (const item of items) {
    if (item.id === id) return { item };
    const verb = item.actions?.find((a) => a.id === id);
    if (verb) return { item, verb };
    const below = item.children ? find(item.children, id) : null;
    if (below) return below;
  }
  return null;
}

/** What the prompt's field holds once `value` is typed into it, cleared first: each character cased as the prompt
 *  says (a typed capital is a shifted key), dropped where the filter refuses it, and the field's 48-character cap
 *  (the renderer's key handler, useMenuInput.ts). A yes/no prompt takes no keys, so its field stays what it opened
 *  with. */
function typed(spec: PromptSpec, value: string): string {
  if (spec.confirm === true) return spec.initial ?? "";
  let out = "";
  for (const ch of value) {
    const cased = applyCasing(ch, ch !== ch.toLowerCase(), spec.casing);
    if (!spec.filter || spec.filter(cased)) out = (out + cased).slice(0, 48);
  }
  return out;
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 32; i++) await Promise.resolve();
};

export function headlessMenu(stores: AppStores): MenuModel {
  const g = globalThis as Record<string, unknown>;
  g.__rp_n8LinkClient = null;
  g.__rp_launchpadClient = null;

  let run: Run | null = null;
  const target = stores.backend;
  const backend = new Proxy(target, {
    get(t, key) {
      if (key === "openFileBrowser") {
        return (opts: FileBrowserOpts): Promise<string | null> => {
          if (!run) return Promise.resolve(null);
          run.dialogs.push({ ...opts, patterns: [...opts.patterns] });
          return Promise.resolve(run.answers.length > 0 ? run.answers.shift()! : null);
        };
      }
      if (key === "stageNodeMidi") {
        return (nodeId: string, bytes: number[]): boolean => {
          run?.staged.push({ nodeId, bytes: [...bytes] });
          return t.stageNodeMidi(nodeId, bytes);
        };
      }
      const value = Reflect.get(t, key) as unknown;
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(t) : value;
    },
  }) as ControlPlaneBackend;
  // The file selection the shell's own rows browse through (Swap ROM, Add and Replace Instance) calls
  // openFileBrowser itself (src/fileSelection.ts:146-182), so it is rebuilt over the wrapped backend too.
  const own: AppStores = { ...stores, backend, fileSelection: new FileSelection(backend, stores.project.systems) };
  const systems = own.project.systems;

  const live = (systemId: number): SystemView => {
    const id = systems.currentId(systemId);
    const sys = id === null ? undefined : systems.view().find((s) => s.id === id);
    if (!sys) throw new Error(`menuModel: there is no system ${systemId}`);
    return sys;
  };
  const ctx = (system: SystemView): MenuContext => ({
    stores: own,
    system,
    settings: own.project.settings(),
    userConfig: own.userConfig.config(),
    bindings: own.bindings.resolvedBindings(),
    systems: systems.view(),
    recent: own.recent.view(),
    version: own.backend.version(),
    newProject: () => {},
    loadProject: () => {},
    loadRomAsProject: () => {},
    requestExit: () => {},
    beginSongImport: () => {},
  });
  const tree = (systemId: number) => buildInstanceMenu(ctx(live(systemId)));

  async function runRow(
    systemId: number,
    id: string,
    opts: MenuRunOptions | undefined,
    act: (found: { item: MenuItem; verb?: MenuAction }) => { keepOpen: boolean; error?: string | null },
  ): Promise<MenuRunResult> {
    const anchor = live(systemId).id;
    const found = find(tree(anchor).items, id);
    if (!found) throw new Error(`menuModel: system ${systemId}'s instance menu has no row ${id}`);
    if (found.item.disabled === true) throw new Error(`menuModel: ${id} is disabled`);
    const browse = opts?.browse;
    run = {
      answers: browse === undefined ? [] : Array.isArray(browse) ? [...browse] : [browse as string | null],
      dialogs: [],
      staged: [],
    };
    try {
      const outcome = act(found);
      await settle();
      return {
        system: systems.currentId(anchor),
        keepOpen: outcome.keepOpen,
        dialogs: run.dialogs,
        staged: run.staged,
        ...(outcome.error !== undefined ? { error: outcome.error } : {}),
      };
    } finally {
      run = null;
    }
  }

  return {
    projectSettings: () => JSON.parse(JSON.stringify(own.project.settings())) as Record<string, unknown>,
    instance(systemId: number): MenuSnapshot {
      const t = tree(systemId);
      return { title: t.title, items: t.items.map(serialise) };
    },
    select: (systemId, id, opts) =>
      runRow(systemId, id, opts, ({ item, verb }) => {
        if (verb) {
          verb.onSelect();
          return { keepOpen: (verb.keepOpen ?? item.keepOpen) === true };
        }
        switch (item.kind) {
          case "submenu":
            item.onOpen?.();
            return { keepOpen: true };
          case "actionCycler": {
            const first = item.actions?.[0];
            if (!first) throw new Error(`menuModel: ${id} has no verb`);
            first.onSelect();
            return { keepOpen: (first.keepOpen ?? item.keepOpen) === true };
          }
          case "action":
          case "cycler":
            item.onSelect?.();
            return { keepOpen: item.keepOpen === true };
          default:
            throw new Error(`menuModel: ${id} is a ${item.kind} row, which select does not run`);
        }
      }),
    cycle: (systemId, id, dir, opts) =>
      runRow(systemId, id, opts, ({ item, verb }) => {
        if (verb || item.kind !== "cycler" || !item.onCycle) throw new Error(`menuModel: ${id} is not a cycler`);
        item.onCycle(dir);
        return { keepOpen: true };
      }),
    confirm: (systemId, id, value, opts) =>
      runRow(systemId, id, opts, ({ item, verb }) => {
        if (verb || item.kind !== "prompt" || !item.prompt) throw new Error(`menuModel: ${id} is not a prompt`);
        // The overlay closes on null and shows the error otherwise; the menu itself stays either way.
        return { keepOpen: true, error: item.prompt.onConfirm(typed(item.prompt, value)) };
      }),
  };
}

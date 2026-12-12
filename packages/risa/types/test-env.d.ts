// What retroplug-cli gives a test at run time that no declaration file names: the pack halves it serves
// (`pack:risa/app`, `pack:risa/protocol`, ...), which a test reaches through rig.ts's `app()` and
// `protocolNodes()`, typed `any`, and a module's own URL (`import.meta.url`), which a parity group hands its runner.
declare module "pack:*";
interface ImportMeta {
  readonly url: string;
}

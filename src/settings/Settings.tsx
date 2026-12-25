import { version } from "../../package.json";
import { set, setSettings, useStore, type Settings as Prefs } from "../workspace/store";
import { Modal } from "../ui";
import { applyPreset, type Preset } from "../palette/commands";

const PRESETS: [Preset, string, string][] = [
  ["writing", "Writing", "Focus and typewriter"],
  ["zen", "Zen", "Only the page"],
  ["reading", "Reading", "Sepia, larger type"],
  ["normal", "Normal", "Back to defaults"],
];

export function Settings() {
  const s = useStore((x) => x.settings);
  const choice = <K extends "theme" | "font">(key: K, label: string, options: Prefs[K][]) => (
    <div className="setting">
      <span>{label}</span>
      <div className="modes" style={{ justifySelf: "start" }}>
        {options.map((o) => (
          <button key={o} aria-pressed={s[key] === o} onClick={() => setSettings({ [key]: o })} style={{ textTransform: "capitalize" }}>{o}</button>
        ))}
      </div>
    </div>
  );
  const slider = (key: "size" | "leading" | "measure", label: string, min: number, max: number, step: number, unit: string) => (
    <label className="setting">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={s[key]} onChange={(e) => setSettings({ [key]: Number(e.target.value) })} />
      <output>{s[key]}{unit}</output>
    </label>
  );
  const check = (key: "focus" | "typewriter" | "zen" | "autosave", label: string) => (
    <label className="setting" style={{ gridTemplateColumns: "110px 1fr" }}>
      <span>{label}</span>
      <input type="checkbox" checked={s[key]} onChange={(e) => setSettings({ [key]: e.target.checked })} style={{ justifySelf: "start", accentColor: "var(--accent)" }} />
    </label>
  );
  return (
    <Modal title="Settings" onClose={() => set({ overlay: null })}>
      <div className="sheet-body">
        <div className="presets">
          {PRESETS.map(([id, name, hint]) => (
            <button key={id} onClick={() => { applyPreset(id); set({ overlay: null }); }}>
              <b>{name}</b>
              <small>{hint}</small>
            </button>
          ))}
        </div>
        {choice("theme", "Theme", ["system", "light", "sepia", "dark"])}
        {choice("font", "Typeface", ["serif", "sans", "mono"])}
        {slider("size", "Text size", 14, 26, 1, " px")}
        {slider("leading", "Line height", 1.3, 2.2, 0.05, "")}
        {slider("measure", "Page width", 48, 100, 2, " ch")}
        {check("focus", "Focus mode")}
        {check("typewriter", "Typewriter")}
        {check("zen", "Zen mode")}
        {check("autosave", "Autosave")}
        <button className="btn" onClick={() => set({ overlay: "shortcuts" })}>Keyboard shortcuts</button>
        <p style={{ margin: "14px 0 0", textAlign: "center", fontSize: 12, color: "var(--ink-3, var(--ink-2))" }}>Lembar MD v{version}</p>
      </div>
    </Modal>
  );
}

import { useState } from "react";
import { ConclusionPanel } from "../ConclusionPanel";

/** Render inside the app's UIProvider. No API or persistence in this example. */
export function ConclusionPanelExample() {
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState(false);
  return <div className="mx-auto max-w-xl">
    <ConclusionPanel value={value} onChange={next => { setValue(next); setSaved(false); }}
      onSave={() => setSaved(true)} onPreview={() => window.print()} saved={saved} saveDisabled={!value.trim()} />
  </div>;
}

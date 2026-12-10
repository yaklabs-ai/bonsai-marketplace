// Mounts the REAL ui.tsx's named export, as Bonsai mounts the manifest's `yakfinder.page` app.
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { peopleCsv, YakfinderApp } from "../../ui.tsx";

const harness = (globalThis as unknown as { __harness: Record<string, unknown> }).__harness;
let root: Root | null = null;
harness["act"] = act;
harness["peopleCsv"] = peopleCsv;
harness["mount"] = async (container: Element) => {
  root = createRoot(container);
  await act(async () => { root?.render(<YakfinderApp />); });
};

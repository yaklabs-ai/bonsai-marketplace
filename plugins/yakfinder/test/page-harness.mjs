/**
 * Bundles the REAL ui.tsx the way a hosted app is constrained (only `react` and
 * `@bonsai/plugin-ui-sdk` may be imported) and mounts it in happy-dom with endpoint answers from
 * the caller. Used by the UI tests and by scripts/render-preview.mjs.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { Window } from "happy-dom";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UI = path.join(HERE, "..", "ui.tsx");
const PAGE_IMPORTS = new Set(["react", "react/jsx-runtime", "react/jsx-dev-runtime", "@bonsai/plugin-ui-sdk"]);

let code;
export async function bundle() {
  if (code !== undefined) return code;
  const result = await esbuild.build({
    entryPoints: [path.join(HERE, "ui", "entry.tsx")],
    bundle: true, write: false, format: "iife", platform: "browser", target: "chrome120", jsx: "automatic", logLevel: "silent",
    define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{
      name: "host-sdk",
      setup(build) {
        build.onResolve({ filter: /^[^./]/ }, (args) => {
          if (args.importer === UI && !PAGE_IMPORTS.has(args.path)) {
            return { errors: [{ text: `ui.tsx imports ${args.path}; a hosted app may import only react and @bonsai/plugin-ui-sdk` }] };
          }
          return args.path === "@bonsai/plugin-ui-sdk" ? { path: path.join(HERE, "ui", "sdk-stub.mjs") } : undefined;
        });
      },
    }],
  });
  code = result.outputFiles[0].text;
  return code;
}

const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

export async function openPage(respond) {
  const source = await bundle();
  const window = new Window({ url: "http://localhost/", settings: { disableErrorCapturing: true, disableJavaScriptFileLoading: true, disableCSSFileLoading: true, disableIframePageLoading: true, handleDisabledFileLoadingAsSuccess: true } });
  window.IS_REACT_ACT_ENVIRONMENT = true;
  window.console.timeStamp = () => {};
  window.MessageChannel = class {
    constructor() {
      const port1 = { onmessage: null, postMessage: (data) => void setTimeout(() => port2.onmessage?.({ data }), 0), close() {} };
      const port2 = { onmessage: null, postMessage: (data) => void setTimeout(() => port1.onmessage?.({ data }), 0), close() {} };
      this.port1 = port1; this.port2 = port2;
    }
  };
  const calls = [];
  const opened = [];
  window.__harness = { respond, calls, opened };
  window.eval(source);
  const h = window.__harness;
  const container = window.document.createElement("div");
  window.document.body.appendChild(container);
  const settle = async () => { for (let i = 0; i < 4; i++) await h.act(async () => { await wait(); }); };
  await h.mount(container);
  await settle();
  const find = (label) => [...container.querySelectorAll("button")].filter((b) => b.textContent === label);
  return {
    calls, opened, container, window, settle,
    text: () => container.textContent ?? "",
    q: (sel) => [...container.querySelectorAll(sel)],
    click: async (label, index = 0) => {
      const b = find(label)[index];
      if (!b) throw new Error(`no button ${label}`);
      await h.act(async () => { b.click(); });
      await settle();
    },
    html: () => container.innerHTML,
    close: async () => { await window.happyDOM.close(); },
  };
}

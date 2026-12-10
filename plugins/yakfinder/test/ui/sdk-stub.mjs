// The parts of `@bonsai/plugin-ui-sdk` the Packages page uses, with the host's contract:
// usePluginEndpoint(localId, payload) -> { data, loading, error }, keyed by payload;
// useBonsaiEndpointInvoker() -> (localId, payload) => Promise<answer>;
// useKayAppNavigation() -> { openUrl(url, target) }. Answers come from window.__harness.
import { useEffect, useState } from "react";

const harness = () => globalThis.__harness;

export function usePluginEndpoint(endpoint, payload) {
  const key = JSON.stringify([endpoint, payload ?? null]);
  const [state, setState] = useState({ data: undefined, loading: true, error: undefined });
  useEffect(() => {
    let live = true;
    harness().calls.push({ endpoint, payload });
    Promise.resolve()
      .then(() => harness().respond(endpoint, payload))
      .then(
        (data) => { if (live) setState({ data, loading: false, error: undefined }); },
        (error) => { if (live) setState({ data: undefined, loading: false, error: error instanceof Error ? error : new Error(String(error)) }); },
      );
    return () => { live = false; };
  }, [key]);
  return state;
}

export function useBonsaiEndpointInvoker() {
  const h = harness();
  return async (endpoint, payload) => { h.calls.push({ endpoint, payload }); return h.respond(endpoint, payload); };
}

export function useKayAppNavigation() {
  const h = harness();
  return { openSession: () => {}, openUrl: async (url, target) => { h.opened.push({ url, target }); return { ok: true }; } };
}

export function useBonsaiReferenceOpener() {
  const h = harness();
  return async (uri) => { h.opened.push({ reference: uri }); };
}

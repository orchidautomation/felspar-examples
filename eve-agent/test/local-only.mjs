// Loaded first into the test agent's process. Requests to the fake Felspar's
// HTTPS name go to it on this machine (the SDK's clients take HTTPS only), and
// a request that would leave this machine fails. It covers global fetch, not
// every network API.
const { fetch } = globalThis;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.hostname === "felspar.test") {
    const target = new URL(url.pathname + url.search, process.env.TEST_FELSPAR_ORIGIN);
    const body = request.body === null ? undefined : await request.arrayBuffer();
    const { method, headers, signal } = request;
    return fetch(target, { method, headers, signal, body, redirect: "error" });
  }
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    throw new Error("The tests blocked a request that would leave this machine");
  }
  return fetch(input, { ...init, redirect: "error" });
};

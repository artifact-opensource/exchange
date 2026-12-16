// Clean browser shim for cross-fetch
const _fetch = typeof window !== 'undefined' ? window.fetch.bind(window) : (typeof globalThis !== 'undefined' ? globalThis.fetch : undefined);
const _Headers = typeof window !== 'undefined' ? window.Headers : (typeof globalThis !== 'undefined' ? globalThis.Headers : undefined);
const _Request = typeof window !== 'undefined' ? window.Request : (typeof globalThis !== 'undefined' ? globalThis.Request : undefined);
const _Response = typeof window !== 'undefined' ? window.Response : (typeof globalThis !== 'undefined' ? globalThis.Response : undefined);

export default _fetch;
export { _fetch as fetch, _Headers as Headers, _Request as Request, _Response as Response };

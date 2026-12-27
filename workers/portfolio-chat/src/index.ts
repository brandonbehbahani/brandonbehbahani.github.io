import { createHandler } from "./handler.ts";

/** Cloudflare Workers entry point. All logic is in handler.ts, where tests can inject fetch. */
const worker = { fetch: createHandler() };

export default worker;

/**
 * Wrangler entry. Bundles llms.txt so GET /llms.txt is the real file.
 * Local tests import handleRequest from index.js and do not load this module.
 */
import { handleRequest } from "./index.js";
import llmsText from "./llms.txt";

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, { llmsText, env, ctx });
  },
};

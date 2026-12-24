import { defineAgent } from "eve";
import { settings } from "./settings.ts";

// Only the tools in agent/tools/ and agent/connections/: no shell, no file
// writes. The model is in settings.ts.
export default defineAgent({
  model: settings.model,
  defaultTools: false,
});

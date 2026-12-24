import { defineDynamic } from "eve/tools";
import { webSearch } from "eve/tools/web_search";
import { settings } from "../settings.ts";

export default defineDynamic(() => (settings.reads.web ? webSearch({ provider: "exa" }) : null));

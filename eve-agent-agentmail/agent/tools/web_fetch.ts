import { defineDynamic } from "eve/tools";
import webFetch from "eve/tools/web_fetch";
import { settings } from "../settings.ts";

export default defineDynamic(() => (settings.reads.web ? webFetch : null));

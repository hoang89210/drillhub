import { register } from "node:module";
import { pathToFileURL } from "node:url";

register("./qa-stub-loader.mjs", pathToFileURL("./"));

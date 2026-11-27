import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** QA fixtures: in-repo copy by default, or the live QA dir via QA_FIXTURES_DIR. */
export const QA_DIR = process.env.QA_FIXTURES_DIR || path.join(__dirname, "fixtures/qa");
export const qaPath = (...p: string[]) => path.join(QA_DIR, ...p);
export const qaJson = <T = unknown>(...p: string[]): T => JSON.parse(readFileSync(qaPath(...p), "utf8")) as T;
export const qaExists = (...p: string[]) => existsSync(qaPath(...p));

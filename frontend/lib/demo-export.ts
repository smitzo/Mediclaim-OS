import { downloadFile } from "./claim-export";
import type { DemoResult } from "./demo-sample";

export function downloadDemoResult(result: DemoResult): void {
  downloadFile(`${result.claim_id}-result.json`, `${JSON.stringify(result, null, 2)}\n`, "application/json");
}

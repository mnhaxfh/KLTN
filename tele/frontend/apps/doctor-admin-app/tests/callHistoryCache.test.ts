import assert from "node:assert/strict";
import test from "node:test";
import { QueryClient } from "@tanstack/react-query";
import { callMedicalRecordsKey, clearCallHistory } from "../src/lib/callHistoryCache.ts";

test("thu quyền chỉ hủy và xóa truy vấn của đúng phiên gọi", async () => {
  const client = new QueryClient();
  const own = { id: "own", access_scope: "standard" };
  const previous = { id: "previous", access_scope: "call_history", access_call_id: "ended-call" };
  const key = callMedicalRecordsKey("patient", "doctor", "appt", "ended-call");
  const otherCall = callMedicalRecordsKey("patient", "doctor", "other-appt", "other-call");
  const standard = [
    ["medical-records", "patient", "patient", "doctor"],
    ["medical-records", "list", "doctor"],
    ["medical-records", "own", "doctor"],
    callMedicalRecordsKey("patient", "doctor", "appt", null),
  ] as const;
  for (const key of standard) client.setQueryData(key, own);
  client.setQueryData(key, [own, previous]);
  client.setQueryData(otherCall, [own]);

  let signal: AbortSignal | undefined;
  const late = Promise.withResolvers<unknown>();
  const pending = client.fetchQuery({ queryKey: key, queryFn: context => {
    signal = context.signal;
    return late.promise;
  } });
  const settled = pending.catch(() => undefined);
  clearCallHistory(client, key);
  clearCallHistory(client, key);
  assert.equal(signal?.aborted, true);
  late.resolve([own, previous]);
  await settled;
  assert.equal(client.getQueryData(key), undefined);
  assert.deepEqual(client.getQueryData(otherCall), [own]);
  for (const key of standard) assert.deepEqual(client.getQueryData(key), own);
  client.clear();
});

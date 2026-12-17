import { describe, expect, test } from "bun:test";

import { explorableDatabaseList } from "@pg_select1/shared";
import { z } from "zod";

import { request, signedInAs } from "../../../test/api";
import { addDatabase, rpc } from "../../../test/mcp";

describe("database tools", () => {
  test("list_databases answers what the caller can explore, hidden ones for admins only", async () => {
    const shown = await addDatabase(true);
    const hidden = await addDatabase(false);
    const viewer = await signedInAs("viewer");
    const admin = await signedInAs("admin");

    async function call(cookie: string) {
      const res = await request(
        "/api/mcp",
        rpc("tools/call", { name: "list_databases", arguments: {} }, cookie),
      );
      expect(res.status).toBe(200);
      const body = z
        .object({ result: z.object({ structuredContent: explorableDatabaseList }) })
        .parse(await res.json());
      return body.result.structuredContent.databases;
    }

    const forViewer = await call(viewer.cookie);
    expect(forViewer).toContainEqual(shown);
    expect(forViewer).not.toContainEqual(hidden);

    const forAdmin = await call(admin.cookie);
    expect(forAdmin).toContainEqual(shown);
    expect(forAdmin).toContainEqual(hidden);
  });
});

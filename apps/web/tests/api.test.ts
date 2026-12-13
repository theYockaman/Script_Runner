import { beforeEach, describe, expect, it } from "vitest";
import { ApiError, ScriptRunnerApi, sessionToken } from "../src/api/api.js";
import { ScriptsClient } from "../src/api/scripts-api.js";
import { AuthClient, UsersClient } from "../src/api/users-api.js";
import { PASSWORD, fakeServer } from "./fake-api.js";

beforeEach(() => localStorage.clear());

describe("ScriptRunnerApi, ScriptsClient and the users clients", () => {
  it("adds, lists, gets, runs and deletes scripts", async () => {
    const server = fakeServer();
    const scripts = new ScriptsClient(server.api);
    const added = await scripts.add({ name: "Hi", command: "hi.sh" });
    expect((await scripts.page({ limit: 10, offset: 0, sort: null, q: "" })).items.map((s) => s.name)).toEqual(["Hi"]);
    expect((await scripts.get(added.id)).command).toBe("hi.sh");
    expect(await scripts.run(added.id)).toMatchObject({ status: "queued", run_id: 1 });
    expect((await scripts.runs(added.id, { limit: 5, offset: 0, sort: null, q: "" })).items[0]).toMatchObject({ exit_code: 0, stdout: "ran\n" });
    expect((await scripts.languages()).map((l) => l.id)).toEqual(["bash", "python", "ruby"]);
    await expect(scripts.delete(added.id)).resolves.toBeUndefined();
    await expect(scripts.get(added.id)).rejects.toMatchObject({ status: 404, message: "Script not found" });
  });

  it("asks for a keepalive request only when told to (a delete sent as the page closes)", async () => {
    const seen: RequestInit[] = [];
    const api = new ScriptRunnerApi({ baseUrl: () => "", fetch: (async (_url: string, init: RequestInit) => {
      seen.push(init);
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch });
    const scripts = new ScriptsClient(api);
    await scripts.delete(1);
    await scripts.delete(2, { keepalive: true });
    expect(seen.map((init) => init.keepalive)).toEqual([undefined, true]);
  });

  it("turns FastAPI's detail into the ApiError message", async () => {
    const error = await new ScriptsClient(fakeServer().api).add({ name: " ", command: "x" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 422, message: "name must not be empty" });
  });

  it("sends the browser header always, and a bearer token only to another origin", async () => {
    const same = fakeServer();
    await same.api.health();
    expect(same.calls[0]).toMatchObject({ auth: null, browser: true });

    const other = fakeServer({ signedIn: null, baseUrl: () => "https://api.example.com" });
    const auth = new AuthClient(other.api);
    await auth.login("ada", PASSWORD);
    expect(sessionToken()).toMatch(/^ses_ada_/);
    expect((await auth.me()).username).toBe("ada");
    expect(other.calls.at(-1)?.auth).toBe(`Bearer ${sessionToken()}`);
    await auth.logout();
    expect(sessionToken()).toBe("");
  });

  it("turns 401 and 403 into ApiErrors", async () => {
    const out = fakeServer({ signedIn: null });
    await expect(out.api.health()).rejects.toMatchObject({ status: 401, message: "Sign in first" });
    const staff = new UsersClient(fakeServer({ signedIn: "sam" }).api);
    await expect(staff.list()).rejects.toMatchObject({ status: 403, message: "Admins only" });
  });
});

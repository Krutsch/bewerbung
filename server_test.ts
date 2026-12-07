import {
  equal as assertEquals,
  match as assertMatch,
  notEqual as assertNotEquals,
  ok as assert,
} from "node:assert/strict";
import { join } from "node:path";
import { Hono } from "hono";
import app, { servePublicAssets } from "./server.ts";

Deno.test(
  "negotiates HTML and Markdown using media types and quality",
  async () => {
    const cases: Array<[string | undefined, number, string]> = [
      [undefined, 200, "text/html"],
      ["*/*", 200, "text/html"],
      ["text/markdown", 200, "text/markdown"],
      ["TEXT/MARKDOWN; charset=utf-8", 200, "text/markdown"],
      ["text/markdown;q=0, text/html", 200, "text/html"],
      ["text/markdown;q=0, */*", 200, "text/html"],
      ["text/html;q=0, text/*;q=0.7", 200, "text/markdown"],
      ["text/html;q=0.9, text/markdown;q=0.4", 200, "text/html"],
      ["text/html;q=0.4, text/markdown;q=0.9", 200, "text/markdown"],
      ["text/html;q=0, text/markdown;q=0", 406, "text/plain"],
      ["application/json", 406, "text/plain"],
    ];
    for (const [accept, status, contentType] of cases) {
      const response = await app.request("/", {
        headers: accept ? { Accept: accept } : {},
      });
      assertEquals(response.status, status, accept);
      assertMatch(
        response.headers.get("content-type") ?? "",
        new RegExp(`^${contentType}`),
      );
      assertEquals(
        response.headers.get("vary"),
        "Accept, Accept-Language, Cookie",
      );
      assertEquals(response.headers.get("cache-control"), "no-store");
      await response.body?.cancel();
    }
  },
);

Deno.test(
  "Bewerbung publishes intended assets and serves HTML only through explicit routes",
  async () => {
    const directory = await Deno.makeTempDir({ prefix: "bewerbung-root-" });
    try {
      const root = join(directory, "build");
      const aliasedRoot = join(directory, "build-alias");
      const outside = join(directory, "outside.txt");
      const restricted = join(root, "restricted.txt");
      await Deno.mkdir(join(root, ".well-known"), { recursive: true });
      await Deno.writeTextFile(join(root, ".well-known", "public.json"), "{}");
      await Deno.writeTextFile(join(root, "template.html"), "build fixture");
      await Deno.writeTextFile(restricted, "restricted fixture", { mode: 0 });
      await Deno.writeTextFile(outside, "outside fixture");
      await Deno.symlink(outside, join(root, "outside.txt"));
      await Deno.symlink(root, aliasedRoot, { type: "dir" });
      const fixture = new Hono();
      fixture.use("*", servePublicAssets(aliasedRoot));
      const discovery = await fixture.request("/.well-known/public.json");
      assertEquals(discovery.status, 200);
      assertEquals(await discovery.text(), "{}");
      assertEquals((await fixture.request("/template.html")).status, 404);
      assertEquals((await fixture.request("/outside.txt")).status, 404);
      const restrictedStatus = await Deno.readTextFile(restricted).then(
        () => 200,
        (error: unknown) => {
          if (error instanceof Deno.errors.PermissionDenied) return 404;
          throw error;
        },
      );
      const restrictedResponse = await fixture.request("/restricted.txt");
      await restrictedResponse.text();
      assertEquals(restrictedResponse.status, restrictedStatus);
      const german = await app.request("/de");
      assertEquals(german.status, 308);
      assertEquals(german.headers.get("location"), "/de/");
      assertEquals((await app.request("/", { method: "POST" })).status, 404);
    } finally {
      await Deno.remove(directory, { recursive: true });
    }
  },
);

Deno.test("selects Markdown language from headers and cookies", async () => {
  const german = await app.request("/", {
    headers: { Accept: "text/markdown", "Accept-Language": "de" },
  });
  assertMatch(await german.text(), /Lebenslauf/);
  const english = await app.request("/", {
    headers: {
      Accept: "text/markdown",
      Cookie: "language=en",
      "Accept-Language": "de",
    },
  });
  assertMatch(await english.text(), /Résumé/);
});

Deno.test(
  "HTML responses enforce a fresh nonce and security headers",
  async () => {
    const first = await app.request("/index.html");
    const second = await app.request("/de/");
    const policy = first.headers.get("content-security-policy") ?? "";
    const nonce = policy.match(/'nonce-([^']+)'/)?.[1];
    assert(nonce);
    assert((await first.text()).includes(`nonce="${nonce}"`));
    assertNotEquals(policy, second.headers.get("content-security-policy"));
    assertMatch(policy, /base-uri 'self'/);
    assertMatch(policy, /frame-ancestors 'none'/);
    assertEquals(first.headers.get("x-content-type-options"), "nosniff");
    assertEquals(first.headers.get("x-frame-options"), "DENY");
    assertEquals(
      first.headers.get("referrer-policy"),
      "strict-origin-when-cross-origin",
    );
    assertEquals(first.headers.get("cache-control"), "no-store");
    assertEquals(first.headers.get("x-csp-nonce"), null);
    await second.body?.cancel();
  },
);

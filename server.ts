import { type Context, Hono } from "hono";
import { accepts } from "hono/accepts";
import { serveStatic } from "hono/deno";
import { languageDetector } from "hono/language";
import { applyCspNonce, createCspNonce } from "./csp.ts";

const deFile = await Deno.readTextFile("./build/de/index.html");
const enFile = await Deno.readTextFile("./build/index.html");
const resumeEn = await Deno.readTextFile("./build/resume.md");
const resumeDe = await Deno.readTextFile("./build/de/resume.md");

const LINK_HEADER = [
  '</resume.md>; rel="alternate"; type="text/markdown"; title="Resume (Markdown)"',
  '</.well-known/agent-skills/index.json>; rel="service-doc"; type="application/json"',
].join(", ");

const app = new Hono<{
  Variables: {
    language: "de" | "en";
  };
}>();

function renderHtml(c: Context, html: string) {
  const nonce = createCspNonce();
  c.header(
    "Content-Security-Policy",
    `default-src 'self'; script-src 'nonce-${nonce}' 'strict-dynamic' 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`,
  );
  c.header("Cache-Control", "no-store");
  return c.html(applyCspNonce(html, nonce));
}

app.use("*", async (c, next) => {
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  await next();
});

app.use(
  languageDetector({
    supportedLanguages: ["de", "en"],
    fallbackLanguage: "en",
  }),
);
app.use("*", async (c, next) => {
  const lang = c.get("language");
  if (c.req.path === "/") {
    c.header("Link", LINK_HEADER);
    c.header("Vary", "Accept, Accept-Language, Cookie");
    c.header("Cache-Control", "no-store");
    const type = accepts(c, {
      header: "Accept",
      supports: ["text/html", "text/markdown"],
      default: "text/html",
      match: (accepted, { supports }) => {
        const choices = supports
          .map((supported) => {
            const matches = accepted
              .flatMap(({ type, q }) => {
                const mediaType = type.toLowerCase();
                const specificity =
                  mediaType === supported
                    ? 2
                    : mediaType === "text/*"
                      ? 1
                      : mediaType === "*/*"
                        ? 0
                        : -1;
                return specificity < 0 ? [] : [{ q, specificity }];
              })
              .sort(
                (first, second) =>
                  second.specificity - first.specificity || second.q - first.q,
              );
            return { type: supported, ...matches[0] };
          })
          .filter((choice) => choice.q > 0)
          .sort(
            (first, second) =>
              second.q - first.q || second.specificity - first.specificity,
          );
        return choices[0]?.type ?? "";
      },
    });
    if (!type) {
      return c.text("Not acceptable", 406);
    }
    if (type === "text/markdown") {
      const markdown = lang === "de" ? resumeDe : resumeEn;
      if (!markdown) {
        return c.text("Resume not available", 503);
      }
      return c.body(markdown, 200, {
        "Content-Type": "text/markdown; charset=utf-8",
      });
    }
    if (lang === "de") {
      if (!deFile) {
        return c.text("Page not available", 503);
      }
      return renderHtml(c, deFile);
    }
    return renderHtml(c, enFile);
  }
  await next();
});
app.get("/index.html", (c) => renderHtml(c, enFile));
app.get("/de/", (c) => renderHtml(c, deFile));
app.get("/de/index.html", (c) => renderHtml(c, deFile));
app.use("*", serveStatic({ root: "./build" }));

export default app;

const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { version } = require("../package.json");

const docs = join(__dirname, "../docs");
const page = readFileSync(join(docs, "index.html"), "utf8");
const links = [...page.matchAll(/\s(?:href|src|poster)="([^"]+)"/g)].map(
  (match) => match[1],
);

test("every link inside the website leads somewhere", () => {
  const ids = new Set(
    [...page.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]),
  );
  for (const link of links) {
    if (/^https:/.test(link)) continue;
    const [file, hash] = link.split("#");
    if (file) assert.ok(existsSync(join(docs, file)), link);
    else assert.ok(ids.has(hash), link);
  }
  // Other pages and the README link to these.
  for (const id of ["demo", "stargazing", "recording", "latency", "questions"])
    assert.ok(ids.has(id), id);
});

test("the website offers the current version for each system", () => {
  const downloads = links.filter((link) => link.includes("/download/"));
  // Opensky+ ships Linux from the fork; Mac and Windows stay upstream.
  assert.deepEqual(downloads, [
    "https://github.com/saadkamal/opensky/releases/download/v0.9.2/Opensky-0.9.2-mac-arm64.dmg",
    "https://github.com/saadkamal/opensky/releases/download/v0.9.2/Opensky-0.9.2-win-x64-Setup.exe",
    // .deb first: Ubuntu/Kubuntu need no FUSE for it. AppImage stays the
    // in-app update channel; tar.gz and checksums are listed too.
    `https://github.com/papabrosio/opensky-plus/releases/download/v${version}/Opensky-${version}-linux-x64.deb`,
    `https://github.com/papabrosio/opensky-plus/releases/download/v${version}/Opensky-${version}-linux-x64.AppImage`,
    `https://github.com/papabrosio/opensky-plus/releases/download/v${version}/Opensky-${version}-linux-x64.tar.gz`,
    `https://github.com/papabrosio/opensky-plus/releases/download/v${version}/SHA256SUMS`,
  ]);
  assert.match(
    page,
    new RegExp(`Version ${version.replaceAll(".", "\\.")} on Linux`),
  );
});

test("the website loads nothing from other servers", () => {
  const loaded = [
    ...page.matchAll(
      /<(?:script|img|source|track|link rel="stylesheet")[^>]*\s(?:src|href)="([^"]+)"/g,
    ),
  ].map((match) => match[1]);
  assert.ok(loaded.length > 5);
  for (const file of loaded) assert.doesNotMatch(file, /^(?:https?:)?\/\//);
  for (const file of ["site.css", "site.js"])
    assert.doesNotMatch(
      readFileSync(join(docs, file), "utf8"),
      /https?:|fetch\(|XMLHttpRequest|sendBeacon/,
    );
});

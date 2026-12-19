const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  relaunchPlan,
  startupLogPath,
  createStartupLog,
} = require("../app/startup");

test("plain install relaunches its own executable with ozone x11", () => {
  assert.deepEqual(
    relaunchPlan({
      env: {},
      argv: ["/opt/Opensky/opensky", "--settings"],
      execPath: "/opt/Opensky/opensky",
    }),
    {
      execPath: "/opt/Opensky/opensky",
      args: ["--settings", "--ozone-platform=x11"],
    },
  );
});

test("mounted AppImage relaunches the .AppImage file, not the mount", () => {
  const plan = relaunchPlan({
    env: { APPIMAGE: "/home/u/Apps/Opensky.AppImage", APPDIR: "/tmp/.mount_x" },
    argv: ["/tmp/.mount_x/opensky"],
    execPath: "/tmp/.mount_x/opensky",
  });
  assert.equal(plan.execPath, "/home/u/Apps/Opensky.AppImage");
  assert.deepEqual(plan.args, ["--ozone-platform=x11"]);
});

test("extract-and-run relaunch repeats the flag so FUSE is never needed", () => {
  // Regression: stock Kubuntu has no libfuse2, so relaunching the AppImage
  // plainly died with "Cannot mount AppImage" and the app never opened.
  const plan = relaunchPlan({
    env: {
      APPIMAGE: "/home/u/Apps/Opensky.AppImage",
      APPDIR: "/tmp/appimage_extracted_abc",
    },
    argv: ["/tmp/appimage_extracted_abc/opensky"],
    execPath: "/tmp/appimage_extracted_abc/opensky",
  });
  assert.equal(plan.execPath, "/home/u/Apps/Opensky.AppImage");
  assert.deepEqual(plan.args, [
    "--appimage-extract-and-run",
    "--ozone-platform=x11",
  ]);
});

test("startup log path honours XDG_STATE_HOME, else ~/.local/state", () => {
  assert.equal(
    startupLogPath({ XDG_STATE_HOME: "/x/state" }, "/home/u"),
    "/x/state/opensky/startup.log",
  );
  assert.equal(
    startupLogPath({ XDG_STATE_HOME: "relative" }, "/home/u"),
    "/home/u/.local/state/opensky/startup.log",
  );
  assert.equal(
    startupLogPath({}, "/home/u"),
    "/home/u/.local/state/opensky/startup.log",
  );
});

test("startup log appends one clean line per event and rotates", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-startup-"));
  const file = path.join(dir, "opensky", "startup.log");
  const log = createStartupLog(file, () => "2026-12-19T00:00:00Z");
  log("start", "version=0.9.6\nsecond line");
  log("ready");
  const lines = fs.readFileSync(file, "utf8").trim().split("\n");
  assert.deepEqual(lines, [
    "2026-12-19T00:00:00Z start version=0.9.6 second line",
    "2026-12-19T00:00:00Z ready",
  ]);
  fs.writeFileSync(file, "x".repeat(70 * 1024));
  log("start");
  assert.ok(fs.existsSync(file + ".old"));
  assert.match(fs.readFileSync(file, "utf8"), /start/);
  fs.rmSync(dir, { recursive: true, force: true });
});

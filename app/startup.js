// Startup diagnostics and the Linux ozone relaunch plan.
//
// The relaunch exists because Electron picks Wayland or X11 before main.js
// runs; on portal desktops Opensky restarts itself once with
// --ozone-platform=x11 so overlay bounds stay under XWayland. Two AppImage
// traps live here:
//   * A mounted AppImage unmounts its own executable on exit, so the
//     relaunch must exec the .AppImage file (process.env.APPIMAGE), not
//     process.execPath inside the mount.
//   * With --appimage-extract-and-run there is no mount and no FUSE: the
//     runtime extracted to a temp dir (APPDIR) that it deletes when the
//     first process exits. Relaunching the .AppImage plainly would try to
//     mount it and fail on systems without libfuse2 (stock Kubuntu), so
//     the relaunch must repeat --appimage-extract-and-run.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function relaunchPlan({ env = {}, argv = [], execPath = "" } = {}) {
  const args = argv
    .slice(1)
    .filter((arg) => arg !== "--appimage-extract-and-run");
  args.push("--ozone-platform=x11");
  const appImage = env.APPIMAGE;
  if (!appImage) return { execPath, args };
  // APPDIR is set for a mounted AppImage too (/tmp/.mount_*); only the
  // extract-and-run temp dir is named appimage_extracted_*.
  const extracted =
    (env.APPDIR &&
      execPath.startsWith(env.APPDIR.replace(/\/?$/, "/")) &&
      path.basename(env.APPDIR).startsWith("appimage_extracted")) ||
    argv.includes("--appimage-extract-and-run");
  return {
    execPath: appImage,
    args: extracted ? ["--appimage-extract-and-run", ...args] : args,
  };
}

// ~/.local/state/opensky/startup.log on Linux (XDG_STATE_HOME honoured).
// Only fixed diagnostic fields are written: version, platform, desktop
// flags, relaunch/single-instance outcome, and error messages. Never keys,
// environment values, screen content, or user text.
function startupLogPath(env = process.env, home = os.homedir()) {
  const state =
    env.XDG_STATE_HOME && path.isAbsolute(env.XDG_STATE_HOME)
      ? env.XDG_STATE_HOME
      : path.join(home, ".local", "state");
  return path.join(state, "opensky", "startup.log");
}

const MAX_LOG_BYTES = 64 * 1024;

function createStartupLog(file, now = () => new Date().toISOString()) {
  return (event, detail = "") => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try {
        if (fs.statSync(file).size > MAX_LOG_BYTES)
          fs.renameSync(file, file + ".old");
      } catch {}
      const clean = String(detail)
        .replace(/[\r\n]+/g, " ")
        .slice(0, 500);
      fs.appendFileSync(
        file,
        `${now()} ${event}${clean ? " " + clean : ""}\n`,
        { mode: 0o600 },
      );
    } catch {}
  };
}

module.exports = { relaunchPlan, startupLogPath, createStartupLog };

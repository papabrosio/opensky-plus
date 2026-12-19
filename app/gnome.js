// GNOME and KDE Plasma on Wayland only let an app see the screen or send
// input through the desktop portal. One helper holds that session, so the
// person approves once. The driver keeps the legacy `gnome` flag on KDE too,
// so every portal path in the app works for both desktops.
const { spawn: start } = require("node:child_process");
const path = require("node:path");

const SILENT = 90000;
const READY_TIMEOUT = 10000;
// The person may take a while over the system dialog, but setup must not
// wait forever if it never appears or is left open.
const START_TIMEOUT = 120000;
const symbols = {
  enter: 0xff0d,
  tab: 0xff09,
  backspace: 0xff08,
  space: 0x20,
  escape: 0xff1b,
  delete: 0xffff,
  home: 0xff50,
  end: 0xff57,
  left: 0xff51,
  up: 0xff52,
  right: 0xff53,
  down: 0xff54,
  pageup: 0xff55,
  pagedown: 0xff56,
  ctrl: 0xffe3,
  primary: 0xffe3,
  shift: 0xffe1,
  alt: 0xffe9,
  meta: 0xffeb,
};

// Which portal desktop this session is, if any. XDG_CURRENT_DESKTOP is a
// colon list such as "ubuntu:GNOME" or "KDE"; the first portal desktop named
// wins. Hyprland keeps its own driver even if it reports another desktop.
function portalDesktop(env) {
  if (!env.WAYLAND_DISPLAY || env.HYPRLAND_INSTANCE_SIGNATURE) return false;
  for (const name of (env.XDG_CURRENT_DESKTOP || "").split(":")) {
    if (name === "GNOME") return "gnome";
    if (name === "KDE") return "kde";
  }
  return false;
}
function isGnomeWayland(env) {
  return portalDesktop(env) === "gnome";
}
function isKdeWayland(env) {
  return portalDesktop(env) === "kde";
}

// Match the portal's logical monitor rectangle exactly. Electron can expose
// only one screen even if the user selected another in the system dialog.
function portalDisplay(displays, selected) {
  if (!selected) return null;
  if (selected.positioned === false) {
    // KDE may report a stream size without its position. With one display
    // there is nothing to guess: accept it when the size matches that
    // display, in logical pixels or scaled physical pixels. With several
    // displays an unpositioned stream could be any of them, so refuse.
    if (displays.length !== 1) return null;
    const [display] = displays;
    const scale = display.scaleFactor || 1;
    const fits = (factor) =>
      ["width", "height"].every(
        (key) =>
          Number.isFinite(selected[key]) &&
          Math.abs(selected[key] - display.bounds[key] * factor) <= 1,
      );
    return fits(1) || fits(scale) ? display : null;
  }
  const matches = displays.filter(({ bounds }) =>
    ["x", "y", "width", "height"].every(
      (key) => Number.isFinite(selected[key]) && bounds[key] === selected[key],
    ),
  );
  return matches.length === 1 ? matches[0] : null;
}

function portalSource(sources, displays, selected) {
  const display = portalDisplay(displays, selected);
  if (!display || !Number.isSafeInteger(display.id) || display.id < 0)
    return null;
  const matches = sources.filter((s) => s.display_id === String(display.id));
  return matches.length === 1 ? matches[0] : null;
}

class Portal {
  constructor({
    spawn = start,
    silent = SILENT,
    desktop = "gnome",
    readyTimeout = READY_TIMEOUT,
    startTimeout = START_TIMEOUT,
  } = {}) {
    this.spawn = spawn;
    this.silent = silent;
    this.desktop = desktop === "kde" ? "kde" : "gnome";
    this.label = this.desktop === "kde" ? "KDE" : "GNOME";
    this.endedText = this.label + " screen sharing ended.";
    this.readyTimeout = readyTimeout;
    this.startTimeout = startTimeout;
    this.requests = new Map();
    this.id = 0;
    this.touched = false;
    // Only open() turns this on. After Stop, a late reply or pointer check
    // must not start sharing again.
    this.allowed = false;
    // Replaced by the app so a later launch can skip the system dialog.
    this.token = { load: () => null, save: () => {} };
    // Called if sharing ends without Opensky asking for it.
    this.ended = () => {};
  }
  open() {
    this.allowed = true;
    return this.resume();
  }
  resume() {
    if (!this.allowed) return Promise.reject(Error(this.endedText));
    if (this.opening) return this.opening;
    const opening = (this.opening = this.connect().catch((e) => {
      // Stop and a new command can come first. Leave that session alone.
      if (this.opening === opening) this.close();
      throw e;
    }));
    return opening;
  }
  async connect() {
    const turn = (this.turn = {});
    const current = () => this.turn === turn;
    // The portal replaces the saved permission each time. Let a stopped session
    // hand back the new one before asking again.
    await this.gone;
    if (!current()) throw Error(this.endedText);
    // Use the system libraries and desktop session. Provider keys and the
    // AppImage's library overrides have no place in the Python helper.
    const env = { PATH: "/usr/bin:/bin" };
    for (const [name, value] of Object.entries(process.env)) {
      if (
        /^(HOME|USER|LANG|LANGUAGE|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|XDG_\w+|LC_\w+|PIPEWIRE_REMOTE)$/.test(
          name,
        )
      )
        env[name] = value;
    }
    // Our own value, never inherited: it only names the desktop in the
    // helper's messages and picks its KDE fallbacks.
    env.OPENSKY_PORTAL_DESKTOP = this.desktop;
    const file = path
      .join(__dirname, "gnome-portal.py")
      .replace("app.asar" + path.sep, "app.asar.unpacked" + path.sep);
    const child = (this.child = this.spawn("/usr/bin/python3", ["-I", file], {
      env,
      stdio: ["pipe", "pipe", "pipe"],
    }));
    this.gone = new Promise((resolve) => {
      child.once("close", resolve);
      child.once("error", resolve);
    });
    let connected;
    const ready = new Promise((resolve) => (connected = resolve));
    let problem = "",
      data = Buffer.alloc(0),
      chunks = [],
      size = 0,
      header,
      failure;
    const ended = (message) => {
      if (!current()) return;
      // The reason usually arrives together with the disconnect.
      message = failure ||= message;
      this.close(message);
      this.ended(message);
    };
    child.stderr.on("data", (text) => {
      problem = (problem + text).slice(-2000);
    });
    child.stdin.on("error", () => {});
    child.on("error", () =>
      ended("Install python3 to control " + this.label + " on Wayland."),
    );
    child.on("close", () =>
      ended(
        /No module named|Namespace .* not available|no element/.test(problem)
          ? "Install python3-gi, gir1.2-gst-plugins-base-1.0 and gstreamer1.0-pipewire."
          : this.endedText,
      ),
    );
    child.stdout.on("data", (chunk) => {
      // Frames are several megabytes. Join them once, when they are complete.
      chunks.push(chunk);
      size += chunk.length;
      for (;;) {
        if (header) {
          if (size < header.bytes) return;
          data = Buffer.concat(chunks);
          const image = data.subarray(0, header.bytes);
          chunks = [data.subarray(header.bytes)];
          size -= header.bytes;
          this.settle(header, image);
          header = null;
        } else {
          data = Buffer.concat(chunks);
          const end = data.indexOf(10);
          if (end < 0) {
            chunks = [data];
            return;
          }
          let message;
          try {
            message = JSON.parse(data.subarray(0, end));
          } catch {
            return ended("Invalid " + this.label + " desktop response.");
          }
          if (!message || typeof message !== "object" || Array.isArray(message))
            return ended("Invalid " + this.label + " desktop response.");
          chunks = [data.subarray(end + 1)];
          size = chunks[0].length;
          if ("bytes" in message) {
            const { width, height, bytes } = message;
            if (
              ![width, height, bytes].every(Number.isSafeInteger) ||
              width < 1 ||
              height < 1 ||
              bytes !== width * height * 4 ||
              bytes > 256 * 1024 * 1024
            )
              return ended("Invalid " + this.label + " screen frame.");
            header = message;
          } else if (message.event === "ready") connected();
          else if (message.event === "token") {
            try {
              this.token.save(message.token);
            } catch {
              // Sharing can continue. The desktop will ask again next time.
            }
          } else if (message.event === "closed") ended(this.endedText);
          else {
            if (current() && !this.bounds) failure = message.error;
            this.settle(message);
          }
        }
      }
    });
    // Until now the helper hasn't contacted the desktop, so Stop can just
    // kill it. A helper that never becomes ready must not hang setup.
    await this.within(
      Promise.race([ready, this.gone]),
      this.readyTimeout,
      "Timed out waiting for the " +
        this.label +
        " screen-sharing helper. Try again.",
    );
    if (!current()) throw Error(failure || this.endedText);
    this.contacted = true;
    // The system dialog gets minutes, not forever. On timeout the opening
    // fails and close() withdraws the dialog, so a retry asks afresh.
    const { monitor } = await this.within(
      this.send("start", { token: this.token.load() }),
      this.startTimeout,
      "Timed out waiting for " +
        this.label +
        " screen sharing approval. Try again and allow sharing in the " +
        this.label +
        " dialog.",
    );
    if (!current()) throw Error(this.endedText);
    this.bounds = monitor;
    this.rest();
  }
  // Reject with a clear message instead of waiting forever. The timer is
  // cleared as soon as the work settles, so it never fires late.
  within(work, ms, message) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(message)), ms);
    });
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }
  // A session can be see-only when the person allowed the screen but not
  // remote control. Input then fails clearly instead of doing nothing.
  // Sessions from before devices were reported count as fully allowed.
  requireDevice(bit) {
    const devices = this.bounds?.devices;
    if (devices != null && !(devices & bit))
      throw Error(
        "Remote interaction not allowed in the " +
          this.label +
          " dialog, so Opensky can only see the screen. Stop sharing and " +
          "try again, allowing remote control.",
      );
  }
  // Stop sharing when Opensky has nothing to do. A voice session that is still
  // listening can resume with its next request.
  rest() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.disconnect(this.endedText), this.silent);
    this.timer.unref?.();
  }
  settle(message, image) {
    const request = this.requests.get(message.id);
    if (!request) return;
    this.requests.delete(message.id);
    if (message.error) request.reject(Error(message.error));
    else request.resolve(image ? { ...message, image } : message);
  }
  send(op, values) {
    return new Promise((resolve, reject) => {
      if (!this.child) throw Error(this.endedText);
      const id = ++this.id;
      this.requests.set(id, { resolve, reject });
      this.child.stdin.write(JSON.stringify({ ...values, id, op }) + "\n");
    });
  }
  async call(op, values) {
    const opening = this.resume();
    await opening;
    if (!this.allowed || opening !== this.opening) throw Error(this.endedText);
    this.rest();
    return this.send(op, values);
  }
  close(message = this.endedText) {
    this.allowed = false;
    this.disconnect(message);
  }
  disconnect(message) {
    clearTimeout(this.timer);
    const child = this.child;
    const contacted = this.contacted;
    this.child = this.opening = this.bounds = this.turn = null;
    this.touched = this.contacted = false;
    if (child && contacted) {
      // The helper closes the session and exits. Don't wait for a stuck one.
      child.stdin.end();
      const kill = setTimeout(() => child.kill("SIGKILL"), 3000);
      kill.unref?.();
      child.once("close", () => clearTimeout(kill));
    } else child?.kill();
    for (const request of this.requests.values())
      request.reject(Error(message));
    this.requests.clear();
  }
}

function gnome(options) {
  const portal = new Portal(options);
  return {
    // Legacy alias: every portal path in the app keys off `gnome`, on KDE
    // as well. `kde` and `desktop` say which desktop it really is.
    gnome: true,
    kde: portal.desktop === "kde",
    desktop: portal.desktop,
    portal,
    // Updated by cursor(), which Opensky reads right before this.
    typing: () => portal.touched,
    open: () => portal.open(),
    ready: () => Boolean(portal.bounds),
    close: () => portal.close(),
    // Ignore the key or click that started the command.
    async release() {
      portal.touched = false;
      await portal.call("settle");
    },
    reviewed: () => portal.call("settle", { reviewed: true }),
    async cursor() {
      const { x, y, active } = await portal.call("pointer");
      portal.touched = active;
      return { x, y };
    },
    async monitor() {
      await portal.resume();
      return portal.bounds;
    },
    // Raw BGRA pixels. There is no image to compress or decode on the way.
    screenshot: () => portal.call("frame"),
    async move({ x, y }) {
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y))
        throw Error("Invalid pointer coordinates.");
      portal.requireDevice(2);
      await portal.call("move", { x, y });
    },
    click: async ({ x, y }, button, count) => {
      portal.requireDevice(2);
      return portal.call("click", {
        x,
        y,
        button: button === "right" ? "right" : "left",
        count,
      });
    },
    async scroll(dy) {
      if (!dy) return;
      portal.requireDevice(2);
      const steps = Math.sign(dy) * Math.max(1, Math.round(Math.abs(dy) / 100));
      await portal.call("scroll", { steps });
    },
    press: async (names) => {
      portal.requireDevice(1);
      return portal.call("press", {
        // The helper finds letters on the active keyboard layout.
        keys: names.map((name) => symbols[name] ?? name),
      });
    },
    // The portal can only press keys that the active layout has.
    typable: async (text) => {
      portal.requireDevice(1);
      return (await portal.call("typable", { text })).typable;
    },
    type: async (text) => {
      portal.requireDevice(1);
      return portal.call("type", { text });
    },
    paste: async () => {
      portal.requireDevice(1);
      return portal.call("paste");
    },
  };
}
module.exports = {
  gnome,
  isGnomeWayland,
  isKdeWayland,
  portalDesktop,
  portalDisplay,
  portalSource,
  Portal,
};

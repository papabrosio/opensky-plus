const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const {
  gnome,
  isGnomeWayland,
  isKdeWayland,
  portalDesktop,
  portalDisplay,
  portalSource,
} = require("../app/gnome");
const { linux } = require("../app/linux");
const { permissions } = require("../app/permissions");

// A stand-in for gnome-portal.py. It answers each request with reply().
function helper(reply) {
  const started = [];
  const sent = [];
  const spawn = (file, args, options) => {
    const child = new EventEmitter();
    started.push({ file, args, options, child });
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = Object.assign(new EventEmitter(), {
      write(line) {
        const message = JSON.parse(line);
        sent.push(message);
        queueMicrotask(() => {
          if (message.op === "start" && !reply.start) {
            child.say({ event: "token", token: "next" });
            child.say({
              id: message.id,
              monitor: { x: 0, y: 0, width: 800, height: 600 },
            });
          } else (reply[message.op] || child.ack)(message, child);
        });
      },
      // Like the real helper, close the session and then exit.
      end() {
        child.ended = true;
        if (!reply.stuck) setImmediate(() => child.emit("close"));
      },
    });
    child.kill = (signal = "SIGTERM") => {
      child.killed = signal;
      setImmediate(() => child.emit("close"));
    };
    child.say = (message, bytes = Buffer.alloc(0)) =>
      child.stdout.emit(
        "data",
        Buffer.concat([Buffer.from(JSON.stringify(message) + "\n"), bytes]),
      );
    child.ack = ({ id }) => child.say({ id });
    if (reply.boot) reply.boot(child);
    else queueMicrotask(() => child.say({ event: "ready" }));
    return child;
  };
  return { spawn, started, sent };
}

test("use the portal on GNOME and KDE Wayland only", () => {
  const wayland = { WAYLAND_DISPLAY: "wayland-0" };
  assert(isGnomeWayland({ ...wayland, XDG_CURRENT_DESKTOP: "ubuntu:GNOME" }));
  assert(!isGnomeWayland({ ...wayland, XDG_CURRENT_DESKTOP: "KDE" }));
  assert(isKdeWayland({ ...wayland, XDG_CURRENT_DESKTOP: "KDE" }));
  assert(!isKdeWayland({ XDG_CURRENT_DESKTOP: "KDE" }));
  assert(!isGnomeWayland({ XDG_CURRENT_DESKTOP: "GNOME" }));
  for (const desktop of ["GNOME", "KDE"])
    assert(
      !portalDesktop({
        ...wayland,
        XDG_CURRENT_DESKTOP: desktop,
        HYPRLAND_INSTANCE_SIGNATURE: "x",
      }),
    );
  assert.equal(
    portalDesktop({ ...wayland, XDG_CURRENT_DESKTOP: "XFCE" }),
    false,
  );
  const gnomeDriver = linux({ ...wayland, XDG_CURRENT_DESKTOP: "GNOME" });
  assert(gnomeDriver.gnome && !gnomeDriver.kde);
  assert.equal(gnomeDriver.desktop, "gnome");
  const kdeDriver = linux({ ...wayland, XDG_CURRENT_DESKTOP: "KDE" });
  // The legacy gnome flag stays on so every portal path works on KDE.
  assert(kdeDriver.gnome && kdeDriver.kde && kdeDriver.portal);
  assert.equal(kdeDriver.desktop, "kde");
  // KDE on X11 and Hyprland keep their own drivers.
  assert(!linux({ XDG_CURRENT_DESKTOP: "KDE" }).gnome);
  assert(
    linux({
      ...wayland,
      XDG_CURRENT_DESKTOP: "KDE",
      HYPRLAND_INSTANCE_SIGNATURE: "x",
    }).hypr,
  );
});

test("an unpositioned KDE stream matches a single display by size", () => {
  const screen = {
    id: 7,
    bounds: { x: 0, y: 0, width: 1280, height: 720 },
    scaleFactor: 1.5,
  };
  const stream = (width, height) => ({
    positioned: false,
    x: 0,
    y: 0,
    width,
    height,
    devices: 3,
  });
  assert.equal(portalDisplay([screen], stream(1280, 720)), screen);
  // Physical pixels at 150% scaling, within rounding.
  assert.equal(portalDisplay([screen], stream(1920, 1080)), screen);
  assert.equal(portalDisplay([screen], stream(1921, 1079)), screen);
  assert.equal(portalDisplay([screen], stream(800, 600)), null);
  assert.equal(portalDisplay([], stream(1280, 720)), null);
});

test("recording on the secondary display never guesses a source", () => {
  const screens = [0, 1920].map((x, i) => ({
    id: i + 1,
    bounds: { x, y: 0, width: 1920, height: 1080 },
  }));
  const sources = [{ display_id: "1" }, { display_id: "2" }];
  const selected = { ...screens[1].bounds, positioned: true };
  assert.equal(portalDisplay(screens, selected), screens[1]);
  assert.equal(portalSource(sources, screens, selected), sources[1]);
  assert.equal(portalSource([sources[0]], screens, selected), null);
  assert.equal(portalSource([{ display_id: "" }], screens, selected), null);
  assert.equal(portalSource(sources, [screens[0]], selected), null);
  assert.equal(portalSource(sources, [...screens, screens[1]], selected), null);
  assert.equal(
    portalSource(sources, screens, { ...selected, positioned: false }),
    null,
  );
  assert.equal(portalSource(sources, screens, null), null);
});

test("the portal confirms movement before allowing a click", (t) => {
  const result = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    ["-I", "-B", path.join(__dirname, "gnome-pointer.py")],
    { timeout: 10000 },
  );
  if (result.error?.code === "ENOENT") return t.skip("Python 3 is unavailable");
  assert.equal(result.status, 0, String(result.stderr));
});

test("share once, remember the permission and reuse the session", async () => {
  const fake = helper({});
  const driver = gnome({ spawn: fake.spawn });
  await assert.rejects(driver.move({ x: 1, y: 2 }), /sharing ended/);
  assert.equal(fake.started.length, 0, "only open() may start sharing");
  const saved = [];
  driver.portal.token = { load: () => "old", save: (t) => saved.push(t) };
  await Promise.all([driver.open(), driver.open()]);
  await Promise.all([driver.move({ x: 1, y: 2 }), driver.scroll(-250)]);
  assert.equal(fake.started.length, 1);
  assert.deepEqual(saved, ["next"]);
  assert.deepEqual(
    fake.sent.map(({ id, ...rest }) => rest),
    [
      { op: "start", token: "old" },
      { op: "move", x: 1, y: 2 },
      { op: "scroll", steps: -3 },
    ],
  );
  await assert.rejects(driver.move({ x: 1.5, y: 2 }), /coordinates/);
  driver.close();
  assert(fake.started[0].child.ended);
});

test("the GNOME helper only inherits desktop settings and a failed token save is recoverable", async (t) => {
  const key = "OPENAI_API_KEY";
  const previous = process.env[key];
  t.after(() => {
    if (previous == null) delete process.env[key];
    else process.env[key] = previous;
  });
  process.env[key] = "sample-provider-key";
  const fake = helper({});
  const driver = gnome({ spawn: fake.spawn });
  t.after(() => driver.close());
  driver.portal.token.save = () => {
    throw Error("Read-only settings directory");
  };
  await driver.open();
  const { env } = fake.started[0].options;
  assert.equal(env[key], undefined);
  assert.equal(env.HOME, process.env.HOME);
  assert.equal(env.LD_PRELOAD, undefined);
  assert(driver.ready());
});

test("approving an action clears the review click without pausing for new input", async () => {
  const fake = helper({});
  const driver = gnome({ spawn: fake.spawn });
  await driver.open();
  await driver.release();
  await driver.reviewed();
  assert.deepEqual(
    fake.sent.slice(1).map(({ id, ...rest }) => rest),
    [{ op: "settle" }, { op: "settle", reviewed: true }],
  );
  driver.close();
  await assert.rejects(driver.reviewed(), /sharing ended/);
  assert.equal(fake.started.length, 1);
});

test("invalid portal responses stop sharing and reject pending frames", async () => {
  for (const raw of ["bad json", "null", '{"width":2,"height":1,"bytes":7}']) {
    const fake = helper({
      frame(_, child) {
        child.stdout.emit("data", Buffer.from(raw + "\n"));
      },
    });
    const driver = gnome({ spawn: fake.spawn });
    await driver.open();
    await assert.rejects(driver.screenshot(), /Invalid GNOME/);
    assert(fake.started[0].child.ended);
    assert(!driver.ready());
    await assert.rejects(driver.cursor(), /sharing ended/);
  }
});

test("read a frame split across chunks, with a reply right behind it", async () => {
  const pixels = Buffer.from([10, 1, 2, 3, 10, 5, 6, 7]);
  const fake = helper({
    frame({ id }, child) {
      const all = Buffer.concat([
        Buffer.from(JSON.stringify({ id, width: 2, height: 1, bytes: 8 })),
        Buffer.from("\n"),
        pixels,
        Buffer.from(JSON.stringify({ id: id + 1, x: 4, y: 5, active: true })),
        Buffer.from("\n"),
      ]);
      for (let i = 0; i < all.length; i += 5)
        child.stdout.emit("data", all.subarray(i, i + 5));
    },
    pointer() {},
  });
  const driver = gnome({ spawn: fake.spawn });
  await driver.open();
  const [shot, point] = await Promise.all([
    driver.screenshot(),
    driver.cursor(),
  ]);
  assert.deepEqual(shot.image, pixels);
  assert.equal(shot.width, 2);
  assert.deepEqual(point, { x: 4, y: 5 });
  assert.equal(driver.typing(), true);
  driver.close();
  assert.equal(driver.typing(), false);
});

test("a declined request or a stopped share fails clearly and can be retried", async () => {
  let allow = false;
  const fake = helper({
    start({ id }, child) {
      if (allow) child.say({ id, monitor: {} });
      else child.say({ id, error: "Screen sharing was declined." });
    },
    click() {},
  });
  const driver = gnome({ spawn: fake.spawn });
  await assert.rejects(driver.open(), /declined/);
  allow = true;
  await driver.open();
  const click = driver.click({}, "left", 1);
  await new Promise(setImmediate);
  // The person pressed GNOME's own stop button.
  fake.started[1].child.say({ event: "closed" });
  await assert.rejects(click, /sharing ended/);
  await driver.open();
  assert.equal(fake.started.length, 3);
  driver.close();
});

test("missing system packages name what to install", async () => {
  const fake = helper({
    boot: (child) =>
      setImmediate(() => {
        child.stderr.emit(
          "data",
          "ValueError: Namespace GstVideo not available",
        );
        child.emit("close");
      }),
  });
  await assert.rejects(
    gnome({ spawn: fake.spawn }).open(),
    /Install python3-gi/,
  );
});

test("stop sharing after a quiet period, even if only the permission was tested", async () => {
  const fake = helper({});
  const driver = gnome({ spawn: fake.spawn, silent: 10 });
  const quiet = () => new Promise((resolve) => setTimeout(resolve, 60));
  await driver.open();
  await quiet();
  assert(fake.started[0].child.ended);
  // A voice session that is still listening can pick up where it left off.
  await driver.press(["ctrl", "enter", "a"]);
  assert.deepEqual(fake.sent.at(-1).keys, [0xffe3, 0xff0d, "a"]);
  await quiet();
  assert.equal(fake.started.length, 2);
  assert(fake.started[1].child.ended);
});

test("Stop ends sharing and late work can't bring it back", async () => {
  const fake = helper({});
  const driver = gnome({ spawn: fake.spawn });
  await driver.open();
  assert(driver.ready());
  driver.close();
  assert(fake.started[0].child.ended);
  assert(!driver.ready());
  for (const late of [
    () => driver.cursor(),
    () => driver.monitor(),
    () => driver.screenshot(),
    () => driver.move({ x: 1, y: 1 }),
    () => driver.click({}, "left", 1),
    () => driver.type("late"),
    () => driver.release(),
  ])
    await assert.rejects(late(), /sharing ended/);
  assert.equal(fake.started.length, 1);
  // The next command starts a fresh session.
  await driver.open();
  await driver.move({ x: 1, y: 1 });
  assert.equal(fake.started.length, 2);
  driver.close();
});

test("Stop before the helper reaches GNOME just ends it", async () => {
  const fake = helper({ boot() {} });
  const driver = gnome({ spawn: fake.spawn });
  const rejected = assert.rejects(driver.open(), /sharing ended/);
  await new Promise(setImmediate);
  const { child } = fake.started[0];
  driver.close();
  assert.equal(child.killed, "SIGTERM");
  child.say({ event: "ready" });
  await rejected;
  assert.deepEqual(fake.sent, []);
});

test("Stop while GNOME is opening ignores the late approval", async () => {
  const pending = [];
  const fake = helper({
    start: ({ id, token }, child) => pending.push({ id, token, child }),
  });
  const driver = gnome({ spawn: fake.spawn });
  let token = "first";
  driver.portal.token = { load: () => token, save: (next) => (token = next) };
  const rejected = assert.rejects(driver.open(), /sharing ended/);
  await new Promise(setImmediate);
  driver.close();
  assert(fake.started[0].child.ended);
  assert.equal(fake.started[0].child.killed, undefined);
  // A new command can arrive before the stopped helper has finished.
  const second = driver.open();
  await rejected;
  const { id, child } = pending[0];
  child.say({ event: "token", token: "second" });
  child.say({ id, monitor: { width: 1 } });
  child.say({ event: "closed" });
  assert(!driver.ready(), "the late approval belongs to a stopped session");
  assert.equal(fake.started.length, 1);
  while (!pending[1]) await new Promise(setImmediate);
  // GNOME had already used up the first token. Asking with it would prompt.
  assert.equal(pending[1].token, "second");
  pending[1].child.say({ id: pending[1].id, monitor: { width: 2 } });
  await second;
  assert.deepEqual(await driver.monitor(), { width: 2 });
  assert.equal(fake.started.length, 2);
  assert(!fake.started[1].child.ended);
  driver.close();
});

test("Stop cancels a session that is waiting for the last one to end", async () => {
  const fake = helper({});
  const driver = gnome({ spawn: fake.spawn });
  await driver.open();
  driver.close();
  const rejected = assert.rejects(driver.open(), /sharing ended/);
  driver.close();
  await rejected;
  await new Promise(setImmediate);
  assert.equal(fake.started.length, 1);
});

test("a helper that ignores Stop is killed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fake = helper({ stuck: true });
  const driver = gnome({ spawn: fake.spawn });
  await driver.open();
  driver.close();
  const { child } = fake.started[0];
  t.mock.timers.tick(2999);
  assert.equal(child.killed, undefined);
  t.mock.timers.tick(1);
  assert.equal(child.killed, "SIGKILL");
});

test("report sharing that ended elsewhere, but not our own Stop", async () => {
  const fake = helper({});
  const driver = gnome({ spawn: fake.spawn });
  const ended = [];
  driver.portal.ended = (message) => ended.push(message);
  await driver.open();
  driver.close();
  fake.started[0].child.emit("close");
  assert.deepEqual(ended, []);
  await driver.open();
  fake.started[1].child.say({ event: "closed" });
  fake.started[1].child.emit("close");
  assert.deepEqual(ended, ["GNOME screen sharing ended."]);
  await assert.rejects(driver.cursor(), /sharing ended/);
  assert.equal(fake.started.length, 2);
});

test("keep the reason when GNOME declines and disconnects at once", async () => {
  const fake = helper({
    start({ id }, child) {
      child.stdout.emit(
        "data",
        Buffer.from(
          JSON.stringify({ id, error: "Screen sharing was declined." }) +
            "\n" +
            JSON.stringify({ event: "closed" }) +
            "\n",
        ),
      );
    },
  });
  const driver = gnome({ spawn: fake.spawn });
  const ended = [];
  driver.portal.ended = (message) => ended.push(message);
  await assert.rejects(driver.open(), /declined/);
  assert.deepEqual(ended, ["Screen sharing was declined."]);
});

test("setup explains the GNOME and KDE permissions", () => {
  const state = (has, desktop = true) =>
    permissions("linux", {}, false, {}, () => has, desktop);
  assert.equal(state(true).input, "test");
  assert.match(state(true).detail, /Allow Remote Interaction/);
  assert.equal(state(false).input, "help");
  const kde = state(true, "kde");
  assert.equal(kde.input, "test");
  assert.equal(kde.screen, "test");
  assert.match(kde.detail, /allow remote control in the KDE dialog/);
  assert.match(kde.screenDetail, /KDE permission/);
  assert.equal(state(false, "kde").input, "help");
  assert.match(
    permissions("linux", {}, false, { WAYLAND_DISPLAY: "w" }, () => true, false)
      .detail,
    /GNOME, KDE Plasma, Hyprland/,
  );
});

// These rules decide when Opensky hands control back.
test("tell the person's input apart from our own", (t) => {
  const code = `
import importlib.util, sys
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("portal", sys.argv[1])
portal = importlib.util.module_from_spec(spec)
spec.loader.exec_module(portal)

def run(events, until=2.0):
    """Poll every 40 ms. Return when the person was first noticed."""
    a = portal.Activity()
    latest, now, queue = 0.0, 1.0, sorted(events)
    while now < until:
        while queue and queue[0][0] <= now:
            at, kind = queue.pop(0)
            if kind in ("settle", "reviewed"):
                a.settle(at, 0 if kind == "reviewed" else 0.3)
                continue
            if kind == "frame":
                a.pointer(at)
                continue
            latest = at
            if kind == "ours":
                a.sent = at
        a.update(now, now - latest)
        if a.active(now):
            return now
        now += 0.04
    return None

assert run([]) is None
assert run([(1.1, "ours"), (1.2, "ours")]) is None
assert 1.2 < run([(1.2, "key")]) < 1.4
assert 1.3 < run([(1.1, "ours"), (1.3, "key")]) < 1.5
assert run([(1.2, "mouse"), (1.23, "frame")]) is None
assert run([(1.1, "settle"), (1.15, "key")]) is None
assert run([(1.09, "key"), (1.1, "reviewed")]) is None
assert 1.15 < run([(1.1, "reviewed"), (1.15, "key")]) < 1.35
assert portal.layout_keys("us")["A"] == (65, 30)
assert "A" not in portal.layout_keys("ir") and "س" in portal.layout_keys("ir")
`;
  const file = path.join(__dirname, "../app/gnome-portal.py");
  const ready = spawnSync("/usr/bin/python3", [
    "-c",
    'import gi; gi.require_version("Gst", "1.0"); gi.require_version("GstVideo", "1.0"); from gi.repository import GstVideo; import ctypes; ctypes.CDLL("libxkbcommon.so.0")',
  ]);
  if (ready.status !== 0) return t.skip("needs PyGObject and GStreamer");
  const result = spawnSync("/usr/bin/python3", ["-c", code, file]);
  assert.equal(result.status, 0, String(result.stderr));
});

test("KDE sessions name KDE, pass the desktop to the helper and end clearly", async () => {
  const fake = helper({});
  const driver = gnome({ spawn: fake.spawn, desktop: "kde" });
  assert(driver.gnome && driver.kde);
  assert.equal(driver.desktop, "kde");
  const ended = [];
  driver.portal.ended = (message) => ended.push(message);
  await driver.open();
  assert.equal(fake.started[0].options.env.OPENSKY_PORTAL_DESKTOP, "kde");
  fake.started[0].child.say({ event: "closed" });
  assert.deepEqual(ended, ["KDE screen sharing ended."]);
  await assert.rejects(driver.cursor(), /KDE screen sharing ended/);
});

test("a helper that never becomes ready times out and can be retried", async () => {
  let boots = 0;
  const fake = helper({
    boot(child) {
      if (++boots > 1) queueMicrotask(() => child.say({ event: "ready" }));
    },
  });
  const driver = gnome({
    spawn: fake.spawn,
    desktop: "kde",
    readyTimeout: 20,
    startTimeout: 20,
  });
  await assert.rejects(driver.open(), /Timed out waiting for the KDE/);
  assert.equal(fake.started[0].child.killed, "SIGTERM");
  await driver.open();
  assert(driver.ready());
  assert.equal(fake.started.length, 2);
  driver.close();
});

test("a dialog left unanswered times out, withdraws and can be retried", async () => {
  let starts = 0;
  const fake = helper({
    start({ id }, child) {
      if (++starts > 1)
        child.say({ id, monitor: { x: 0, y: 0, width: 800, height: 600 } });
      // The first dialog is never answered.
    },
  });
  const driver = gnome({
    spawn: fake.spawn,
    desktop: "kde",
    readyTimeout: 1000,
    startTimeout: 20,
  });
  await assert.rejects(
    driver.open(),
    /Timed out waiting for KDE screen sharing approval/,
  );
  assert(fake.started[0].child.ended, "the dialog is withdrawn");
  assert(!driver.ready());
  await driver.open();
  assert(driver.ready());
  assert.equal(fake.started.length, 2);
  driver.close();
});

test("a see-only KDE session can look but input says why it cannot act", async () => {
  const pixels = Buffer.alloc(8);
  const fake = helper({
    start({ id }, child) {
      child.say({
        id,
        monitor: {
          positioned: false,
          x: 0,
          y: 0,
          width: 800,
          height: 600,
          devices: 0,
        },
      });
    },
    frame({ id }, child) {
      child.say({ id, width: 2, height: 1, bytes: 8 }, pixels);
    },
    pointer({ id }, child) {
      child.say({ id, x: 0, y: 0, active: false });
    },
  });
  const driver = gnome({ spawn: fake.spawn, desktop: "kde" });
  await driver.open();
  assert.equal((await driver.monitor()).devices, 0);
  assert.deepEqual((await driver.screenshot()).image, pixels);
  assert.deepEqual(await driver.cursor(), { x: 0, y: 0 });
  assert.equal(driver.typing(), false);
  for (const act of [
    () => driver.move({ x: 1, y: 1 }),
    () => driver.click({ x: 1, y: 1 }, "left", 1),
    () => driver.scroll(100),
    () => driver.press(["enter"]),
    () => driver.type("hello"),
    () => driver.paste(),
    () => driver.typable("hello"),
  ])
    await assert.rejects(act(), /Remote interaction not allowed in the KDE/);
  driver.close();
});

// The KDE fallbacks inside the Python helper, with a mocked gi so no desktop
// session is needed.
test("the helper survives KDE: no GNOME schema, no idle monitor, no cursor metadata", (t) => {
  const code = `
import os, runpy, sys
from pathlib import Path
from unittest.mock import Mock, patch
os.environ["OPENSKY_PORTAL_DESKTOP"] = "kde"
os.environ["XKB_DEFAULT_LAYOUT"] = "us"
gi = Mock()
with patch.dict("sys.modules", {"gi": gi, "gi.repository": gi.repository}):
    portal = runpy.run_path(str(Path(sys.argv[1])))
assert portal["DESKTOP"] == "kde" and portal["LABEL"] == "KDE"

# No org.gnome.desktop.input-sources schema: never construct the settings.
portal["Gio"].SettingsSchemaSource.get_default.return_value.lookup.return_value = None
portal["Gio"].Settings.new.reset_mock()
keyboard = portal["Keyboard"]()
assert keyboard.settings is None
portal["Gio"].Settings.new.assert_not_called()
assert keyboard.text("a") is not None

def desktop(**attrs):
    d = object.__new__(portal["Desktop"])
    d.desktop, d.label = "kde", "KDE"
    d.stopping = False
    d.cursor = d.target = None
    d.cursor_metadata = False
    d.origin, d.size, d.node = (0, 0), (800, 600), 1
    d.observed = d.requested = 0
    d.activity = portal["Activity"]()
    d.notify = Mock()
    for name, value in attrs.items():
        setattr(d, name, value)
    return d

# No Mutter idle monitor: polling stops instead of crashing.
d = desktop(bus=Mock())
d.bus.call_sync.side_effect = RuntimeError("ServiceUnknown")
assert d.poll() is False

# See-only start: streams without devices still start, input refuses.
d = desktop(session=None, pipeline=None, sample=None)
d.bus = Mock()
d.bus.signal_subscribe = Mock()
steps = []
d.request = lambda *args: steps.append(args)
d.play = Mock()
d.first_frame = lambda deadline, done, fail: done()
done, fail = Mock(), Mock()
portal["GLib"].timeout_add.reset_mock()
d.start(None, done, fail)
steps.pop()[5]({"session_handle": "/session"})
steps.pop()[5]({})
steps.pop()[5]({})
steps.pop()[5]({"devices": 0, "streams": [(42, {"size": (800, 600)})]})
monitor = done.call_args.args[0]["monitor"]
assert monitor["devices"] == 0 and monitor["positioned"] is False
assert portal["GLib"].timeout_add.call_count == 0, "no idle polling on KDE"
for act in (
    lambda: d.move({"x": 1, "y": 1}),
    lambda: d.click({"x": 1, "y": 1, "button": "left", "count": 1}),
    lambda: d.scroll({"steps": 1}),
    lambda: d.press({"keys": [0xFF0D]}),
    lambda: d.type({"text": "hi"}),
    lambda: d.paste({}),
):
    try:
        act()
        raise AssertionError("see-only input went through")
    except RuntimeError as error:
        assert "Remote interaction not allowed in the KDE dialog" in str(error)
assert d.typable({"text": "hi"}) == {"typable": False}
assert d.pointer({}) == {"x": 0, "y": 0, "active": False}

# No streams at all is a clear error naming KDE.
d = desktop()
d.bus = Mock(); d.bus.signal_subscribe = Mock()
steps = []
d.request = lambda *args: steps.append(args)
d.start(None, Mock(), Mock())
steps.pop()[5]({"session_handle": "/session"})
steps.pop()[5]({})
steps.pop()[5]({})
try:
    steps.pop()[5]({"devices": 3, "streams": []})
    raise AssertionError("empty streams started")
except RuntimeError as error:
    assert "KDE dialog" in str(error)

# Cursor modes: metadata if offered, else embedded, else hidden.
d = desktop(bus=Mock())
for available, expected in ((4, 4), (2, 2), (1, 1), (0, 0)):
    d.bus.call_sync.return_value.unpack.return_value = (available,)
    assert d.cursor_mode() == expected, available
d.bus.call_sync.side_effect = RuntimeError("no properties")
assert d.cursor_mode() == 4

# No cursor metadata: a move is accepted after a short wait, the pointer
# reports the target as inactive, and the planned click goes through.
d = desktop(devices=3)
now = [100.0]
done, fail = Mock(), Mock()
with patch("time.monotonic", side_effect=lambda: now[0]):
    d.after_move({"x": 320, "y": 100}, done, fail)
    check = portal["GLib"].timeout_add.call_args.args[1]
    assert check() is True and not done.called
    now[0] += 0.13
    assert check() is False and done.called and not fail.called
    assert d.pointer({}) == {"x": 320, "y": 100, "active": False}
    d.notify.reset_mock()
    d.click({"x": 320, "y": 100, "button": "left", "count": 1})
    assert d.notify.call_count == 2
    # A click somewhere Opensky never moved to is still refused.
    try:
        d.click({"x": 1, "y": 1, "button": "left", "count": 1})
        raise AssertionError("unplanned click went through")
    except RuntimeError:
        pass
print("kde helper ok")
`;
  const file = path.join(__dirname, "../app/gnome-portal.py");
  const result = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    ["-c", code, file],
    { timeout: 10000 },
  );
  if (result.error?.code === "ENOENT") return t.skip("Python 3 is unavailable");
  assert.equal(result.status, 0, String(result.stderr));
});

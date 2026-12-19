# Linux and Omarchy

The Linux x64 downloads support **X11** and **Omarchy with Hyprland** on one active display. On Wayland, you can use the desktop portal on [GNOME](#gnome-on-wayland) or [KDE Plasma, including Kubuntu](#kde-plasma-on-wayland) (KDE support is in Opensky+ 0.9.5 and later), or try a limited local mode on [niri and Sway](#niri-and-sway). Run it as your regular user. **KDE Wallet is optional** — see [KDE Plasma on Wayland](#kde-plasma-on-wayland) for the wallet-free ways to use an API key.

## 1. Install the desktop tools

**On Omarchy**, check the [wlrctl AUR package](https://aur.archlinux.org/packages/wlrctl) before installing it. You may already have some of these tools.

```sh
sudo pacman -S --needed grim wtype xorg-xwayland
yay -S --needed wlrctl
```

**On X11**, install `xdotool` instead.

**On GNOME with Wayland**, install the portal dependencies if your Ubuntu installation lacks them.

```sh
sudo apt install python3-gi gir1.2-gst-plugins-base-1.0 gstreamer1.0-pipewire
```

**On KDE Plasma with Wayland (Kubuntu)**, install the same portal dependencies plus KDE’s portal backend if your installation lacks them.

```sh
sudo apt install python3-gi gir1.2-gst-plugins-base-1.0 gstreamer1.0-pipewire xdg-desktop-portal-kde
```

For the tray icon, your desktop needs a status notifier host. Saving an API key uses Secret Service or KWallet **only if you want it saved** — a wallet is never required. With the wallet locked or absent, the key is held in memory for that session only and never written to disk as plain text: paste it again each launch, set the provider’s environment variable before launching (for Kilo, `KILO_API_KEY`), or unlock the wallet and save the key again to keep it.

## 2. Install Opensky

Download the Linux x64 `.deb` (recommended on Ubuntu/Kubuntu), AppImage or tar.gz archive and `SHA256SUMS` from [Opensky+ releases](https://github.com/papabrosio/opensky-plus/releases). From your downloads folder, verify the file you downloaded.

```sh
sha256sum --check --ignore-missing SHA256SUMS
```

Check that the exact filename you downloaded shows `OK`. Choose one installation method below.

### .deb on Ubuntu/Kubuntu (recommended, no FUSE)

The `.deb` installs like any other Ubuntu package — no FUSE, no executable bit, and it appears in your app menu as **Opensky**. From the folder you downloaded it to:

```sh
sudo apt install ./Opensky-0.9.6-linux-x64.deb
opensky
```

`apt` pulls in the desktop-portal helpers it recommends. Updates are manual for the `.deb`: download the new `.deb` from the releases page and run the same `apt install` command again (your keys and settings stay). To remove it: `sudo apt remove opensky-plus`.

### AppImage with in-app updates

Keep the AppImage in a writable directory. Run these commands from that directory.

```sh
chmod +x Opensky-0.9.6-linux-x64.AppImage
./Opensky-0.9.6-linux-x64.AppImage
```

**“Cannot mount AppImage, please check your FUSE setup”** means your system has no FUSE 2 library — stock Ubuntu/Kubuntu 24.04 and later don’t ship it. Either install it once (`sudo apt install libfuse2t64`), use the `.deb` above instead (recommended on Ubuntu/Kubuntu), or run without mounting: `./Opensky-0.9.6-linux-x64.AppImage --appimage-extract-and-run`.

The AppImage keeps itself up to date if it’s in a folder you can write to. Once a day, it gets new versions from GitHub and installs them when you quit. A message tells you before the first check. You can turn it off under **Settings → More → Updates**, or choose **Check for updates** there or in the tray. For the Omarchy bindings below, use the full path to the AppImage in place of `opensky`.

### tar.gz with manual updates

If your distribution can’t run AppImages, unpack the archive and link the executable. For each update, download the new archive and repeat the verification step. If `~/.local/bin/opensky` already exists, check where it points before updating it.

```sh
mkdir -p ~/.local/opt ~/.local/bin
tar -xzf Opensky-0.9.6-linux-x64.tar.gz -C ~/.local/opt
ln -s ~/.local/opt/Opensky-0.9.6-linux-x64/opensky ~/.local/bin/opensky
~/.local/bin/opensky
```

Keep the executable and its resources together. Add `~/.local/bin` to your desktop session’s `PATH` if needed. To build from source, run `npm ci && npm run dist:linux` in the repository.

## 3. Set up shortcuts on Omarchy

Hyprland can intercept Ctrl + Space and Esc. Run `omarchy menu keybindings --print` to check for conflicts, then copy the [Opensky shortcuts and window rules](../packaging/omarchy/opensky.lua) into `~/.config/hypr/bindings.lua`. These rules use Omarchy’s Lua configuration and keep the bar floating.

| Shortcut | Terminal command | What it does |
| --- | --- | --- |
| Super + Alt + O | `opensky` | Open Opensky or bring the bar back. |
| Super + Alt + Esc | `opensky --stop` | End the session and hide the bar. |

If Opensky is outside your `PATH`, use the absolute path in both bindings. Try the stop shortcut before asking a model to control your desktop.

## GNOME on Wayland

Open the AppImage or run `opensky` from the extracted archive. Install the portal dependencies listed above first.

Opensky asks GNOME for permission through the desktop portal. It doesn’t need root, a shell extension or access to raw input devices.

1. When setup reaches **Let Opensky help on screen**, press **Choose a screen**. Later, use **Settings → Access → Test everything** or run a command.
2. In GNOME’s dialog, choose a display and turn on **Allow Remote Interaction**. Keep **Remember This Selection** checked to skip the dialog next time.
3. Click **Share**. GNOME shows an orange indicator in the top bar while Opensky can see and control your desktop. Click it to stop sharing. Stop in Opensky ends sharing too, and so does finishing the permission check. Otherwise it ends after 90 seconds without a command. GNOME keeps the indicator up for at least 5 seconds, even if sharing ended sooner.

**Set a shortcut.** GNOME doesn’t let Opensky register Ctrl + Space. In GNOME **Settings → Keyboard → View and Customize Shortcuts → Custom Shortcuts**, add one that runs `opensky`, and another that runs `opensky --stop`. Use the full path if it isn’t in your `PATH`.

**Take back control.** Move the mouse, click or press any key while Opensky works.

Opensky waits for GNOME to confirm the pointer position before clicking. Recording requires an exact match between the selected display and the source Electron offers. If the match is missing or ambiguous, recording stops.

**Typing in other languages.** GNOME can only press keys on your active keyboard layout. For other characters, Opensky pastes the text and then puts your clipboard back. If you copy something in the meantime, it keeps your new copy. If it can’t save what’s on the clipboard first, it doesn’t paste.

**If Electron reports a sandbox error**, keep the sandbox enabled. Ask your system administrator to check the sandbox policy for your installation.

## KDE Plasma on Wayland

Opensky+ 0.9.6 and later support KDE Plasma on Wayland, including Kubuntu, through KDE’s desktop portal (`xdg-desktop-portal-kde`). It doesn’t need root, a shell extension or access to raw input devices. Download the Opensky+ Linux AppImage from the [Opensky+ releases](https://github.com/papabrosio/opensky-plus/releases) and install the KDE portal dependencies in step 1 first.

1. Open the AppImage (make it executable first) or run `opensky` from the extracted archive.
2. When setup reaches **Let Opensky help on screen**, press **Choose a screen**. Later, use **Settings → Access → Test everything** or run a command.
3. In KDE’s dialog, pick the screen to share and allow **remote interaction** (control) so Opensky can click and type. If KDE offers to remember the choice, keeping it means you won’t be asked every time.
4. Press **Share** or **Allow**. If something goes wrong, setup shows the actual error on the access screen — press **Choose a screen again** to retry, or **Not now** to carry on and turn it on later.

**See-only is possible.** If you share the screen without allowing remote interaction, Opensky can see your screen, explain and point, but it can’t click or type. Share again later and allow remote interaction when you want it to act.

**KDE Wallet is optional.** You do not need to create or unlock a wallet to use Opensky+. With the wallet locked, your API key is held in memory for that session only, is never written to disk, and is never saved as plain text. Choose whichever suits you:

- paste the key again each launch (session only), or
- set the provider’s environment variable before launching — for Kilo, `KILO_API_KEY=… ./Opensky-0.9.6-linux-x64.AppImage`, or
- unlock KDE Wallet and save the key again, if you want Opensky+ to keep it between launches.

**AppImage desktop file.** To launch Opensky+ from KDE’s application launcher or pin it to the taskbar, save a desktop file as in [step 4](#4-open-opensky-from-a-launcher), with `Exec` pointing at the full path to your AppImage. Keep the AppImage in a folder you can write to so it can update itself, and update the `Exec` path if you move or rename it. KDE may ask you to trust or allow launching a new desktop file the first time — that prompt is about the launcher entry, not screen sharing.

### KDE troubleshooting

- **The KDE dialog doesn’t appear.** Check you are in a Plasma Wayland session (not X11), that `xdg-desktop-portal-kde` and the step 1 dependencies are installed, and that no earlier sharing dialog is waiting behind another window. Quit Opensky+, relaunch it, and press **Choose a screen again** on the access screen. If it still doesn’t appear, the error shown on that screen is the one to report.
- **Opensky can see but can’t click or type.** Remote interaction was left off in KDE’s dialog, so sharing is see-only. Share again and allow remote interaction/control, then press **Share** or **Allow**.
- **KDE asks every time.** That is KDE’s permission choice, not an Opensky+ setting. If the dialog offers a remember option, keep it checked; Opensky+ stores the restore token KDE gives it so the dialog can be skipped next time. If KDE never offers to remember, or you declined earlier, expect the dialog on each new sharing session.
- **It says the key store or wallet is locked.** That only affects saving the key, not using it. Paste the key to use it for this session, set `KILO_API_KEY` (or your provider’s variable) before launching, or unlock the wallet and save again — see above. Never work around it by saving the key in a plain-text file for Opensky+; it won’t read one.
- **The AppImage won’t start from the launcher.** Run it from a terminal once to see the error, check the file is executable (`chmod +x`), and check the desktop file’s `Exec` path still points at the AppImage. Keep the sandbox enabled; don’t add `--no-sandbox` to fix a launch failure.

## niri and Sway

This experimental mode accepts `scroll`, `screenshot`, `open` and `label` in the bar on **one active display**. It skips connection setup, automatic listening and model requests. Quit any running copy of Opensky first.

Use the full path to the AppImage in place of `opensky` if you installed that version. Check that `XDG_CURRENT_DESKTOP` includes `niri` or `sway` and that `niri msg` or `swaymsg` works in the current session. Install `wlrctl` for scrolling and `grim` and `wl-clipboard` for screenshots.

```sh
OPENSKY_WAYLAND_LOCAL=1 opensky --ozone-platform=wayland
```

1. From the tray, choose **Ask Opensky**. Try `label Hello` or `open calculator`. Esc hides the focused bar. Use **Stop** in the tray or run `opensky --ozone-platform=wayland --stop`. Global Esc is unavailable.
2. Focus a scrollable page and summon the bar again from the tray or a compositor shortcut bound to the launch command. Type `scroll down` and place the pointer on the visible part of the page outside the bar before pressing Enter. Opensky waits for focus to return to the original window. **Scrolling goes to the pointer**, which can be over a different window.
3. Hide private content before trying `screenshot`. It copies the whole display to the clipboard without a portal prompt. Clipboard history may keep the image. At fractional scales, the image from `grim` can differ from the display mode by a pixel.

Opensky exits if you request this mode without an identifiable niri or Sway Wayland session. Check `WAYLAND_DISPLAY`, the compositor socket and any stale Hyprland environment variables. Quit and relaunch without `OPENSKY_WAYLAND_LOCAL` to return to normal setup.

Keyboard commands including `type` and `press` are disabled because a focus change could send a key to another window. The helpers cannot verify the global pointer position or detect all physical input. Clicks, pointer movement, recording and numbered controls are unavailable.

## 4. Open Opensky from a launcher

In a regular session, **Settings → Open at login** is optional. It writes `~/.config/autostart/opensky.desktop`, or uses `$XDG_CONFIG_HOME` if you set it. The entry runs the AppImage when Opensky is an AppImage, otherwise the installed executable, and adds `--login`. A login start waits in the tray without the bar, microphone or screen sharing. Press the shortcut or choose **Ask Opensky** to begin. Turning the setting off removes the file.

Each entry Opensky writes carries `X-Opensky-Managed=true`. Opensky only changes or removes a regular file with that marker. A file you or another program created, and any symlink at that path, is left alone: Opensky reports the setting as off and asks you to move the file before it will write its own. An entry you disabled with `Hidden=true` or `X-GNOME-Autostart-enabled=false` counts as off, and turning the setting off removes it.

If the entry cannot be read, for example because something that is not a folder sits at `~/.config/autostart`, Settings still opens. The toggle is disabled and shows the path to fix, and turning the setting on or off never replaces what is in the way.

**Quit Opensky** from the tray ends the process, so the shortcut stops working until the next login. An `autostart` entry starts it again at login; the Omarchy binding below starts it at any time.

For a desktop launcher that works while Opensky is closed, save `~/.local/share/applications/opensky.desktop` and point `Exec` at your AppImage or `opensky` binary:

```ini
[Desktop Entry]
Type=Application
Name=Opensky
Comment=Control your desktop by voice or text
Exec=/home/you/Applications/Opensky-0.9.6-linux-x64.AppImage
Icon=opensky
Terminal=false
```

Most desktops then list **Opensky** in their launcher and let you pin it. With the Omarchy bindings from step 3, **Super + Alt + O** already runs `opensky`, which launches it when it isn’t running and shows the bar when it is.

The experimental niri and Sway mode skips login settings. If you use that mode, disable regular autostart first and bind the command [above](#niri-and-sway) in your compositor. A second launch in a different mode will leave the running session alone.

## 5. Check your setup

For niri or Sway, use the four commands [above](#niri-and-sway). On other supported desktops, close private windows and open a blank document. Try these commands in the Opensky bar.

| Type in the bar | What to check |
| --- | --- |
| `label Hello` | A temporary label appears on the desktop. |
| `screenshot` | Paste the captured image into a local image editor. |
| `type Hello` | The word “Hello” appears in the document when focus returns. |
| `scroll down` | Point at a scrollable page and check that it moves. |

If you use display scaling, check that the pointer lands where you expect. **Stop if a click is off target.** On Linux, Opensky can detect pointer movement during a task but can’t reliably detect when you start typing.

## If something doesn’t work

- **The bar or pointer is misplaced.** The bar uses XWayland for positioning. On Hyprland, Opensky reads the display size and cursor position with `hyprctl` and moves the pointer with the Lua dispatcher. See [Omarchy bindings](https://github.com/basecamp/omarchy/blob/master/config/hypr/bindings.lua) and [Hyprland dispatchers](https://wiki.hypr.land/configuring/core/dispatchers/).
- **Typing, clicking or capture fails.** On Hyprland, `wtype` sends keystrokes, `wlrctl` handles clicks and scrolling, and `grim` captures screenshots. Screen recording uses Electron and may require desktop portal support.
- **An app won’t open.** Check the [app mappings](../app/linux.js). For example, `open files` uses `xdg-open`, `open calculator` needs `gnome-calculator` and `open notes` needs Obsidian.

## If Opensky won't open

On Linux, Opensky writes a small startup log (version, desktop, relaunch and error lines only — never keys or screen content) to `~/.local/state/opensky/startup.log`. If the app exits without a window, check the last lines there first: `another instance is running` means an earlier copy is still open (quit it from the tray, or run `opensky --stop`), and a `relaunch` line with no `ready` after it points at the AppImage/FUSE problem above.

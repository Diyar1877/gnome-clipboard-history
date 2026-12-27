# Clipboard History for GNOME Shell

A Windows-style clipboard history popup for GNOME Shell. Press **Super+V**, pick an entry, and it's pasted straight into whatever you were typing in — no plugins, no daemons, just a small extension.

![GNOME Shell](https://img.shields.io/badge/GNOME%20Shell-50-blue)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

![Screenshot](docs/screenshot.png)

## Features

- **Super+V** opens a popup with your last 20 copied texts, newest first. The list shows 5 entries at a time and scrolls for the rest.
- Click an entry to copy it **and** auto-paste it into the window you were just working in.
- **Pin** entries with 🖈︎ to keep them: pinned entries aren't pushed out when the list grows past 20, and **Delete all** leaves them alone.
- Delete individual entries with the 🗑 button, or all unpinned ones with **Delete all**.
- Close the popup with **Esc**, the × button, or a click outside it.
- The popup opens next to your mouse cursor instead of always in the same spot on screen.
- No dependencies and no background service beyond the extension itself — just GJS and GNOME Shell APIs (`St`, `Clutter`, `Meta`, `GLib`, `Shell`).

## Requirements

- GNOME Shell 50.1 (tested on Ubuntu 26.04, Wayland).

## Installation

### Download

Available at [extensions.gnome.org](https://extensions.gnome.org/extension/10400/clipboard-history/).

### Manual (from source)

```bash
git clone https://github.com/Diyar1877/gnome-clipboard-history.git
ln -s "$(pwd)/gnome-clipboard-history" ~/.local/share/gnome-shell/extensions/clipboard-history@Diyar1877
glib-compile-schemas ~/.local/share/gnome-shell/extensions/clipboard-history@Diyar1877/schemas
```

Then log out and back in (GNOME Shell only picks up new extension code on relogin, not via `disable`/`enable`), and enable it:

```bash
gnome-extensions enable clipboard-history@Diyar1877
```

## Usage

1. Copy some text as usual (Ctrl+C, selection, whatever).
2. Press **Super+V** to open the history popup.
3. Click an entry to paste it into the field you were last using, click 🗑 to remove it from history, or click 🖈︎ to pin it so it stays.
4. Press **Super+V** again, press **Esc**, click ×, or click outside the popup to close it without pasting.

### Changing the keybinding

The shortcut is stored as a normal GSettings key, so it can be remapped like any other:

```bash
gsettings set org.gnome.shell.extensions.clipboard-history toggle-clipboard-history "['<Super>c']"
```

> **Note:** By default, `<Super>v` is bound to GNOME's notification tray. Free it up first by rebinding the tray shortcut, e.g.:
>
> ```bash
> gsettings set org.gnome.shell.keybindings toggle-message-tray "['<Super>m']"
> ```

## Known limitations

- History is kept in memory only and is cleared when the extension reloads (logout/login or GNOME Shell restart) — nothing is written to disk.
- No search/filter for long histories yet.

## Contributing

Issues and pull requests are welcome. This started as a learning project, so feedback on GNOME Shell / GJS best practices is especially appreciated.

## License

[MIT](LICENSE)

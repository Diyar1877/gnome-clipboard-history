import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const VISIBLE_ROWS = 5;
const HISTORY_LENGTH = 20;
const DEBOUNCE_MS = 100;

export default class ClipboardHistoryExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._history = [];
        this._lastText = '';
        this._suppressCount = 0;

        Main.wm.addKeybinding(
            'toggle-clipboard-history',
            this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.ALL,
            () => this._togglePopup(),
        );

        this._clipboard = St.Clipboard.get_default();

        // Event-driven clipboard monitoring.
        this._selection = Shell.Global.get().get_display().get_selection();
        this._selectionOwnerChangedId = this._selection.connect(
            'owner-changed',
            (_sel, type) => {
                if (type !== Meta.SelectionType.SELECTION_CLIPBOARD) return;
                this._scheduleClipboardRead();
            },
        );
    }

    _scheduleClipboardRead() {
        // Debounce: clipboard content may not be stable the instant the
        // owner-changed signal fires.
        if (this._debounceId) GLib.source_remove(this._debounceId);

        this._debounceId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            DEBOUNCE_MS,
            () => {
                this._debounceId = null;
                if (this._suppressCount > 0) return GLib.SOURCE_REMOVE;
                this._checkClipboard();
                return GLib.SOURCE_REMOVE;
            },
        );
    }

    _checkClipboard() {
        this._clipboard.get_text(
            St.ClipboardType.CLIPBOARD,
            (clipboard, text) => {
                if (!text || text === this._lastText) return;

                this._lastText = text;
                this._history.unshift({ text, pinned: false });
                if (this._history.length > HISTORY_LENGTH) {
                    // Push out the oldest unpinned entry. Pinned entries are kept;
                    // if everything else is pinned this drops the new entry itself.
                    const index = this._history.findLastIndex(
                        (entry) => !entry.pinned,
                    );
                    this._history.splice(index, 1);
                }
            },
        );
    }

    _togglePopup() {
        if (this._popup) this._closePopup();
        else this._openPopup();
    }

    _openPopup() {
        this._previousWindow = global.display.focus_window;

        this._popup = new St.BoxLayout({
            vertical: true,
            reactive: true,
            style_class: 'clipboard-history-popup',
        });

        const header = new St.BoxLayout({
            style_class: 'clipboard-history-header',
        });
        const title = new St.Label({
            text: 'Clipboard',
            x_expand: true,
            style_class: 'clipboard-history-title',
        });

        this._deleteAllButton = new St.Button({
            style_class: 'clipboard-history-delete-all',
            label: 'Delete all',
            reactive: true,
            track_hover: true,
            cursor_type: Clutter.CursorType.POINTER,
        });
        this._deleteAllButton.connect('clicked', () => this._deleteAll());

        const closeButton = new St.Button({
            style_class: 'clipboard-history-close',
            label: '×',
            reactive: true,
            track_hover: true,
            cursor_type: Clutter.CursorType.POINTER,
        });
        closeButton.connect('clicked', () => this._closePopup());
        header.add_child(title);
        header.add_child(this._deleteAllButton);
        header.add_child(closeButton);
        this._popup.add_child(header);

        this._entriesBox = new St.BoxLayout({ vertical: true });
        this._scrollView = new St.ScrollView({
            child: this._entriesBox,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
        });
        this._popup.add_child(this._scrollView);
        this._renderEntries();

        Main.layoutManager.addChrome(this._popup);
        this._updateListHeight();
        this._positionAtCursor();
        this._grabInput();
    }

    _grabInput() {
        // Route all input to the popup until it is closed.
        this._grab = Main.pushModal(this._popup, {
            actionMode: Shell.ActionMode.POPUP,
        });

        // Close on Escape.
        const keyController = new Clutter.KeyController();
        keyController.connect('key-press', () => {
            const [, symbol] = keyController.get_key();
            if (symbol === Clutter.KEY_Escape) {
                this._closePopup();
                return Clutter.EVENT_STOP;
            }

            return Clutter.EVENT_PROPAGATE;
        });
        this._popup.add_action_full(
            'close-on-escape',
            Clutter.EventPhase.CAPTURE,
            keyController,
        );

        // Close on clicks outside the popup.
        const clickGesture = new Clutter.ClickGesture({
            recognize_on_press: true,
        });
        clickGesture.connect('may-recognize', () => {
            const event = clickGesture.get_point_event(0);
            const targetActor = global.stage.get_event_actor(event);
            return !targetActor || !this._popup.contains(targetActor);
        });
        clickGesture.connect('recognize', () => this._closePopup());
        this._popup.add_action_full(
            'close-on-click-outside',
            Clutter.EventPhase.CAPTURE,
            clickGesture,
        );

        // Close as soon as the popup loses key focus.
        this._keyFocusId = global.stage.connect('notify::key-focus', () => {
            if (!this._popup) return;

            const focus = global.stage.get_key_focus();
            if (!focus || !this._popup.contains(focus)) this._closePopup();
        });
    }

    _renderEntries() {
        this._entriesBox.destroy_all_children();
        this._deleteAllButton.sensitive = this._history.some(
            (entry) => !entry.pinned,
        );

        if (this._history.length === 0) {
            this._entriesBox.add_child(
                new St.Label({
                    text: '(empty)',
                    style_class: 'clipboard-history-item',
                }),
            );
            this._updateListHeight();
            return;
        }

        for (const entry of this._history) {
            const row = new St.BoxLayout({
                style_class: 'clipboard-history-row',
            });

            const button = new St.Button({
                style_class: 'clipboard-history-item',
                label:
                    entry.text.length > 60
                        ? `${entry.text.slice(0, 60)}…`
                        : entry.text,
                x_expand: true,
                reactive: true,
                track_hover: true,
                cursor_type: Clutter.CursorType.POINTER,
            });
            const textActor = button.get_child();
            textActor.x_expand = true;
            textActor.x_align = Clutter.ActorAlign.FILL;
            button.connect('clicked', () => this._selectEntry(entry));

            const pinButton = new St.Button({
                style_class: 'clipboard-history-pin',
                label: '🖈︎',
                toggle_mode: true,
                checked: entry.pinned,
                reactive: true,
                track_hover: true,
                cursor_type: Clutter.CursorType.POINTER,
            });
            pinButton.connect('clicked', () =>
                this._togglePin(entry, pinButton),
            );

            const deleteButton = new St.Button({
                style_class: 'clipboard-history-delete',
                label: '🗑',
                reactive: true,
                track_hover: true,
                cursor_type: Clutter.CursorType.POINTER,
            });
            deleteButton.connect('clicked', () => this._deleteEntry(entry));

            row.add_child(button);
            row.add_child(pinButton);
            row.add_child(deleteButton);
            this._entriesBox.add_child(row);
        }

        this._updateListHeight();
    }

    _updateListHeight() {
        if (!this._popup || !this._popup.get_stage()) return;

        const rows = this._entriesBox.get_children();
        if (rows.length <= VISIBLE_ROWS) {
            this._scrollView.set_height(-1);
            return;
        }

        const [, rowHeight] = rows[0].get_preferred_height(-1);
        this._scrollView.set_height(rowHeight * VISIBLE_ROWS);
    }

    _togglePin(entry, pinButton) {
        entry.pinned = pinButton.checked;
        this._renderEntries();
    }

    _deleteEntry(entry) {
        const index = this._history.indexOf(entry);
        if (index !== -1) this._history.splice(index, 1);
        this._renderEntries();
    }

    _deleteAll() {
        // Pinned entries are kept, so we don't lose them by accident.
        this._history = this._history.filter((entry) => entry.pinned);
        this._renderEntries();
    }

    _positionAtCursor() {
        const monitor = Main.layoutManager.currentMonitor;

        const [, natWidth] = this._popup.get_preferred_width(-1);
        const [, natHeight] = this._popup.get_preferred_height(natWidth);

        const [pointerX, pointerY] = global.get_pointer();

        const x = Math.max(
            monitor.x,
            Math.min(pointerX + 12, monitor.x + monitor.width - natWidth),
        );
        const y = Math.max(
            monitor.y,
            Math.min(pointerY + 12, monitor.y + monitor.height - natHeight),
        );

        this._popup.set_position(x, y);
    }

    _selectEntry(entry) {
        if (this._history.includes(entry)) {
            // Suppress the owner-changed signal we are about to trigger
            // by writing to the clipboard ourselves.
            this._suppressCount++;
            this._clipboard.set_text(St.ClipboardType.CLIPBOARD, entry.text);
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
                this._suppressCount = Math.max(0, this._suppressCount - 1);
                return GLib.SOURCE_REMOVE;
            });
        }
        this._closePopup();

        if (this._pasteTimeoutId) GLib.source_remove(this._pasteTimeoutId);

        this._pasteTimeoutId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            100,
            () => {
                this._pasteTimeoutId = null;
                this._pasteText();
                return GLib.SOURCE_REMOVE;
            },
        );
    }

    _pasteText() {
        if (this._previousWindow)
            this._previousWindow.activate(global.get_current_time());

        if (!this._virtualKeyboard) {
            const seat = Clutter.get_default_backend().get_default_seat();
            this._virtualKeyboard = seat.create_virtual_device(
                Clutter.InputDeviceType.KEYBOARD_DEVICE,
            );
        }

        const now = GLib.get_monotonic_time();
        this._virtualKeyboard.notify_keyval(
            now,
            Clutter.KEY_Control_L,
            Clutter.KeyState.PRESSED,
        );
        this._virtualKeyboard.notify_keyval(
            now,
            Clutter.KEY_v,
            Clutter.KeyState.PRESSED,
        );
        this._virtualKeyboard.notify_keyval(
            now,
            Clutter.KEY_v,
            Clutter.KeyState.RELEASED,
        );
        this._virtualKeyboard.notify_keyval(
            now,
            Clutter.KEY_Control_L,
            Clutter.KeyState.RELEASED,
        );
    }

    _closePopup() {
        if (!this._popup) return;

        if (this._keyFocusId) {
            global.stage.disconnect(this._keyFocusId);
            this._keyFocusId = null;
        }

        const grab = this._grab;
        const popup = this._popup;
        this._grab = null;
        this._popup = null;
        this._entriesBox = null;
        this._scrollView = null;
        this._deleteAllButton = null;

        if (grab) Main.popModal(grab);

        Main.layoutManager.removeChrome(popup);
        popup.destroy();
    }

    disable() {
        this._closePopup();

        if (this._selectionOwnerChangedId) {
            this._selection.disconnect(this._selectionOwnerChangedId);
            this._selectionOwnerChangedId = null;
        }
        this._selection = null;

        if (this._debounceId) {
            GLib.source_remove(this._debounceId);
            this._debounceId = null;
        }
        if (this._pasteTimeoutId) {
            GLib.source_remove(this._pasteTimeoutId);
            this._pasteTimeoutId = null;
        }

        Main.wm.removeKeybinding('toggle-clipboard-history');

        this._settings = null;
        this._history = null;
        this._clipboard = null;
        this._virtualKeyboard = null;
        this._previousWindow = null;
        this._suppressCount = 0;
    }
}

#!/usr/bin/env python3
"""Oriko's Personal Gym as a desktop app: starts the local server and shows the site in its own window.

The server runs only while the window is open. If something already serves the site on the port
(for example `npm start` in a terminal), the window uses it and leaves it running on exit.
"""
import json
import os
import shutil
import signal
import subprocess
import sys
import urllib.request

import gi
gi.require_version('Gdk', '3.0')
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gdk, Gio, GLib, Gtk, WebKit2  # noqa: E402

APP_ID = 'local.oriko.gym'
ROOT = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
PORT = int(os.environ.get('PORT', '4747'))
URL = f'http://localhost:{PORT}/'
DATA = os.path.join(GLib.get_user_data_dir(), 'oriko-gym')
STATE = os.path.join(GLib.get_user_state_dir(), 'oriko-gym')
LOG = os.path.join(STATE, 'server.log')
ZOOM = os.path.join(DATA, 'zoom')


def site_alive():
    try:
        with urllib.request.urlopen(URL + 'api/home', timeout=1) as r:
            return 'roadmap' in json.load(r)
    except Exception:
        return False


class Gym(Gtk.Application):
    def __init__(self):
        super().__init__(application_id=APP_ID)
        self.server = None
        self.win = None
        self.closing = False

    # ---------- server ----------
    def start_server(self):
        if site_alive():
            return self.show_site()
        node = shutil.which('node')
        if not node:
            return self.show_error('Node.js is not installed. Install it with: sudo pacman -S nodejs')
        os.makedirs(STATE, exist_ok=True)
        log = open(LOG, 'w')
        self.server = subprocess.Popen([node, 'server.js'], cwd=ROOT, stdin=subprocess.DEVNULL,
                                       stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
                                       env={**os.environ, 'PORT': str(PORT)})
        waited = [0]

        def poll():
            if site_alive():
                self.show_site()
                return False
            waited[0] += 1
            if self.server.poll() is not None or waited[0] > 150:
                tail = open(LOG).read()[-2000:]
                self.show_error(f'The server did not start. Port {PORT} may be taken by another program.\n\n{tail}')
                return False
            return True
        GLib.timeout_add(100, poll)

    def stop_server(self):
        if self.server and self.server.poll() is None:
            self.server.terminate()
            try:
                self.server.wait(3)
            except subprocess.TimeoutExpired:
                self.server.kill()
        self.server = None

    # ---------- window ----------
    def do_activate(self):
        if self.win:
            return self.win.present()
        self.win = Gtk.ApplicationWindow(application=self, title="Oriko's Personal Gym")
        self.win.set_default_size(1400, 900)
        self.win.set_icon_name(APP_ID)
        os.makedirs(DATA, exist_ok=True)
        store = WebKit2.WebsiteDataManager(base_data_directory=os.path.join(DATA, 'web'),
                                           base_cache_directory=os.path.join(GLib.get_user_cache_dir(), 'oriko-gym'))
        ctx = WebKit2.WebContext.new_with_website_data_manager(store)
        self.web = WebKit2.WebView.new_with_context(ctx)
        s = self.web.get_settings()
        s.set_enable_developer_extras(True)
        s.set_javascript_can_access_clipboard(True)
        try:
            self.web.set_zoom_level(float(open(ZOOM).read()))
        except Exception:
            pass
        self.web.connect('decide-policy', self.on_policy)
        self.web.connect('notify::title', lambda w, _: self.win.set_title(w.get_title() or "Oriko's Personal Gym"))
        self.web.connect('close', lambda _w: GLib.timeout_add(400, self.quit_now))
        self.web.connect('web-process-terminated', lambda w, _r: w.reload())
        self.win.connect('delete-event', self.on_delete)
        self.win.connect('key-press-event', self.on_key)
        self.win.add(self.web)
        self.web.load_html('<body style="font:15px monospace;padding:24px;color:#888">Starting…</body>', None)
        self.win.show_all()
        GLib.idle_add(self.start_server)

    def show_site(self):
        self.web.load_uri(URL)

    def show_error(self, msg):
        esc = GLib.markup_escape_text(msg)
        self.web.load_html(f'<body style="font:14px monospace;padding:24px;white-space:pre-wrap">{esc}\n\nLog: {LOG}</body>', None)

    def on_policy(self, _web, decision, kind):
        # Links to other sites open in the normal browser, not in this window.
        if kind in (WebKit2.PolicyDecisionType.NAVIGATION_ACTION, WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION):
            uri = decision.get_navigation_action().get_request().get_uri()
            if not (uri.startswith(URL) or uri.startswith('about:') or uri.startswith('data:')):
                decision.ignore()
                if uri.startswith(('http://', 'https://')):
                    Gio.AppInfo.launch_default_for_uri(uri, None)
                return True
        return False

    def on_key(self, _w, ev):
        ctrl = ev.state & Gdk.ModifierType.CONTROL_MASK
        k = Gdk.keyval_name(ev.keyval)
        z = self.web.get_zoom_level()
        if ctrl and k in ('plus', 'equal', 'KP_Add'):
            self.set_zoom(z + 0.1)
        elif ctrl and k in ('minus', 'KP_Subtract'):
            self.set_zoom(z - 0.1)
        elif ctrl and k in ('0', 'KP_0'):
            self.set_zoom(1.0)
        elif k == 'F5' or (ctrl and k == 'r'):
            self.web.reload()
        elif ev.state & Gdk.ModifierType.MOD1_MASK and k == 'Left':
            self.web.go_back()
        elif ev.state & Gdk.ModifierType.MOD1_MASK and k == 'Right':
            self.web.go_forward()
        else:
            return False
        return True

    def set_zoom(self, z):
        z = round(min(3.0, max(0.5, z)), 2)
        self.web.set_zoom_level(z)
        with open(ZOOM, 'w') as f:
            f.write(str(z))

    def on_delete(self, *_):
        # Let the page save unsent notes and study time first, then quit.
        if not self.closing:
            self.closing = True
            self.web.try_close()
            GLib.timeout_add(3000, self.quit_now)
        return True

    def quit_now(self):
        self.stop_server()
        self.quit()
        return False


def main():
    GLib.set_prgname(APP_ID)
    GLib.set_application_name("Oriko's Personal Gym")
    app = Gym()
    for sig in (signal.SIGINT, signal.SIGTERM):
        GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, sig, app.quit_now)
    try:
        return app.run(sys.argv)
    finally:
        app.stop_server()


if __name__ == '__main__':
    sys.exit(main())

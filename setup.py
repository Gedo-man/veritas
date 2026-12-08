#!/usr/bin/env python3
"""Register Doubt Bot's native host for Chrome, Chromium and Edge on Linux or Windows.

    python setup.py                      # asks for the extension ID
    python setup.py --extension-id ID    # non-interactive
    python setup.py --uninstall          # remove the registration
"""
import argparse
import getpass
import json
import os
from pathlib import Path
import re
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
from backend import paths  # noqa: E402

HOST_NAME = 'com.doubtbot.backend'
# On Windows each browser finds native hosts through a per-user registry key.
WINDOWS_KEYS = {
    'chrome': rf'Software\Google\Chrome\NativeMessagingHosts\{HOST_NAME}',
    'chromium': rf'Software\Chromium\NativeMessagingHosts\{HOST_NAME}',
    'edge': rf'Software\Microsoft\Edge\NativeMessagingHosts\{HOST_NAME}',
}
# On Linux each browser reads manifests from its own config directory.
LINUX_DIRS = {'chrome': 'google-chrome', 'chromium': 'chromium', 'edge': 'microsoft-edge'}


def write_private(path, data, newline=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, 'w', newline=newline) as stream:
            stream.write(data)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def windows_launcher(python, host):
    """Chrome on Windows cannot start a .py file; it runs .bat hosts through cmd.exe."""
    return f'@echo off\r\n"{python}" -I "{host}" %*\r\n'


def register_windows(manifest):
    import winreg
    for browser, subkey in WINDOWS_KEYS.items():
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, subkey) as key:
            winreg.SetValueEx(key, '', 0, winreg.REG_SZ, str(manifest))
        print(f'  {browser}: HKCU\\{subkey}')


def windows_files():
    native = paths.config_dir() / 'native-host'
    return native / f'{HOST_NAME}.json', native / 'doubtbot-host.bat'


def linux_manifests(installed_only=True):
    """{browser: manifest path}; only installed browsers, or Chrome if none is found."""
    config = Path(os.environ.get('XDG_CONFIG_HOME', str(Path.home() / '.config')))
    paths = {b: config / d / 'NativeMessagingHosts' / f'{HOST_NAME}.json'
             for b, d in LINUX_DIRS.items()}
    if not installed_only:
        return paths
    found = {b: p for b, p in paths.items() if p.parent.parent.is_dir()}
    return found or {'chrome': paths['chrome']}


def uninstall(windows):
    if windows:
        import winreg
        for subkey in WINDOWS_KEYS.values():
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, subkey)
            except FileNotFoundError:
                pass
        files = windows_files()
    else:
        files = linux_manifests(installed_only=False).values()
    for path in files:
        path.unlink(missing_ok=True)
    print('Native host removed. The Gemini key, if any, was kept.')


def confirm_replace(manifest, payload):
    """True if the manifest may be written; keeps one backup of a foreign registration."""
    if not manifest.exists() or json.loads(manifest.read_text()) == payload:
        return True
    print(f'An existing native-host registration would be replaced: {manifest}')
    if input('Replace it? [y/N] ').strip().lower() != 'y':
        return False
    backup = manifest.with_suffix('.json.previous')
    if not backup.exists():
        write_private(backup, manifest.read_text())
    return True


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--extension-id', help='ID shown on the extensions page')
    parser.add_argument('--uninstall', action='store_true', help='remove the registration')
    args = parser.parse_args(argv)
    windows = sys.platform == 'win32'
    if not (windows or sys.platform.startswith('linux')) or sys.version_info < (3, 10):
        raise SystemExit('This release requires Linux or Windows and Python 3.10+.')
    if args.uninstall:
        return uninstall(windows)
    root = Path(__file__).resolve().parent
    host = root / 'backend' / 'native_host.py'
    if not host.is_file():
        raise SystemExit('Native host missing.')
    extension_id = args.extension_id
    if extension_id is None:
        print('Open chrome://extensions (edge://extensions in Edge), enable Developer mode,')
        print('click Load unpacked and select:')
        print(root / 'extension')
        extension_id = input('Paste the extension ID shown by the browser: ').strip()
    if not re.fullmatch('[a-p]{32}', extension_id):
        raise SystemExit('Invalid extension ID.')
    if windows:
        manifest, launcher = windows_files()
        targets = {'all': manifest}
    else:
        launcher = host
        targets = linux_manifests()
    payload = {'name': HOST_NAME, 'description': 'Doubt Bot native backend',
               'path': str(launcher), 'type': 'stdio',
               'allowed_origins': [f'chrome-extension://{extension_id}/']}
    targets = {b: m for b, m in targets.items() if confirm_replace(m, payload)}
    if not targets:
        raise SystemExit('No changes made.')
    if windows:
        # Pin the interpreter running setup.py; .bat needs CRLF line endings.
        write_private(launcher, windows_launcher(sys.executable, host), newline='')
    else:
        host.chmod(host.stat().st_mode | 0o100)
    print('Registered native host for:')
    for browser, manifest in targets.items():
        write_private(manifest, json.dumps(payload, indent=2) + '\n')
        if not windows:
            print(f'  {browser}: {manifest}')
    if windows:
        register_windows(manifest)
    store_key()
    print('Registered. Reload the extension, refresh a webpage, and test Mock.')


def store_key():
    """Keep an existing key (current or V0 location), else ask for one."""
    existing = [p for p in paths.key_candidates() if p.is_file()]
    if existing:
        existing[0].chmod(0o600)
        print(f'Existing Gemini key retained: {existing[0]}')
        return
    key = getpass.getpass('Gemini API key (Enter to use Mock only): ').strip()
    if key:
        # On Windows %APPDATA% is private to the user through its ACL; chmod is POSIX-only.
        key_path = paths.config_dir() / 'gemini.key'
        key_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        key_path.parent.chmod(0o700)
        write_private(key_path, key + '\n')


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Register Doubt Bot's native host for Google Chrome on Linux or Windows.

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

HOST_NAME = 'com.doubtbot.backend'
# Chrome on Windows finds native hosts through this per-user registry key.
WINDOWS_KEY = rf'Software\Google\Chrome\NativeMessagingHosts\{HOST_NAME}'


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
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, WINDOWS_KEY) as key:
        winreg.SetValueEx(key, '', 0, winreg.REG_SZ, str(manifest))


def native_files(windows):
    """(manifest, launcher or None) for this OS."""
    if windows:
        native = Path(os.environ['APPDATA']) / 'DoubtBot' / 'native-host'
        return native / f'{HOST_NAME}.json', native / 'doubtbot-host.bat'
    config = Path(os.environ.get('XDG_CONFIG_HOME', str(Path.home() / '.config')))
    return config / 'google-chrome' / 'NativeMessagingHosts' / f'{HOST_NAME}.json', None


def uninstall(windows):
    if windows:
        import winreg
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, WINDOWS_KEY)
        except FileNotFoundError:
            pass
    for path in native_files(windows):
        if path:
            path.unlink(missing_ok=True)
    print('Native host removed. The Gemini key, if any, was kept.')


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
        print('Open chrome://extensions, enable Developer mode, and Load unpacked:')
        print(root / 'extension')
        extension_id = input('Paste the extension ID shown by Chrome: ').strip()
    if not re.fullmatch('[a-p]{32}', extension_id):
        raise SystemExit('Invalid Chrome extension ID.')
    manifest, launcher = native_files(windows)
    launcher = launcher or host
    payload = {'name': HOST_NAME, 'description': 'Doubt Bot native backend',
               'path': str(launcher), 'type': 'stdio',
               'allowed_origins': [f'chrome-extension://{extension_id}/']}
    if manifest.exists() and json.loads(manifest.read_text()) != payload:
        print('An existing native-host registration would be replaced.')
        if input('Replace it? [y/N] ').strip().lower() != 'y':
            raise SystemExit('No changes made.')
        backup = manifest.with_suffix('.json.previous')
        if not backup.exists():
            write_private(backup, manifest.read_text())
    if windows:
        # Pin the interpreter running setup.py; .bat needs CRLF line endings.
        write_private(launcher, windows_launcher(sys.executable, host), newline='')
    else:
        host.chmod(host.stat().st_mode | 0o100)
    write_private(manifest, json.dumps(payload, indent=2) + '\n')
    if windows:
        register_windows(manifest)
    # Match the existing native host's credential location.
    key_path = Path.home() / '.config' / 'doubtbot' / 'gemini.key'
    if key_path.exists():
        key_path.chmod(0o600)
        print('Existing Gemini key retained.')
    else:
        key = getpass.getpass('Gemini API key (Enter to use Mock only): ').strip()
        if key:
            key_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            key_path.parent.chmod(0o700)
            write_private(key_path, key + '\n')
    print('Registered. Reload the extension, refresh a webpage, and test Mock.')


if __name__ == '__main__':
    main()

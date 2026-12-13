#!/usr/bin/env python3
"""Register veritas's native host for Chrome, Chromium and Edge on Linux or Windows.

    python setup.py                      # works out the extension ID itself
    python setup.py --extension-id ID    # use the ID shown on the extensions page
    python setup.py --uninstall          # remove the registration
"""
import argparse
import base64
import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parent))
from backend import paths  # noqa: E402

HOST_NAME = 'com.veritas.backend'
OLD_HOST_NAME = 'com.doubtbot.backend'   # before the rename; removed by setup and --uninstall
GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models'
# On Windows each browser finds native hosts through a per-user registry key.
WINDOWS_KEYS = {
    'chrome': r'Software\Google\Chrome\NativeMessagingHosts',
    'chromium': r'Software\Chromium\NativeMessagingHosts',
    'edge': r'Software\Microsoft\Edge\NativeMessagingHosts',
}
# On Linux each browser reads manifests from its own config directory.
LINUX_DIRS = {'chrome': 'google-chrome', 'chromium': 'chromium', 'edge': 'microsoft-edge'}
# Where each browser keeps its profiles on Windows, under %LOCALAPPDATA%.
WINDOWS_PROFILES = {'chrome': r'Google\Chrome\User Data', 'chromium': r'Chromium\User Data',
                    'edge': r'Microsoft\Edge\User Data'}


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
    for browser, parent in WINDOWS_KEYS.items():
        subkey = rf'{parent}\{HOST_NAME}'
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, subkey) as key:
            winreg.SetValueEx(key, '', 0, winreg.REG_SZ, str(manifest))
        print(f'  {browser}: HKCU\\{subkey}')


def windows_files():
    native = paths.config_dir() / 'native-host'
    return native / f'{HOST_NAME}.json', native / 'veritas-host.bat'


def linux_config():
    return Path(os.environ.get('XDG_CONFIG_HOME', str(Path.home() / '.config')))


def linux_manifests(installed_only=True, host_name=HOST_NAME):
    """{browser: manifest path}; only installed browsers, or Chrome if none is found."""
    config = linux_config()
    paths = {b: config / d / 'NativeMessagingHosts' / f'{host_name}.json'
             for b, d in LINUX_DIRS.items()}
    if not installed_only:
        return paths
    found = {b: p for b, p in paths.items() if p.parent.parent.is_dir()}
    return found or {'chrome': paths['chrome']}


def unregister(windows, host_name, files):
    """Remove one host name from every browser, and the given files."""
    if windows:
        import winreg
        for parent in WINDOWS_KEYS.values():
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, rf'{parent}\{host_name}')
            except FileNotFoundError:
                pass
    for path in files:
        path.unlink(missing_ok=True)


def remove_old_host(windows):
    """Remove the registration made under the old name, with its backups."""
    if windows:
        native = paths.old_config_dir() / 'native-host'
        manifests = [native / f'{OLD_HOST_NAME}.json']
        files = [native / 'doubtbot-host.bat']
    else:
        manifests = linux_manifests(installed_only=False, host_name=OLD_HOST_NAME).values()
        files = []
    files = [*files, *manifests, *(m.with_suffix('.json.previous') for m in manifests)]
    unregister(windows, OLD_HOST_NAME, files)
    if windows:
        remove_if_empty(native)
        remove_if_empty(native.parent)


def remove_if_empty(folder):
    try:
        folder.rmdir()
    except OSError:
        pass   # missing, or still holds other files


def move_old_key():
    """Bring the Gemini key over from a folder of the old name."""
    key = paths.config_dir() / 'gemini.key'
    old = next((p for p in paths.old_keys() if p.is_file()), None)
    if key.exists() or not old:
        return
    key.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    shutil.move(old, key)
    remove_if_empty(old.parent)
    print(f'Gemini key moved to {key}')


def uninstall(windows):
    files = windows_files() if windows else linux_manifests(installed_only=False).values()
    unregister(windows, HOST_NAME, files)
    remove_old_host(windows)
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


def get_extension_id(extension_dir, override=None, windows=False):
    """The ID the browser gives the unpacked extension, or the validated override."""
    if override is not None:
        extension_id = override.strip()
        if not re.fullmatch('[a-p]{32}', extension_id):
            raise SystemExit('Invalid extension ID.')
        return extension_id
    extension_dir = extension_dir.resolve()
    manifest = json.loads((extension_dir / 'manifest.json').read_text(encoding='utf-8'))
    if 'key' in manifest:
        # A fixed public key gives the same ID wherever the folder is.
        identity = base64.b64decode(manifest['key'], validate=True)
    elif windows:
        # Chromium hashes the folder path as it stores it: UTF-16 on Windows.
        identity = str(extension_dir).encode('utf-16-le')
    else:
        identity = os.fsencode(extension_dir)
    return id_from_bytes(identity)


def id_from_bytes(identity):
    digest = hashlib.sha256(identity).hexdigest()[:32]
    return digest.translate(str.maketrans('0123456789abcdef', 'abcdefghijklmnop'))


def profile_roots(windows):
    """Browser user-data folders that exist on this machine."""
    if 'CHROME_USER_DATA_DIR' in os.environ:
        roots = [Path(os.environ['CHROME_USER_DATA_DIR'])]
    elif windows:
        local = Path(os.environ.get('LOCALAPPDATA') or Path.home() / 'AppData' / 'Local')
        roots = [local / d for d in WINDOWS_PROFILES.values()]
    else:
        roots = [linux_config() / d for d in LINUX_DIRS.values()]
    return [r for r in roots if r.is_dir()]


def is_extension_installed(extension_id, windows):
    """Look for the extension in every profile of every installed browser."""
    for root in profile_roots(windows):
        for profile in root.iterdir():
            for filename in ('Preferences', 'Secure Preferences'):
                path = profile / filename
                if not path.is_file():
                    continue
                try:
                    data = json.loads(path.read_text(encoding='utf-8'))
                    if extension_id in data.get('extensions', {}).get('settings', {}):
                        print(f'veritas found in browser profile: {profile}')
                        return True
                except (OSError, ValueError, TypeError, AttributeError):
                    print(f'Could not inspect: {path}')
    return False


def open_quietly(command):
    subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def check_extension(extension_dir, extension_id, windows):
    """Make sure the extension is loaded; guide the user through it if it is not."""
    if is_extension_installed(extension_id, windows):
        print('Existing extension retained.')
        return
    print('\nveritas is not loaded in a browser yet.')
    print('1. Open chrome://extensions (edge://extensions in Edge).')
    print('2. Enable Developer mode and click Load unpacked.')
    print(f'3. Select: {extension_dir}')
    if not sys.stdin.isatty():
        print('Then reload the extension and test Mock.')
        return
    if windows:
        os.startfile(extension_dir)
    else:
        chrome = shutil.which('google-chrome') or shutil.which('google-chrome-stable')
        if chrome:
            open_quietly([chrome, 'chrome://extensions/'])
        if shutil.which('xdg-open'):
            open_quietly(['xdg-open', str(extension_dir)])
    input('\nPress Enter after loading the extension...')
    if not is_extension_installed(extension_id, windows):
        raise SystemExit('Extension not found. The native host is registered; '
                         'load the extension and rerun setup.py to check.')
    print('Extension detected.')


def validate_gemini_key(key):
    """('valid' | 'invalid' | 'unknown', message): does Google accept this key?"""
    if not key:
        return 'invalid', 'Empty API key.'
    if any(character.isspace() for character in key):
        return 'invalid', 'API key contains whitespace.'
    request = Request(GEMINI_URL, headers={'x-goog-api-key': key}, method='GET')
    try:
        with urlopen(request, timeout=15) as response:
            if response.status == 200:
                return 'valid', 'Gemini API key accepted.'
        return 'unknown', 'Unexpected API response.'
    except HTTPError as error:
        try:
            details = json.loads(error.read()).get('error', {})
            message = details.get('message', '').lower()
            reasons = {item.get('reason') for item in details.get('details', [])
                       if isinstance(item, dict)}
        except (ValueError, TypeError, AttributeError):
            message, reasons = '', set()
        if (error.code == 401 or reasons & {'API_KEY_INVALID', 'API_KEY_EXPIRED'}
                or 'api key not valid' in message or 'api key expired' in message
                or 'api key was reported as leaked' in message):
            return 'invalid', f'API key rejected (HTTP {error.code}).'
        if error.code == 403:
            return 'unknown', 'API access denied. Check permissions.'
        if error.code == 429:
            return 'unknown', 'Gemini API rate limit reached.'
        return 'unknown', f'Gemini API error: HTTP {error.code}.'
    except (URLError, TimeoutError):
        return 'unknown', 'Could not connect to Gemini API.'


def store_key():
    """Keep a working key (current or old location), else ask for a validated one."""
    existing = [p for p in paths.key_candidates() if p.is_file()]
    if existing:
        existing[0].chmod(0o600)
        print('Checking existing Gemini API key...')
        status, message = validate_gemini_key(existing[0].read_text().strip())
        print(message)
        if status == 'valid':
            print(f'Existing Gemini key retained: {existing[0]}')
            return
        if status == 'unknown':
            raise SystemExit('Unable to verify Gemini key. Existing key left unchanged.')
        print('A replacement Gemini API key is required.')
    while True:
        key = getpass.getpass('Gemini API key (Enter to use Mock only): ').strip()
        if not key:
            for path in existing:
                path.unlink(missing_ok=True)
            print('Mock-only mode selected.')
            return
        print('Validating new Gemini API key...')
        status, message = validate_gemini_key(key)
        print(message)
        if status == 'valid':
            # On Windows %APPDATA% is private to the user through its ACL; chmod is POSIX-only.
            key_path = paths.config_dir() / 'gemini.key'
            key_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            key_path.parent.chmod(0o700)
            write_private(key_path, key + '\n')
            for path in existing:
                if path != key_path:
                    path.unlink(missing_ok=True)
            print('New Gemini API key saved.')
            return
        if status == 'unknown':
            raise SystemExit('Validation unavailable. No new key was saved.')
        print('Invalid key. Please try again.')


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
    extension_dir = root / 'extension'
    if not host.is_file():
        raise SystemExit('Native host missing.')
    if not (extension_dir / 'manifest.json').is_file():
        raise SystemExit('Extension manifest missing.')
    extension_id = get_extension_id(extension_dir, args.extension_id, windows)
    print(f'Extension ID: {extension_id}')
    if windows:
        manifest, launcher = windows_files()
        targets = {'all': manifest}
    else:
        launcher = host
        targets = linux_manifests()
    payload = {'name': HOST_NAME, 'description': 'veritas native backend',
               'path': str(launcher), 'type': 'stdio',
               'allowed_origins': [f'chrome-extension://{extension_id}/']}
    targets = {b: m for b, m in targets.items() if confirm_replace(m, payload)}
    if not targets:
        raise SystemExit('No changes made.')
    move_old_key()
    store_key()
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
    remove_old_host(windows)
    check_extension(extension_dir, extension_id, windows)
    print('veritas setup completed. Reload the extension, refresh a webpage, and test Mock.')


if __name__ == '__main__':
    main()

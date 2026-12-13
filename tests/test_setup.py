"""Windows install flow of setup.py, with a fake registry (the real one is left alone)."""
import json
import os
import struct
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import setup  # noqa: E402

EXT_ID = 'a' * 32
CHROME_KEY = r'Software\Google\Chrome\NativeMessagingHosts\com.veritas.backend'
ALL_KEYS = {CHROME_KEY,
            r'Software\Chromium\NativeMessagingHosts\com.veritas.backend',
            r'Software\Microsoft\Edge\NativeMessagingHosts\com.veritas.backend'}


class FakeRegistry:
    """Just enough of winreg for setup.py: {subkey path: default value}."""

    def __init__(self):
        self.store = {}
        registry = self

        class Key:
            def __init__(self, path):
                self.path = path

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        def delete(root, path):
            if path not in registry.store:
                raise FileNotFoundError(path)
            del registry.store[path]

        self.module = types.SimpleNamespace(
            HKEY_CURRENT_USER='HKCU', REG_SZ=1,
            CreateKey=lambda root, path: Key(path),
            SetValueEx=lambda key, name, _, kind, value: registry.store.__setitem__(key.path, value),
            DeleteKey=delete)


def offline():
    """Accept every Gemini key and pretend the extension is loaded."""
    return [patch.object(setup, 'validate_gemini_key', return_value=('valid', 'ok')),
            patch.object(setup, 'is_extension_installed', return_value=True)]


def native_ping(launcher):
    """Start the launcher the way Chrome does (cmd.exe /c) and exchange one message."""
    msg = json.dumps({'message': 'ping'}).encode()
    cmd = f'"{os.environ["ComSpec"]}" /d /s /c ""{launcher}" chrome-extension://{EXT_ID}/"'
    out = subprocess.run(cmd, input=struct.pack('=I', len(msg)) + msg,
                         capture_output=True, timeout=20).stdout
    size = struct.unpack('=I', out[:4])[0]
    assert len(out) == 4 + size, out
    return json.loads(out[4:])


@unittest.skipUnless(sys.platform == 'win32', 'Windows install flow')
class WindowsInstall(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.registry = FakeRegistry()
        env = {'APPDATA': str(self.tmp / 'Roaming'), 'USERPROFILE': str(self.tmp / 'home')}
        self.patches = [patch.dict(os.environ, env),
                        patch.dict(sys.modules, {'winreg': self.registry.module}),
                        patch('builtins.print'), *offline()]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()

    def install(self, extension_id=EXT_ID, key=''):
        with patch('builtins.input', return_value=extension_id), \
             patch('getpass.getpass', return_value=key):
            setup.main(['--extension-id', extension_id])

    def test_install_registers_all_browsers_and_launcher_answers(self):
        self.install()
        self.assertEqual(set(self.registry.store), ALL_KEYS)
        self.assertEqual(len(set(self.registry.store.values())), 1)  # one shared manifest
        manifest = Path(self.registry.store[CHROME_KEY])
        self.assertEqual(manifest, self.tmp / 'Roaming/veritas/native-host/com.veritas.backend.json')
        payload = json.loads(manifest.read_text())
        self.assertEqual(payload['allowed_origins'], [f'chrome-extension://{EXT_ID}/'])
        launcher = Path(payload['path'])
        self.assertEqual(launcher.suffix, '.bat')
        self.assertIn(b'\r\n', launcher.read_bytes())
        self.assertNotIn(b'\n', launcher.read_bytes().replace(b'\r\n', b''))
        self.assertEqual(native_ping(launcher), {'ok': True, 'message': 'pong'})

    def test_rejects_bad_id(self):
        with self.assertRaises(SystemExit):
            self.install('not-an-id')
        self.assertEqual(self.registry.store, {})

    def test_extension_id_option_skips_prompt(self):
        def no_input(*args):
            raise AssertionError('prompted for the extension ID')

        with patch('builtins.input', no_input), patch('getpass.getpass', return_value=''):
            setup.main(['--extension-id', 'b' * 32])
        payload = json.loads(Path(self.registry.store[CHROME_KEY]).read_text())
        self.assertEqual(payload['allowed_origins'], [f'chrome-extension://{"b" * 32}/'])

    def test_uninstall_removes_registration_and_keeps_key(self):
        self.install(key='k3y')
        manifest = Path(self.registry.store[CHROME_KEY])
        launcher = Path(json.loads(manifest.read_text())['path'])
        key = self.tmp / 'Roaming/veritas/gemini.key'
        self.assertEqual(key.read_text(), 'k3y\n')
        setup.main(['--uninstall'])
        self.assertEqual(self.registry.store, {})
        self.assertFalse(manifest.exists())
        self.assertFalse(launcher.exists())
        self.assertTrue(key.is_file())
        setup.main(['--uninstall'])  # nothing left to remove: still succeeds

    def test_v0_key_is_moved_and_read_by_host(self):
        legacy = self.tmp / 'home/.config/doubtbot/gemini.key'
        legacy.parent.mkdir(parents=True)
        legacy.write_text('old-key\n')

        def no_prompt(*args, **kwargs):
            raise AssertionError('asked for a key although one exists')

        with patch('builtins.input', return_value=EXT_ID), patch('getpass.getpass', no_prompt):
            setup.main([])
        self.assertFalse(legacy.exists())
        self.assertEqual((self.tmp / 'Roaming/veritas/gemini.key').read_text(), 'old-key\n')
        sys.modules.pop('backend.native_host', None)
        from backend import native_host
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop('GEMINI_API_KEY', None)
            native_host.load_credentials()
            self.assertEqual(os.environ['GEMINI_API_KEY'], 'old-key')

    def test_old_name_is_cleaned_up(self):
        old_keys = {key.replace('veritas', 'doubtbot') for key in ALL_KEYS}
        self.registry.store.update(dict.fromkeys(old_keys, 'old.json'))
        native = self.tmp / 'Roaming/DoubtBot/native-host'
        native.mkdir(parents=True)
        for name in ('com.doubtbot.backend.json', 'doubtbot-host.bat'):
            (native / name).write_text('old')
        self.install()
        self.assertEqual(set(self.registry.store), ALL_KEYS)
        self.assertFalse(native.parent.exists())

    def test_extension_id_option_is_validated(self):
        with self.assertRaises(SystemExit):
            setup.main(['--extension-id', 'not-an-id'])
        self.assertEqual(self.registry.store, {})


class LinuxInstall(unittest.TestCase):
    """Linux manifest placement; runs on any OS with the platform patched."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.config = self.tmp / 'config'
        env = {'XDG_CONFIG_HOME': str(self.config), 'HOME': str(self.tmp / 'home'),
               'USERPROFILE': str(self.tmp / 'home')}
        self.patches = [patch.dict(os.environ, env), patch.object(sys, 'platform', 'linux'),
                        patch('builtins.print'), patch('getpass.getpass', return_value=''),
                        *offline()]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()

    def manifest(self, browser_dir):
        return self.config / browser_dir / 'NativeMessagingHosts/com.veritas.backend.json'

    def test_defaults_to_chrome_when_no_browser_found(self):
        setup.main(['--extension-id', EXT_ID])
        self.assertTrue(self.manifest('google-chrome').is_file())

    def test_registers_each_installed_browser_and_uninstall_removes_all(self):
        for d in ('chromium', 'microsoft-edge'):
            (self.config / d).mkdir(parents=True)
        setup.main(['--extension-id', EXT_ID])
        self.assertTrue(self.manifest('chromium').is_file())
        self.assertTrue(self.manifest('microsoft-edge').is_file())
        self.assertFalse(self.manifest('google-chrome').exists())
        setup.main(['--uninstall'])
        self.assertFalse(self.manifest('chromium').exists())
        self.assertFalse(self.manifest('microsoft-edge').exists())

    def test_key_goes_under_xdg_config_home(self):
        with patch('getpass.getpass', return_value='k3y'):
            setup.main(['--extension-id', EXT_ID])
        self.assertEqual((self.config / 'veritas/gemini.key').read_text(), 'k3y\n')

    def test_old_name_is_cleaned_up_and_key_moved(self):
        old_key = self.config / 'doubtbot/gemini.key'
        setup.write_private(old_key, 'k3y\n')
        native = self.manifest('google-chrome').parent
        for name in ('com.doubtbot.backend.json', 'com.doubtbot.backend.json.previous', 'com.other.json'):
            setup.write_private(native / name, '{}')
        setup.main(['--extension-id', EXT_ID])
        self.assertEqual(sorted(p.name for p in native.iterdir()),
                         ['com.other.json', 'com.veritas.backend.json'])
        self.assertEqual((self.config / 'veritas/gemini.key').read_text(), 'k3y\n')
        self.assertFalse(old_key.parent.exists())

    def test_old_key_does_not_replace_a_newer_one(self):
        old_key, key = self.config / 'doubtbot/gemini.key', self.config / 'veritas/gemini.key'
        setup.write_private(old_key, 'old\n')
        setup.write_private(key, 'new\n')
        setup.main(['--extension-id', EXT_ID])
        self.assertEqual(key.read_text(), 'new\n')
        self.assertTrue(old_key.exists())

    def test_declined_replacement_keeps_foreign_manifest(self):
        other = {'name': 'com.veritas.backend', 'path': '/elsewhere'}
        setup.write_private(self.manifest('google-chrome'), json.dumps(other))
        with patch('builtins.input', return_value='n'), self.assertRaises(SystemExit):
            setup.main(['--extension-id', EXT_ID])
        self.assertEqual(json.loads(self.manifest('google-chrome').read_text()), other)


class ExtensionId(unittest.TestCase):
    def test_windows_unpacked_id_matches_chrome(self):
        # ID Chrome and Edge showed for this folder on the Windows test machine.
        path = r'C:\Users\Gedo\Documents\DoubtBot\extension'
        self.assertEqual(setup.id_from_bytes(path.encode('utf-16-le')),
                         'dcijefdfdhabbipfdeoifaefaflkljoc')

    def test_override_is_validated(self):
        self.assertEqual(setup.get_extension_id(ROOT / 'extension', f' {EXT_ID} '), EXT_ID)
        with self.assertRaises(SystemExit):
            setup.get_extension_id(ROOT / 'extension', 'not-an-id')

    def test_computed_id_has_the_browser_format(self):
        for windows in (False, True):
            self.assertRegex(setup.get_extension_id(ROOT / 'extension', windows=windows),
                             '^[a-p]{32}$')


class GeminiKey(unittest.TestCase):
    """store_key with validation stubbed; the key lives under a temporary config dir."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.patches = [patch.object(setup.paths, 'config_dir', return_value=self.tmp / 'cfg'),
                        patch.object(setup.paths, 'old_keys', return_value=[self.tmp / 'v0.key']),
                        patch('builtins.print')]
        for p in self.patches:
            p.start()
        self.key = self.tmp / 'cfg' / 'gemini.key'

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()

    def run_store(self, answers, verdicts):
        with patch('getpass.getpass', side_effect=answers), \
             patch.object(setup, 'validate_gemini_key', side_effect=verdicts):
            setup.store_key()

    def test_invalid_key_is_asked_again(self):
        self.run_store(['bad', 'good'], [('invalid', ''), ('valid', '')])
        self.assertEqual(self.key.read_text(), 'good\n')

    def test_unverifiable_new_key_is_not_saved(self):
        with self.assertRaises(SystemExit):
            self.run_store(['k'], [('unknown', '')])
        self.assertFalse(self.key.exists())

    def test_rejected_existing_key_can_switch_to_mock(self):
        setup.write_private(self.key, 'old\n')
        self.run_store([''], [('invalid', '')])
        self.assertFalse(self.key.exists())

    def test_unverifiable_existing_key_is_left_alone(self):
        setup.write_private(self.key, 'old\n')
        with self.assertRaises(SystemExit):
            self.run_store([], [('unknown', '')])
        self.assertEqual(self.key.read_text(), 'old\n')

    def test_blank_and_spaced_keys_are_rejected_offline(self):
        self.assertEqual(setup.validate_gemini_key('')[0], 'invalid')
        self.assertEqual(setup.validate_gemini_key('a b')[0], 'invalid')


class ExtensionCheck(unittest.TestCase):
    def test_finds_extension_in_any_profile(self):
        root = Path(tempfile.mkdtemp())
        prefs = root / 'Profile 2' / 'Secure Preferences'
        prefs.parent.mkdir()
        prefs.write_text(json.dumps({'extensions': {'settings': {EXT_ID: {}}}}), encoding='utf-8')
        with patch.dict(os.environ, {'CHROME_USER_DATA_DIR': str(root)}), patch('builtins.print'):
            self.assertTrue(setup.is_extension_installed(EXT_ID, windows=False))
            self.assertFalse(setup.is_extension_installed('b' * 32, windows=False))

    def test_not_loaded_and_not_interactive_only_prints_steps(self):
        with patch.object(setup, 'is_extension_installed', return_value=False), \
             patch.object(sys.stdin, 'isatty', return_value=False, create=True), \
             patch('builtins.input', side_effect=AssertionError('waited for input')), \
             patch('builtins.print'):
            setup.check_extension(ROOT / 'extension', EXT_ID, windows=False)


if __name__ == '__main__':
    unittest.main()

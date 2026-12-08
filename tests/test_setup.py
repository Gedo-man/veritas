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
CHROME_KEY = r'Software\Google\Chrome\NativeMessagingHosts\com.doubtbot.backend'
ALL_KEYS = {CHROME_KEY,
            r'Software\Chromium\NativeMessagingHosts\com.doubtbot.backend',
            r'Software\Microsoft\Edge\NativeMessagingHosts\com.doubtbot.backend'}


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
                        patch('builtins.print')]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()

    def install(self, extension_id=EXT_ID, key=''):
        with patch('builtins.input', return_value=extension_id), \
             patch('getpass.getpass', return_value=key):
            setup.main([])

    def test_install_registers_all_browsers_and_launcher_answers(self):
        self.install()
        self.assertEqual(set(self.registry.store), ALL_KEYS)
        self.assertEqual(len(set(self.registry.store.values())), 1)  # one shared manifest
        manifest = Path(self.registry.store[CHROME_KEY])
        self.assertEqual(manifest, self.tmp / 'Roaming/DoubtBot/native-host/com.doubtbot.backend.json')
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
        key = self.tmp / 'Roaming/DoubtBot/gemini.key'
        self.assertEqual(key.read_text(), 'k3y\n')
        setup.main(['--uninstall'])
        self.assertEqual(self.registry.store, {})
        self.assertFalse(manifest.exists())
        self.assertFalse(launcher.exists())
        self.assertTrue(key.is_file())
        setup.main(['--uninstall'])  # nothing left to remove: still succeeds

    def test_v0_key_location_is_kept_and_read_by_host(self):
        legacy = self.tmp / 'home/.config/doubtbot/gemini.key'
        legacy.parent.mkdir(parents=True)
        legacy.write_text('old-key\n')

        def no_prompt(*args, **kwargs):
            raise AssertionError('asked for a key although one exists')

        with patch('builtins.input', return_value=EXT_ID), patch('getpass.getpass', no_prompt):
            setup.main([])
        self.assertFalse((self.tmp / 'Roaming/DoubtBot/gemini.key').exists())
        sys.modules.pop('backend.native_host', None)
        from backend import native_host
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop('GEMINI_API_KEY', None)
            native_host.load_credentials()
            self.assertEqual(os.environ['GEMINI_API_KEY'], 'old-key')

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
                        patch('builtins.print'), patch('getpass.getpass', return_value='')]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()

    def manifest(self, browser_dir):
        return self.config / browser_dir / 'NativeMessagingHosts/com.doubtbot.backend.json'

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
        self.assertEqual((self.config / 'doubtbot/gemini.key').read_text(), 'k3y\n')

    def test_declined_replacement_keeps_foreign_manifest(self):
        other = {'name': 'com.doubtbot.backend', 'path': '/elsewhere'}
        setup.write_private(self.manifest('google-chrome'), json.dumps(other))
        with patch('builtins.input', return_value='n'), self.assertRaises(SystemExit):
            setup.main(['--extension-id', EXT_ID])
        self.assertEqual(json.loads(self.manifest('google-chrome').read_text()), other)


if __name__ == '__main__':
    unittest.main()

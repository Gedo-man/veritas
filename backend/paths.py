"""Where veritas keeps its private files (the Gemini API key)."""
import os
import sys
from pathlib import Path


def user_config_dir():
    """%APPDATA% on Windows, $XDG_CONFIG_HOME (~/.config) elsewhere."""
    if sys.platform == 'win32':
        return Path(os.environ.get('APPDATA') or Path.home() / 'AppData' / 'Roaming')
    return Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config')


def config_dir():
    return user_config_dir() / 'veritas'


def old_config_dir():
    """Used while the project was called DoubtBot; setup.py empties it."""
    return user_config_dir() / ('DoubtBot' if sys.platform == 'win32' else 'doubtbot')


def old_keys():
    """Key files from before the rename; V0 ignored the OS and XDG_CONFIG_HOME."""
    keys = [old_config_dir() / 'gemini.key', Path.home() / '.config' / 'doubtbot' / 'gemini.key']
    return list(dict.fromkeys(keys))


def key_candidates():
    """Key files to read, current location first; the old ones stay readable."""
    return [config_dir() / 'gemini.key', *old_keys()]

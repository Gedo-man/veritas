"""Where DoubtBot keeps its private files (the Gemini API key)."""
import os
import sys
from pathlib import Path


def config_dir():
    """%APPDATA%\\DoubtBot on Windows, $XDG_CONFIG_HOME/doubtbot (~/.config) elsewhere."""
    if sys.platform == 'win32':
        appdata = os.environ.get('APPDATA') or str(Path.home() / 'AppData' / 'Roaming')
        return Path(appdata) / 'DoubtBot'
    return Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config') / 'doubtbot'


def legacy_key():
    """V0 location, used regardless of OS or XDG_CONFIG_HOME."""
    return Path.home() / '.config' / 'doubtbot' / 'gemini.key'


def key_candidates():
    """Key files to read, current location first; the V0 one stays readable."""
    paths = [config_dir() / 'gemini.key']
    if legacy_key() not in paths:
        paths.append(legacy_key())
    return paths

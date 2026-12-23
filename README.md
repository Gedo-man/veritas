# veritas

**Live website:** https://gedo-man.github.io/veritas/

A browser-based learning assistant that lets users ask questions
about webpage content and explore branching conversations without
leaving their reading environment.

## Features

- Webpage content extraction and text selection
- Source-anchored conversations
- Interactive conversation branching
- Automatic local conversation storage
- Temporary conversations
- Gemini integration
- Offline Mock provider
- Advanced context inspection

## Requirements

- Windows 10/11 or Linux
- Google Chrome, Chromium or Microsoft Edge
- Python 3.10+
- Gemini API key (optional for Mock mode)

No additional runtime packages, database, Docker container,
or background server is required.

## Installation

1. Download or clone this repository.
2. From the project directory, run `python3 setup.py` on Linux, or
   `py setup.py` on Windows.
3. Optionally enter a Gemini API key; setup.py checks it with Google
   before saving it. Press Enter to use Mock only.
4. If the extension is not loaded yet, setup.py shows how: open
   chrome://extensions (edge://extensions in Edge), enable Developer
   mode, click Load unpacked and select the extension directory.
5. Reload the extension and pin it to the browser toolbar.

setup.py registers the native host for the current user only; no
administrator rights are needed. Options:

    setup.py --extension-id ID    # use this ID instead of working it out
    setup.py --uninstall          # remove the registration (keeps the key)

Where files go:

| OS      | Gemini key                                  | Browser registration                              |
|---------|---------------------------------------------|---------------------------------------------------|
| Windows | `%APPDATA%\veritas\gemini.key`              | `HKCU\Software\<vendor>\NativeMessagingHosts` keys |
| Linux   | `$XDG_CONFIG_HOME/veritas/gemini.key` (default `~/.config`) | `~/.config/<browser>/NativeMessagingHosts/` |

The project was called DoubtBot before. Rerunning setup.py moves a key
saved under the old name to the folder above and removes the old
registration.

On Windows the host runs through a `.bat` launcher that pins the Python
used to run setup.py: rerun setup.py if that Python is moved or removed.

Snap and Flatpak browsers are sandboxed and cannot start native hosts
without extra setup; use a distribution package or the vendor build.

## Usage

Open a webpage and click the veritas extension icon to capture
its content. Enter a question and select an anchor.

Or select text on the page and press **Ask**: a popup opens next to
the text. Drag its header to move it (double-click to snap back),
drag its corner to resize, and press Ctrl+Enter to review and again
to send. The popup shows exactly what will be sent before anything
leaves your computer.

The side panel shows every conversation on the page as a compact
map: one row per question, branches drawn as coloured lanes. Search
questions and answers, fold conversations, hover a row to preview
its answer, and use the arrow keys to move (Left = parent,
Enter = open). Asking with a question selected branches from it.

Select Mock to test without an API key.

Long conversations keep their context: the last 4 questions go to the
model word for word, and older ones are folded into a short running
summary by a cheap model (`gemini-3.5-flash-lite`; set `SUMMARY_MODEL`
in the backend's environment to change it). Each answer keeps its own summary, so a
branch starts from its parent's. **Advanced** shows the summary before
sending and lets you leave it out. If the summary call fails, the
older question is kept as plain text instead.

Each captured page or PDF gets a **source summary**: a short overview
and key points. The same cheap model makes it once per capture, from
as much text as fits in one request (a very long source is summarized
in parts, then merged). It is
made again only when the captured text changes, with the old summary
given to the model as context, so what you added is kept while it
still fits. Open it with the summary icon next to the block count and
edit it: when you press Save, the model rewrites it with your changes.
It goes with every question on the page,
and **Advanced** shows it as its own card that you can leave out.

## Architecture

    Chrome extension
          |
    Native Messaging
          |
    Python backend
          |
    Gemini / Mock

The extension handles the interface, webpage extraction,
conversation graphs and local storage.

The Python backend handles request validation, credentials
and provider communication.

## Project Structure

    extension/     Chrome extension
    backend/       Python native messaging backend
    tests/         Automated and browser tests
    setup.py       Installation script

## Privacy

Saved conversations are stored locally in Chrome.
Temporary conversations use browser session storage.

Gemini requests transmit the selected source text, question
and enabled conversational context to Google's API.

Temporary mode does not prevent external provider retention.

API credentials are stored outside the project directory.

## Development and Testing

Node.js is required for JavaScript development tests only.

    npm test
    python3 -m unittest discover -s tests -p 'test_*.py' -v

On Windows, use a virtual environment in the project folder:

    py -3 -m venv .venv
    .venv\Scripts\python.exe -m unittest discover -s tests -p "test_*.py" -v

UI tests drive the popup and side panel in a real Chromium with
mocked extension APIs (optional, needs `pip install playwright`;
pass a folder to save screenshots):

    CHROMIUM_PATH=/path/to/chrome python3 tests/browser_selection.py
    CHROMIUM_PATH=/path/to/chrome python3 tests/browser_panel.py shots/

## Third-party code

Bundled unchanged in `extension/vendor/`:

| Library | License | Author | License file |
|---------|---------|--------|--------------|
| [pdf.js](https://github.com/mozilla/pdf.js) | Apache-2.0 | Mozilla | `extension/vendor/pdfjs-LICENSE.txt` |
| [KaTeX](https://github.com/KaTeX/KaTeX) 0.19.1 | MIT | Khan Academy and contributors | `extension/vendor/katex-LICENSE.txt` |

## Release

v0.1.0 — veritas for Windows and Linux on Chromium-based browsers.

Tested on:

| Platform                          | Browsers             | What was tested                          |
|-----------------------------------|----------------------|------------------------------------------|
| Windows 11                        | Chrome, Edge         | Automated tests, install, Mock and Gemini |
| Native Linux (Ubuntu)             | Chrome               | Automated tests, install, Mock and Gemini |
| Ubuntu 24.04 on Windows (WSL 2)   | none (host only)     | Automated tests, install, native-host messages |

On WSL the browser normally runs on Windows, and Windows browsers
cannot start a native host registered inside WSL: install on Windows
to use veritas in a Windows browser.

macOS is not supported yet.

License: CC BY-NC 4.0. See LICENSE.

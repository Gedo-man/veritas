#!/usr/bin/python3
"""Native messaging interface between Chrome and veritas."""

import json
import os
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.validation import validate, validate_summary, validate_source_summary, normalize
from backend.providers import ADAPTERS, ProviderError, provider_health
from backend.paths import key_candidates

MAX_MESSAGE_BYTES = 256 * 1024


def receive():
    """Read and validate one length-prefixed JSON message."""
    header = sys.stdin.buffer.read(4)

    if not header:
        return None

    if len(header) != 4:
        raise ValueError("Incomplete message header.")

    size = struct.unpack("=I", header)[0]

    if not 0 < size <= MAX_MESSAGE_BYTES:
        raise ValueError("Invalid message size.")

    data = sys.stdin.buffer.read(size)

    if len(data) != size:
        raise ValueError("Incomplete message.")

    message = json.loads(data)

    if not isinstance(message, dict):
        raise ValueError("Expected a JSON object.")

    return message


def send(message):
    """Write a framed JSON response to Chrome."""
    data = json.dumps(message).encode("utf-8")

    sys.stdout.buffer.write(struct.pack("=I", len(data)))
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def load_credentials():
    """Read credentials from the user's private configuration."""
    for path in key_candidates():
        if path.is_file():
            os.environ["GEMINI_API_KEY"] = path.read_text().strip()
            return


def use_binary_stdio():
    """Keep Windows stdio in binary mode: messages are length-prefixed raw bytes.

    Python 3 already opens the standard streams in binary mode; this guards
    against an embedding or runtime that does not, where text mode would turn
    a 0x0A byte of the length header into CR LF.
    """
    if sys.platform == "win32":
        import msvcrt

        msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
        msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)


def main():
    use_binary_stdio()
    try:
        message = receive()

        if message is None:
            return

        if message.get("message") == "ping":
            send({"ok": True, "message": "pong"})
            return

        if message.get("provider") == "gemini":
            load_credentials()

        if message.get("message") == "provider-health":
            provider_health(message.get("provider"))
            send({"ok": True})
            return

        if message.get("message") == "summarize":
            data = validate_summary(message)
            summary = ADAPTERS[data["provider"]].summarize(data["summary"], data["turn"], data["source"])
            send({"summary": summary})
            return

        if message.get("message") == "summarize-source":
            data = validate_source_summary(message)
            summary = ADAPTERS[data["provider"]].summarize_source(data["title"], data["text"], data["previous"])
            send({"summary": summary})
            return

        data = validate(message)

        result = ADAPTERS[data["provider"]].generate(
            data["context"], data.get("web_search", False)
        )

        send(normalize(result))

    except ProviderError as exc:
        send({"error": str(exc)})

    except (ValueError, TypeError):
        send({"error": "Invalid request or possible secret detected."})

    except Exception:
        send({"error": "Backend processing failed."})


if __name__ == "__main__":
    main()

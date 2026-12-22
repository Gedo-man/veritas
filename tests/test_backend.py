import json
import struct
import subprocess
import sys
import unittest

from pathlib import Path
from unittest.mock import patch

from backend.validation import validate, normalize
from backend.providers import GeminiAdapter, ProviderError


HOST = (
    Path(__file__).resolve().parents[1]
    / "backend"
    / "native_host.py"
)


def payload():
    return {
        "provider": "mock",
        "context": {
            "question": "Why is Bayes useful?",
            "anchor": {
                "kind": "p",
                "text": "Conditional probability"
            },
            "nearby": [],
            "source_summary": "",
            "summary": "",
            "history": [],
            "memory": {}
        }
    }


def native_request(message):
    data = json.dumps(message).encode()
    return native_exchange(struct.pack("=I", len(data)) + data)


def native_exchange(frame):
    process = subprocess.run(
        [sys.executable, str(HOST)],
        input=frame,
        capture_output=True,
        check=True,
        timeout=10
    )

    size = struct.unpack("=I", process.stdout[:4])[0]
    body = process.stdout[4:]

    if len(body) != size:
        raise AssertionError("Invalid native response frame.")

    return json.loads(body)


class ValidationTests(unittest.TestCase):

    def test_summary_required_and_bounded(self):
        p = payload()
        del p["context"]["summary"]
        self.assertRaises(ValueError, validate, p)
        p = payload()
        p["context"]["summary"] = "x" * 4001
        self.assertRaises(ValueError, validate, p)

    def test_source_summary_required_and_bounded(self):
        p = payload()
        del p["context"]["source_summary"]
        self.assertRaises(ValueError, validate, p)
        p = payload()
        p["context"]["source_summary"] = "x" * 8001
        self.assertRaises(ValueError, validate, p)

    def test_valid(self):
        self.assertEqual(validate(payload()), payload())

    def test_secret(self):
        p = payload()
        p["context"]["anchor"]["text"] = "password=private"

        with self.assertRaises(ValueError):
            validate(p)

    def test_extra_fields(self):
        p = payload()
        p["context"]["url"] = "private"

        with self.assertRaises(ValueError):
            validate(p)

    def test_brief_mode(self):
        p = payload()
        p["context"]["answer_style"] = "brief"

        self.assertEqual(validate(p), p)

        p["context"]["answer_style"] = "invalid"

        with self.assertRaises(ValueError):
            validate(p)

    def test_unknown_provider(self):
        p = payload()
        p["provider"] = "openai"

        with self.assertRaises(ValueError):
            validate(p)

    def test_memory_disabled(self):
        p = payload()
        p["context"]["memory"] = {"questions": []}

        with self.assertRaises(ValueError):
            validate(p)

    def test_normalization(self):
        result = normalize({
            "answer": "answer",
            "memory": [{"claim": "ignored"}]
        })

        self.assertEqual(result, {
            "answer": "answer",
            "memory": []
        })

    def test_invalid_answer(self):
        with self.assertRaises(ProviderError):
            normalize({"answer": ""})


class ProviderTests(unittest.TestCase):

    def test_gemini(self):
        response = {
            "candidates": [{
                "content": {
                    "parts": [{"text": '{"answer":"ok"}'}]
                }
            }]
        }

        with patch.dict(
            "os.environ", {"GEMINI_API_KEY": "fake"}
        ), patch(
            "backend.providers.post",
            return_value=response
        ) as post:

            result = GeminiAdapter().generate(
                payload()["context"]
            )

            self.assertEqual(result["answer"], "ok")
            self.assertEqual(
                post.call_args.args[1]["x-goog-api-key"],
                "fake"
            )


    def test_summary_uses_summary_model(self):
        response = {"candidates": [{"content": {"parts": [{"text": '{"summary":"short"}'}]}}]}
        with patch.dict("os.environ", {"GEMINI_API_KEY": "fake", "SUMMARY_MODEL": "cheap-model"}), \
                patch("backend.providers.post", return_value=response) as post:
            result = GeminiAdapter().summarize("old", {"question": "q", "answer": "a"})
        self.assertEqual(result, "short")
        self.assertIn("/cheap-model:", post.call_args.args[0])

    def test_summary_missing(self):
        response = {"candidates": [{"content": {"parts": [{"text": '{"answer":"x"}'}]}}]}
        with patch.dict("os.environ", {"GEMINI_API_KEY": "fake"}), \
                patch("backend.providers.post", return_value=response):
            with self.assertRaises(ProviderError):
                GeminiAdapter().summarize("", {"question": "q", "answer": "a"})


    def test_source_summary_uses_summary_model_and_lists_points(self):
        reply = {"overview": "About priors.", "points": ["A prior is a belief.", "", 3, "Posteriors follow."]}
        response = {"candidates": [{"content": {"parts": [{"text": json.dumps(reply)}]}}]}
        with patch.dict("os.environ", {"GEMINI_API_KEY": "fake", "SUMMARY_MODEL": "cheap-model"}), \
                patch("backend.providers.post", return_value=response) as post:
            result = GeminiAdapter().summarize_source("Bayes", "text")
        self.assertEqual(result, "About priors.\n\n- A prior is a belief.\n- Posteriors follow.")
        self.assertIn("/cheap-model:", post.call_args.args[0])
        sent = json.loads(post.call_args.args[2]["contents"][0]["parts"][0]["text"])
        self.assertNotIn("previous_summary", sent)

    def test_source_summary_sends_previous_summary(self):
        response = {"candidates": [{"content": {"parts": [{"text": '{"overview":"New.","points":[]}'}]}}]}
        with patch.dict("os.environ", {"GEMINI_API_KEY": "fake"}), \
                patch("backend.providers.post", return_value=response) as post:
            GeminiAdapter().summarize_source("Bayes", "text", "My notes")
        sent = json.loads(post.call_args.args[2]["contents"][0]["parts"][0]["text"])
        self.assertEqual(sent["previous_summary"], "My notes")

    def test_source_summary_missing_overview(self):
        response = {"candidates": [{"content": {"parts": [{"text": '{"points":[]}'}]}}]}
        with patch.dict("os.environ", {"GEMINI_API_KEY": "fake"}), \
                patch("backend.providers.post", return_value=response):
            with self.assertRaises(ProviderError):
                GeminiAdapter().summarize_source("", "text")


def summarize_source(**change):
    return {"message": "summarize-source", "provider": "mock", "title": "Bayes",
            "text": "Priors.\nPosteriors.", "previous": "", **change}


def summarize(**change):
    return {"message": "summarize", "provider": "mock", "summary": "Earlier: Bayes.",
            "turn": {"question": "What is a prior?", "answer": "A belief."}, "source": "", **change}


class NativeMessagingTests(unittest.TestCase):

    def test_summarize_mock(self):
        self.assertEqual(native_request(summarize()),
                         {"summary": "Earlier: Bayes. Asked: What is a prior?"})

    def test_summarize_rejects_bad_input(self):
        self.assertIn("error", native_request(summarize(summary="x" * 4001)))
        self.assertIn("error", native_request(summarize(turn={"question": "q"})))
        self.assertIn("error", native_request(summarize(extra=1)))

    def test_summarize_source_mock(self):
        self.assertEqual(native_request(summarize_source()),
                         {"summary": "Bayes: 19 characters of text.\n\n- Priors."})
        self.assertEqual(native_request(summarize_source(previous="My notes")),
                         {"summary": "Bayes: 19 characters of text.\n\n- Priors.\n- Kept from the previous summary."})

    def test_summarize_source_rejects_bad_input(self):
        self.assertIn("error", native_request(summarize_source(text="x" * 60001)))
        self.assertIn("error", native_request(summarize_source(text="  ")))
        self.assertIn("error", native_request(summarize_source(title="x" * 301)))
        self.assertIn("error", native_request(summarize_source(previous="x" * 8001)))
        self.assertIn("error", native_request(summarize_source(extra=1)))

    def test_ping(self):
        self.assertEqual(
            native_request({"message": "ping"}),
            {"ok": True, "message": "pong"}
        )

    def test_mock(self):
        self.assertEqual(native_request(payload()), {
            "answer": "Output",
            "memory": []
        })

    def test_invalid_request(self):
        self.assertIn(
            "error", native_request({"invalid": True})
        )

    def test_mock_health(self):
        self.assertEqual(native_request({
            "message": "provider-health",
            "provider": "mock"
        }), {"ok": True})

    def test_oversized_message(self):
        self.assertIn(
            "error",
            native_exchange(struct.pack("=I", 300_000))
        )

    def test_newline_bytes_in_frame_header(self):
        # 2570 = 0x0A0A: both low header bytes are '\n'; text-mode stdio would corrupt them.
        padding = " " * (2570 - len('{"message": "ping"}'))
        frame = struct.pack("=I", 2570) + b'{"message": "ping"}' + padding.encode()
        self.assertEqual(native_exchange(frame), {"ok": True, "message": "pong"})

    def test_truncated_message(self):
        self.assertIn(
            "error",
            native_exchange(struct.pack("=I", 100) + b"{}")
        )

    def test_invalid_json(self):
        self.assertIn(
            "error",
            native_exchange(struct.pack("=I", 3) + b"abc")
        )


if __name__ == "__main__":
    unittest.main()


class WebSearchTests(unittest.TestCase):
    def test_flag_is_optional_and_boolean(self):
        validate({**payload(), "web_search": True})
        with self.assertRaises(ValueError):
            validate({**payload(), "web_search": "yes"})

    def test_search_adds_the_tool_and_lists_sources(self):
        reply = {"candidates": [{"content": {"parts": [{"text": "Answer."}]},
                 "groundingMetadata": {"groundingChunks": [{"web": {"uri": "https://a.example/x", "title": "A"}},
                                                           {"web": {"uri": "https://a.example/x", "title": "A"}}]}}]}
        with patch("backend.providers.post", return_value=reply) as post, patch.dict("os.environ", {"GEMINI_API_KEY": "test"}):
            result = GeminiAdapter().generate(payload()["context"], True)
        body = post.call_args[0][2]
        self.assertEqual(body["tools"], [{"google_search": {}}])
        self.assertNotIn("responseMimeType", body["generationConfig"])
        self.assertEqual(result["answer"], "Answer.\n\nSources:\n- A: https://a.example/x")
        with patch("backend.providers.post", return_value={"candidates": [{"content": {"parts": [{"text": '{"answer": "B"}'}]}}]}) as post, \
                patch.dict("os.environ", {"GEMINI_API_KEY": "test"}):
            GeminiAdapter().generate(payload()["context"])
        self.assertNotIn("tools", post.call_args[0][2])

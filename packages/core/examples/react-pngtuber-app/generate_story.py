import json
import base64
import urllib.request
import getpass
from pathlib import Path

source = Path("story-scripts/001.txt")
output = Path("public/stories/001.wav")

if output.exists():
    print("Story already recorded. No credits used.")
    raise SystemExit

text = source.read_text().strip()
key = getpass.getpass("Gemini API key: ")

body = {
    "model": "gemini-3.8-flash-tts",
    "input": [{
        "type": "user_input",
        "content": [{
            "type": "text",
            "text": text,
            "annotations": [{
                "type": "speech_metadata",
                "style": "Read aloud in American English with a playful, energetic, sarcastic female voice."
            }]
        }]
    }],
    "response_format": {
        "type": "audio",
        "mime_type": "audio/wav"
    },
    "generation_config": {
        "speech_config": [{"voice": "Kore"}]
    }
}

request = urllib.request.Request(
    "https://generativelanguage.googleapis.com/v1beta/interactions",
    data=json.dumps(body).encode(),
    headers={
        "Content-Type": "application/json",
        "x-goog-api-key": key
    }
)

with urllib.request.urlopen(request, timeout=120) as response:
    result = json.load(response)

for step in result.get("steps", []):
    if step.get("type") == "model_output":
        for content in step.get("content", []):
            if content.get("type") == "audio" and content.get("data"):
                audio = base64.b64decode(content["data"])
                if audio[:4] != b"RIFF" or audio[8:12] != b"WAVE":
                    raise SystemExit("Unexpected audio format.")
                output.parent.mkdir(exist_ok=True)
                output.write_bytes(audio)
                print("SUCCESS: Story permanently recorded.")
                raise SystemExit

raise SystemExit("No audio returned.")

import os
from openai import OpenAI

client = OpenAI(
    base_url=os.getenv("BIONIC_BASE_URL", "http://localhost:1235/v1"),
    api_key=os.getenv("BIONIC_API_KEY", "dummy"),
)

item = "broom"
next_item = "blueberry"
cell = "Hallway"
glue = "NPC"

response = client.chat.completions.create(
    model="google/gemma-4-12b-qat",
    messages=[
        {
            "role": "system",
            "content": (
                "Write exactly one vivid sentence. The blocker must prevent "
                "acquiring the current item and be cleared by the next item."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Current item: {item}. Next item: {next_item}. "
                f"Cell: {cell}. Preferred glue: {glue}. "
                "Return only the blocker sentence."
            ),
        },
    ],
    temperature=0.7,
    max_tokens=1000,
)

content = response.choices[0].message.content
print(content or "(No final response; increase max_tokens)")
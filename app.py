import os

from openai import OpenAI

api_key = os.environ.get("FEATHERLESS_API_KEY")
if not api_key:
    raise SystemExit("Set FEATHERLESS_API_KEY before running this script.")

client = OpenAI(
    base_url="https://api.featherless.ai/v1", 
    api_key=api_key
)

print("GLM 5.2 se response mang rahe hain...\n")

try:
    # Yahan humne exact model ID 'zai-org/GLM-5.2' daal di hai
    response = client.chat.completions.create(
        model="zai-org/GLM-5.2", 
        messages=[
            {"role": "user", "content": "Tell me a coding joke in Hindi."}
        ]
    )
    print("--- GLM 5.2 Ka Jawab ---")
    print(response.choices[0].message.content)

except Exception as e:
    print(f"Kuch error aaya: {e}")
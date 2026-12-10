import re


def supported_example_theme(part_name: str, content: bytes) -> bytes:
    """Keep the example's Latin and Arabic theme fonts without changing its text or styles."""
    if part_name != "word/theme/theme1.xml":
        return content
    return re.sub(rb'(?m)^\s*<a:font script="(?!Arab"|Latn")[^"]+" typeface="[^"]*"/>', b"", content)

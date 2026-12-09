import re

SENTENCE_END = re.compile(r'[。！？!?；;…]+[”’」』】）》」]*|\.(?=\s|$)|\n+')
CLAUSE_END = re.compile(r'[，、,：:]+[”’」』]*')
MAX_RENDER_CHARACTERS = 96


def render_chunks(text):
    while len(text) > MAX_RENDER_CHARACTERS:
        window = text[:MAX_RENDER_CHARACTERS]
        end = max((match.end() for match in SENTENCE_END.finditer(window)), default=0)
        if end < MAX_RENDER_CHARACTERS // 3:
            end = max((match.end() for match in CLAUSE_END.finditer(window)), default=end)
        if not end:
            end = window.rfind(" ") + 1 or len(window)
        yield text[:end].strip()
        text = text[end:].lstrip()
    if text:
        yield text.strip()

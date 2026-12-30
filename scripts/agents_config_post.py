"""Write the agent setup blog post's Markdown source from the /agents-config/ page.

sync_agents_config.sh runs this, so the post always holds the same text as the page.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "public/agents-config/index.html"
POST = ROOT / "src/blog/content/sources_md/20261230_agent_setup.md"

html = PAGE.read_text()
body = re.search(r'<main class="content">\n(.*)</main>', html, re.S)[1]
# The post page already shows the title and the description.
body, count = re.subn(r'\A<h1.*?</h1>\n<p class="lede">.*?</p>\n', "", body, flags=re.S)
assert count == 1, "the page's title and lede have changed"

# Only the "Expand everything" button. The rest of the page's script is for its own menu.
script = """<script>
const button = document.getElementById("toggle");
button.addEventListener("click", () => {
  const open = button.textContent === "Expand everything";
  document.querySelectorAll(".article-body details").forEach((d) => { d.open = open; });
  button.textContent = open ? "Collapse everything" : "Expand everything";
});
</script>
"""

image = (
    "![Cartoon of me in a black t-shirt handing a big blue book titled Rules to three robots, "
    "two of them labelled Claude Code and Codex, with an open toolbox on the desk and a cat "
    "in glasses reading its own copy](images/agent-setup/sharing-the-rules.webp)"
)

# A raw block, so pandoc passes the HTML through unchanged.
fence = "`" * 12
POST.write_text(f"{image}\n\n{fence}{{=html}}\n{body}{script}{fence}\n")

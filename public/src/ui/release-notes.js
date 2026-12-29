const allowed = new Set([
  "h3", "h4", "p", "br", "hr", "ul", "ol", "li", "strong", "b", "em", "i",
  "u", "s", "mark", "small", "code", "pre", "blockquote", "a", "span", "div"
]);

// Parse inertly and copy only formatting. Never attach the source elements.
function copyContent(source, target) {
  for (const node of source.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      target.append(node.data);
      continue;
    }
    if (!allowed.has(node.localName)) continue;
    const element = document.createElement(node.localName);
    if (node.localName === "a" && node.hasAttribute("href")) {
      try {
        const url = new URL(node.getAttribute("href"), document.baseURI);
        if (url.protocol === "https:" || url.protocol === "http:") {
          element.href = url.href;
          element.target = "_blank";
          element.rel = "noopener noreferrer";
        }
      } catch {
        // Keep the label readable even if the destination is malformed.
      }
    }
    copyContent(node, element);
    target.append(element);
  }
}

export function renderReleaseNotes(container, notes) {
  const template = document.createElement("template");
  template.innerHTML = notes;
  container.replaceChildren();
  if (!template.content.childElementCount) {
    container.innerText = notes;
    return;
  }
  copyContent(template.content, container);
}

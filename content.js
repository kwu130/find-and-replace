(() => {
  if (window.__findAndReplaceContentLoaded) {
    return;
  }
  window.__findAndReplaceContentLoaded = true;

  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "IFRAME", "OBJECT", "CANVAS"]);
  const EDITABLE_SELECTOR = "textarea, input[type='text'], input[type='search'], input[type='url'], input[type='email'], input[type='tel'], input:not([type]), [contenteditable=''], [contenteditable='true']";

  window.__findAndReplaceRun = runFindAndReplace;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "FAR_RUN") {
      return false;
    }

    try {
      const result = runFindAndReplace(message);
      sendResponse({ ok: true, ...result });
    } catch (error) {
      sendResponse({ ok: false, error: error?.message || "执行失败。" });
    }

    return true;
  });

  function runFindAndReplace(options) {
    const { action, findText, replaceText = "", matchCase = false } = options;
    const matcher = createMatcher(findText, matchCase);
    const editableElements = collectEditableElements();
    const editableRoots = new Set(editableElements);
    let matches = 0;
    let replacements = 0;
    let changedNodes = 0;

    for (const element of editableElements) {
      const result = processEditableElement(element, matcher, replaceText, action);
      matches += result.matches;
      replacements += result.replacements;
      changedNodes += result.changedNodes;
    }

    for (const node of collectTextNodes(editableRoots)) {
      const original = node.nodeValue || "";
      const count = countMatches(original, matcher);
      matches += count;

      if (action === "replace" && count > 0) {
        node.nodeValue = original.replace(matcher, replaceText);
        replacements += count;
        changedNodes += 1;
      }
    }

    return { matches, replacements, changedNodes };
  }

  function createMatcher(findText, matchCase) {
    return new RegExp(escapeRegExp(findText), matchCase ? "g" : "gi");
  }

  function processEditableElement(element, matcher, replaceText, action) {
    if (isFormField(element)) {
      return processFormField(element, matcher, replaceText, action);
    }

    return processContentEditable(element, matcher, replaceText, action);
  }

  function processFormField(element, matcher, replaceText, action) {
    const original = element.value || "";
    const matches = countMatches(original, matcher);
    if (action !== "replace" || matches === 0) {
      return { matches, replacements: 0, changedNodes: 0 };
    }

    element.focus();
    element.value = original.replace(matcher, replaceText);
    notifyValueChanged(element);
    return { matches, replacements: matches, changedNodes: 1 };
  }

  function processContentEditable(element, matcher, replaceText, action) {
    const nodes = collectTextNodes(new Set(), element);
    let matches = 0;
    let replacements = 0;
    let changedNodes = 0;

    for (const node of nodes) {
      const original = node.nodeValue || "";
      const count = countMatches(original, matcher);
      matches += count;

      if (action === "replace" && count > 0) {
        node.nodeValue = original.replace(matcher, replaceText);
        replacements += count;
        changedNodes += 1;
      }
    }

    if (changedNodes > 0) {
      notifyValueChanged(element);
    }

    return { matches, replacements, changedNodes };
  }

  function collectEditableElements() {
    return Array.from(document.querySelectorAll(EDITABLE_SELECTOR))
      .filter((element) => isVisible(element) && !element.disabled && !element.readOnly)
      .filter((element, index, elements) => {
        if (!element.isContentEditable) {
          return true;
        }

        return !elements.some((other) => other !== element && other.contains(element) && other.isContentEditable);
      });
  }

  function collectTextNodes(editableRoots, root = document.body) {
    if (!root) {
      return [];
    }

    const nodes = [];
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent || shouldSkip(parent, editableRoots)) {
            return NodeFilter.FILTER_REJECT;
          }

          return node.nodeValue ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
      }
    );

    while (walker.nextNode()) {
      nodes.push(walker.currentNode);
    }

    return nodes;
  }

  function shouldSkip(element, editableRoots) {
    if (SKIP_TAGS.has(element.tagName)) {
      return true;
    }

    for (const root of editableRoots) {
      if (root === element || root.contains(element)) {
        return true;
      }
    }

    return false;
  }

  function countMatches(text, matcher) {
    matcher.lastIndex = 0;
    const matches = text.match(matcher);
    matcher.lastIndex = 0;
    return matches ? matches.length : 0;
  }

  function notifyValueChanged(element) {
    element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function isFormField(element) {
    return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
  }

  function isVisible(element) {
    const style = window.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden";
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
})();

const findTextInput = document.getElementById("findText");
const replaceTextInput = document.getElementById("replaceText");
const matchCaseInput = document.getElementById("matchCase");
const findButton = document.getElementById("findButton");
const replaceButton = document.getElementById("replaceButton");
const statusText = document.getElementById("status");

const storageKey = "findAndReplace:lastOptions";

restoreOptions();

findButton.addEventListener("click", () => runAction("count"));
replaceButton.addEventListener("click", () => runAction("replace"));

async function restoreOptions() {
  const saved = await chrome.storage?.local?.get(storageKey).catch(() => undefined);
  const options = saved?.[storageKey];
  if (!options) {
    return;
  }

  findTextInput.value = options.findText || "";
  replaceTextInput.value = options.replaceText || "";
  matchCaseInput.checked = Boolean(options.matchCase);
}

async function runAction(action) {
  const findText = findTextInput.value;
  const replaceText = replaceTextInput.value;
  const matchCase = matchCaseInput.checked;

  if (!findText) {
    setStatus("\u8bf7\u8f93\u5165\u8981\u67e5\u627e\u7684\u5185\u5bb9\u3002", true);
    return;
  }

  setBusy(true);
  setStatus("\u6b63\u5728\u5904\u7406\u5f53\u524d\u9875\u9762...");

  try {
    await chrome.storage?.local?.set({
      [storageKey]: { findText, replaceText, matchCase }
    }).catch(() => undefined);

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      setStatus("\u6ca1\u6709\u627e\u5230\u5f53\u524d\u6807\u7b7e\u9875\u3002", true);
      return;
    }

    const result = await runInFrames(tab.id, {
      action,
      findText,
      replaceText,
      matchCase
    });

    if (!result?.ok) {
      setStatus(result?.error || "\u5f53\u524d\u9875\u9762\u6682\u65f6\u65e0\u6cd5\u5904\u7406\u3002", true);
      return;
    }

    if (action === "count") {
      setStatus(`\u627e\u5230 ${result.matches} \u5904\u5339\u914d\u3002`);
      return;
    }

    setStatus(`\u5df2\u66ff\u6362 ${result.replacements} \u5904\uff0c\u6d89\u53ca ${result.changedNodes} \u4e2a\u6587\u672c\u533a\u57df\u3002`);
  } catch (error) {
    setStatus(getFriendlyError(error), true);
  } finally {
    setBusy(false);
  }
}

async function runInFrames(tabId, payload) {
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: ["content.js"]
  });

  const frameResults = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: (command) => {
      if (typeof window.__findAndReplaceRun !== "function") {
        return null;
      }

      try {
        return { ok: true, ...window.__findAndReplaceRun(command) };
      } catch (error) {
        return { ok: false, error: error?.message || "Execution failed." };
      }
    },
    args: [payload]
  });

  return mergeFrameResults(frameResults.map((item) => item.result).filter(Boolean));
}

function mergeFrameResults(results) {
  return results.reduce(
    (merged, item) => {
      if (!item?.ok) {
        merged.error = item?.error || merged.error;
        return merged;
      }

      merged.ok = true;
      merged.matches += item.matches || 0;
      merged.replacements += item.replacements || 0;
      merged.changedNodes += item.changedNodes || 0;
      return merged;
    },
    { ok: false, matches: 0, replacements: 0, changedNodes: 0, error: "" }
  );
}

function getFriendlyError(error) {
  const message = error?.message || "";
  if (message.includes("Cannot access") || message.includes("chrome://")) {
    return "Chrome \u5185\u7f6e\u9875\u9762\u548c\u6269\u5c55\u5546\u5e97\u9875\u9762\u4e0d\u652f\u6301\u6ce8\u5165\u811a\u672c\u3002";
  }

  return message || "\u6267\u884c\u5931\u8d25\u3002";
}

function setBusy(isBusy) {
  findButton.disabled = isBusy;
  replaceButton.disabled = isBusy;
}

function setStatus(message, isError = false) {
  statusText.textContent = message;
  statusText.classList.toggle("error", isError);
}

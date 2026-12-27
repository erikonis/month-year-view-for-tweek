// Only extension pages may read the saved tasks. Firefox may lack this call.
chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });

// The view works only inside Tweek.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: 'https://tweek.so/' });
});

// Sent when the person uses Tweek's own page, so saved tasks may be out of date.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === chrome.runtime.id && message === 'used-tweek') {
    chrome.storage.local.set({ usedTweekAt: Date.now() });
  }
});

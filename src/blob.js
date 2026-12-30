'use strict';

// Hands over long texts to download, as data: addresses may only have 2 MB, and the background can't make others.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message.to !== 'blob') return;
    reply(URL.createObjectURL(new Blob([message.text], { type: message.type })));
});

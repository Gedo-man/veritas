/**
 * Right-click menu of the veritas toolbar icon.
 * To add an item: add a line to MENU_ITEMS and an action with the same id in panel.js (menuActions).
 * The panel does the work, because only it can ask the user to confirm.
 */
export const MENU_ITEMS = [
    {id: 'clear-page', title: 'Delete page conversations'},
    {id: 'clear-all', title: 'Delete all conversations'}
];

// Right-click on selected text: open the page popup there. The click grants this tab to the extension
// (activeTab), so no permission for all sites is needed. Top frame only, like the rest of the popup.
const ASK = 'ask-veritas';
async function askAbout(tab, frameId = 0) {
    if (frameId || tab.incognito) return;
    await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['vendor/katex.min.js', 'math.js', 'selection-ui.js']});
    await chrome.tabs.sendMessage(tab.id, {type: 'veritas-ask'});
}

/** Called once by worker.js. */
export function setupMenu() {
    chrome.runtime.onInstalled.addListener(() => chrome.contextMenus.removeAll(() => {
        for (const item of MENU_ITEMS) chrome.contextMenus.create({...item, contexts: ['action']});
        chrome.contextMenus.create({id: ASK, title: 'Ask veritas', contexts: ['selection']});
    }));
    chrome.contextMenus.onClicked.addListener((info, tab) => {
        if (!tab?.id) return;
        if (info.menuItemId === ASK) { askAbout(tab, info.frameId).catch(() => {}); return; }
        chrome.sidePanel.open({tabId: tab.id}).catch(() => {});   // must come first: needs the user's click
        chrome.storage.session.set({menuRequest: {action: info.menuItemId, tabId: tab.id, at: Date.now()}});
    });
}

/** Called by the panel: returns the action clicked for this tab, once, or null. Old clicks are ignored. */
export async function takeMenuRequest(tabId) {
    return navigator.locks.request('veritas-menu', async () => {
        const {menuRequest} = await chrome.storage.session.get('menuRequest');
        if (!menuRequest || menuRequest.tabId !== tabId) return null;
        await chrome.storage.session.remove('menuRequest');
        return Date.now() - menuRequest.at < 10000 ? menuRequest.action : null;
    });
}

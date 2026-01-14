// State
let bookmarkTree = [];

// DOM Elements
const container = document.getElementById('bookmarksContainer');
const searchInput = document.getElementById('searchInput');

// Initialize
document.addEventListener('DOMContentLoaded', init);

async function init() {
    try {
        // Get bookmarks
        const tree = await chrome.bookmarks.getTree();
        bookmarkTree = tree[0].children || [];

        renderBookmarks(bookmarkTree);
    } catch (error) {
        console.error('Failed to load bookmarks:', error);
        showEmptyState('无法加载书签');
    }
}

// Render bookmarks
function renderBookmarks(nodes, searchQuery = '') {
    container.innerHTML = '';

    if (!nodes || nodes.length === 0) {
        showEmptyState('暂无书签');
        return;
    }

    const query = searchQuery.toLowerCase().trim();

    nodes.forEach(node => {
        if (node.children && node.children.length > 0) {
            const folderEl = createFolder(node, query);
            if (folderEl) {
                container.appendChild(folderEl);
            }
        }
    });
}

// Create folder element
function createFolder(folder, searchQuery = '') {
    const children = folder.children || [];

    // Filter bookmarks (no custom order needed, Chrome maintains order)
    let bookmarks = children.filter(child => child.url);
    let subfolders = children.filter(child => child.children);

    // Apply search filter
    if (searchQuery) {
        bookmarks = bookmarks.filter(b =>
            b.title.toLowerCase().includes(searchQuery) ||
            (b.url && b.url.toLowerCase().includes(searchQuery))
        );

        // If no matches in this folder, skip it
        if (bookmarks.length === 0 && subfolders.length === 0) {
            return null;
        }
    }

    const folderEl = document.createElement('div');
    folderEl.className = 'folder';
    folderEl.dataset.folderId = folder.id;

    // Folder header
    const header = document.createElement('div');
    header.className = 'folder-header';
    header.innerHTML = `
    <svg class="folder-icon" viewBox="0 0 24 24" fill="currentColor">
      <path d="M3 7c0-1.1.9-2 2-2h4l2 2h8c1.1 0 2 .9 2 2v8c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2V7z"/>
    </svg>
    <span class="folder-title">${escapeHtml(folder.title || '书签')}</span>
    <span class="folder-count">${bookmarks.length}</span>
    <svg class="folder-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <polyline points="6 9 12 15 18 9"></polyline>
    </svg>
  `;

    header.addEventListener('click', () => {
        folderEl.classList.toggle('collapsed');
        // Save collapse state
        saveCollapseState(folder.id, folderEl.classList.contains('collapsed'));
    });

    // Folder content
    const content = document.createElement('div');
    content.className = 'folder-content';
    content.dataset.folderId = folder.id;

    bookmarks.forEach(bookmark => {
        const bookmarkEl = createBookmarkItem(bookmark, folder.id);
        content.appendChild(bookmarkEl);
    });

    // Enable folder content as drop target
    setupFolderDropTarget(content, folder.id);

    folderEl.appendChild(header);
    folderEl.appendChild(content);

    // Restore collapse state
    const isCollapsed = getCollapseState(folder.id);
    if (isCollapsed) {
        folderEl.classList.add('collapsed');
    }

    // Recursively add subfolders
    subfolders.forEach(subfolder => {
        const subfolderEl = createFolder(subfolder, searchQuery);
        if (subfolderEl) {
            container.appendChild(subfolderEl);
        }
    });

    return folderEl;
}

// Create bookmark item element
function createBookmarkItem(bookmark, folderId) {
    const item = document.createElement('a');
    item.className = 'bookmark-item';
    item.href = bookmark.url;
    item.draggable = true;
    item.dataset.bookmarkId = bookmark.id;
    item.dataset.folderId = folderId;

    const faviconUrl = getFaviconUrl(bookmark.url);
    const hostname = getHostname(bookmark.url);

    item.innerHTML = `
    <div class="favicon-wrapper">
      <img class="bookmark-favicon" src="${faviconUrl}" alt="" onerror="this.style.display='none'; this.parentElement.querySelector('.favicon-default').style.display='flex';">
      <div class="bookmark-favicon favicon-default" style="display:none;">
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
        </svg>
      </div>
      <div class="favicon-loading">
        <svg class="spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
          <path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/>
        </svg>
      </div>
    </div>
    <div class="bookmark-info">
      <div class="bookmark-title">${escapeHtml(bookmark.title || hostname)}</div>
      <div class="bookmark-url">${escapeHtml(hostname)}</div>
    </div>
    <svg class="drag-handle" viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 6h2v2H8V6zm6 0h2v2h-2V6zM8 11h2v2H8v-2zm6 0h2v2h-2v-2zm-6 5h2v2H8v-2zm6 0h2v2h-2v-2z"/>
    </svg>
  `;

    // Handle click - show loading and prevent if dragging
    item.addEventListener('click', (e) => {
        if (item.classList.contains('dragging')) {
            e.preventDefault();
            return;
        }
        // Add loading state
        item.classList.add('loading');
    });

    // Drag start
    item.addEventListener('dragstart', (e) => {
        globalDraggedItem = item;
        globalDraggedBookmarkId = bookmark.id;
        globalDraggedFromFolderId = folderId;
        item.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', bookmark.id);
    });

    // Drag end
    item.addEventListener('dragend', () => {
        item.classList.remove('dragging');
        globalDraggedItem = null;
        globalDraggedBookmarkId = null;
        globalDraggedFromFolderId = null;

        // Remove all drag-over states
        document.querySelectorAll('.drag-over, .folder-drag-over').forEach(el => {
            el.classList.remove('drag-over', 'folder-drag-over');
        });
    });

    return item;
}

// Global drag state
let globalDraggedItem = null;
let globalDraggedBookmarkId = null;
let globalDraggedFromFolderId = null;

// Setup folder as a drop target
function setupFolderDropTarget(folderContent, folderId) {
    folderContent.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';

        // Visual reordering within folder
        if (globalDraggedItem) {
            const afterElement = getDragAfterElement(folderContent, e.clientY);

            if (afterElement) {
                folderContent.insertBefore(globalDraggedItem, afterElement);
            } else {
                folderContent.appendChild(globalDraggedItem);
            }
        }
    });

    folderContent.addEventListener('dragenter', (e) => {
        e.preventDefault();
        e.stopPropagation();

        // Highlight folder when dragging from different folder
        if (globalDraggedFromFolderId && globalDraggedFromFolderId !== folderId) {
            folderContent.closest('.folder')?.classList.add('folder-drag-over');
        }

        if (e.target.classList.contains('bookmark-item') && e.target !== globalDraggedItem) {
            e.target.classList.add('drag-over');
        }
    });

    folderContent.addEventListener('dragleave', (e) => {
        if (e.target.classList.contains('bookmark-item')) {
            e.target.classList.remove('drag-over');
        }

        // Remove folder highlight when leaving
        const folder = folderContent.closest('.folder');
        if (folder && !folder.contains(e.relatedTarget)) {
            folder.classList.remove('folder-drag-over');
        }
    });

    folderContent.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();

        // Remove all visual states
        document.querySelectorAll('.drag-over, .folder-drag-over').forEach(el => {
            el.classList.remove('drag-over', 'folder-drag-over');
        });

        if (!globalDraggedBookmarkId) return;

        // Get the new order of bookmarks in this folder
        const items = folderContent.querySelectorAll('.bookmark-item');
        const bookmarkIds = [...items].map(item => item.dataset.bookmarkId);
        const newIndex = bookmarkIds.indexOf(globalDraggedBookmarkId);

        try {
            // Move the bookmark to the new folder and position
            await chrome.bookmarks.move(globalDraggedBookmarkId, {
                parentId: folderId,
                index: newIndex >= 0 ? newIndex : undefined
            });

            // Update the data-folder-id attribute
            if (globalDraggedItem) {
                globalDraggedItem.dataset.folderId = folderId;
            }

            // Update folder counts
            updateFolderCounts();

            showToast('书签已移动');
        } catch (error) {
            console.error('Failed to move bookmark:', error);
            showToast('移动失败');

            // Refresh to restore correct state
            const tree = await chrome.bookmarks.getTree();
            bookmarkTree = tree[0].children || [];
            renderBookmarks(bookmarkTree);
        }
    });
}

// Get element to insert before during drag
function getDragAfterElement(container, y) {
    const draggableElements = [...container.querySelectorAll('.bookmark-item:not(.dragging)')];

    return draggableElements.reduce((closest, child) => {
        const box = child.getBoundingClientRect();
        const offset = y - box.top - box.height / 2;

        if (offset < 0 && offset > closest.offset) {
            return { offset, element: child };
        } else {
            return closest;
        }
    }, { offset: Number.NEGATIVE_INFINITY }).element;
}

// Update all folder counts after moving
function updateFolderCounts() {
    document.querySelectorAll('.folder').forEach(folder => {
        const count = folder.querySelectorAll('.folder-content > .bookmark-item').length;
        const countEl = folder.querySelector('.folder-count');
        if (countEl) {
            countEl.textContent = count;
        }
    });
}

// Collapse state management
const COLLAPSE_KEY = 'folder_collapse_state';
let collapseState = {};

// Load collapse state from storage on init
(async () => {
    const stored = await chrome.storage.local.get(COLLAPSE_KEY);
    collapseState = stored[COLLAPSE_KEY] || {};
})();

function saveCollapseState(folderId, isCollapsed) {
    collapseState[folderId] = isCollapsed;
    chrome.storage.local.set({ [COLLAPSE_KEY]: collapseState });
}

function getCollapseState(folderId) {
    return collapseState[folderId] || false;
}

// Search functionality
searchInput.addEventListener('input', debounce((e) => {
    renderBookmarks(bookmarkTree, e.target.value);
}, 200));

// Utility functions
function getFaviconUrl(url) {
    try {
        const urlObj = new URL(url);
        return `https://www.google.com/s2/favicons?domain=${urlObj.hostname}&sz=32`;
    } catch {
        return '';
    }
}

function getHostname(url) {
    try {
        return new URL(url).hostname;
    } catch {
        return url;
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

function showEmptyState(message) {
    container.innerHTML = `
    <div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
      </svg>
      <p>${escapeHtml(message)}</p>
    </div>
  `;
}

// ==========================================
// Background Settings
// ==========================================

const BG_SETTINGS_KEY = 'background_settings';

// Default background settings
const defaultBgSettings = {
    type: 'none',  // 'none' | 'url' | 'upload'
    url: '',
    imageData: '',  // Base64 encoded image for uploads
    opacity: 50,
    blur: 0
};

let bgSettings = { ...defaultBgSettings };

// Background DOM elements
const settingsBtn = document.getElementById('settingsBtn');
const settingsPanel = document.getElementById('settingsPanel');
const settingsClose = document.getElementById('settingsClose');
const bgTypeRadios = document.querySelectorAll('input[name="bgType"]');
const bgUrlSection = document.querySelector('.bg-url-section');
const bgUploadSection = document.querySelector('.bg-upload-section');
const bgUrlInput = document.getElementById('bgUrlInput');
const bgFileInput = document.getElementById('bgFileInput');
const uploadArea = document.getElementById('uploadArea');
const bgOpacity = document.getElementById('bgOpacity');
const opacityValue = document.getElementById('opacityValue');
const bgBlur = document.getElementById('bgBlur');
const blurValue = document.getElementById('blurValue');
const resetBtn = document.getElementById('resetBg');
const saveBtn = document.getElementById('saveBg');
const backgroundOverlay = document.getElementById('backgroundOverlay');

// Initialize background settings
async function initBackground() {
    try {
        const stored = await chrome.storage.local.get(BG_SETTINGS_KEY);
        if (stored[BG_SETTINGS_KEY]) {
            bgSettings = { ...defaultBgSettings, ...stored[BG_SETTINGS_KEY] };
        }
        applyBackground();
        updateSettingsUI();
    } catch (error) {
        console.error('Failed to load background settings:', error);
    }
}

// Apply background to the page
function applyBackground() {
    const overlay = backgroundOverlay;

    if (bgSettings.type === 'none') {
        overlay.style.backgroundImage = 'none';
    } else if (bgSettings.type === 'url' && bgSettings.url) {
        overlay.style.backgroundImage = `url(${bgSettings.url})`;
    } else if (bgSettings.type === 'upload' && bgSettings.imageData) {
        overlay.style.backgroundImage = `url(${bgSettings.imageData})`;
    } else {
        overlay.style.backgroundImage = 'none';
    }

    // Apply opacity and blur
    const overlayOpacity = bgSettings.opacity / 100;
    overlay.style.setProperty('--bg-overlay-opacity', 1 - overlayOpacity);
    overlay.style.filter = bgSettings.blur > 0 ? `blur(${bgSettings.blur}px)` : 'none';
}

// Update settings panel UI to reflect current settings
function updateSettingsUI() {
    // Update radio buttons
    bgTypeRadios.forEach(radio => {
        radio.checked = radio.value === bgSettings.type;
    });

    // Show/hide sections
    updateSectionVisibility();

    // Update input values
    bgUrlInput.value = bgSettings.url || '';
    bgOpacity.value = bgSettings.opacity;
    opacityValue.textContent = `${bgSettings.opacity}%`;
    bgBlur.value = bgSettings.blur;
    blurValue.textContent = `${bgSettings.blur}px`;
}

// Show/hide sections based on background type
function updateSectionVisibility() {
    const selectedType = document.querySelector('input[name="bgType"]:checked')?.value || 'none';

    bgUrlSection.style.display = selectedType === 'url' ? 'block' : 'none';
    bgUploadSection.style.display = selectedType === 'upload' ? 'block' : 'none';
}

// Settings panel toggle
settingsBtn.addEventListener('click', () => {
    settingsPanel.classList.add('open');
});

settingsClose.addEventListener('click', () => {
    settingsPanel.classList.remove('open');
});

// Close panel when clicking outside
document.addEventListener('click', (e) => {
    if (settingsPanel.classList.contains('open') &&
        !settingsPanel.contains(e.target) &&
        !settingsBtn.contains(e.target)) {
        settingsPanel.classList.remove('open');
    }
});

// Background type change
bgTypeRadios.forEach(radio => {
    radio.addEventListener('change', updateSectionVisibility);
});

// Opacity slider
bgOpacity.addEventListener('input', (e) => {
    opacityValue.textContent = `${e.target.value}%`;
});

// Blur slider
bgBlur.addEventListener('input', (e) => {
    blurValue.textContent = `${e.target.value}px`;
});

// Upload area click
uploadArea.addEventListener('click', () => {
    bgFileInput.click();
});

// Upload area drag and drop
uploadArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadArea.classList.add('drag-over');
});

uploadArea.addEventListener('dragleave', () => {
    uploadArea.classList.remove('drag-over');
});

uploadArea.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadArea.classList.remove('drag-over');

    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) {
        handleImageFile(file);
    }
});

// File input change
bgFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
        handleImageFile(file);
    }
});

// Handle uploaded image file
function handleImageFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
        bgSettings.imageData = e.target.result;
        // Update upload area to show preview
        uploadArea.innerHTML = `
      <img src="${e.target.result}" style="max-width: 100%; max-height: 120px; border-radius: 8px; object-fit: cover;">
      <span>点击更换图片</span>
      <input type="file" id="bgFileInput" accept="image/*" hidden>
    `;
        // Re-attach file input listener
        const newFileInput = document.getElementById('bgFileInput');
        newFileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) handleImageFile(file);
        });
    };
    reader.readAsDataURL(file);
}

// Save button
saveBtn.addEventListener('click', async () => {
    const selectedType = document.querySelector('input[name="bgType"]:checked')?.value || 'none';

    bgSettings.type = selectedType;
    bgSettings.url = bgUrlInput.value.trim();
    bgSettings.opacity = parseInt(bgOpacity.value);
    bgSettings.blur = parseInt(bgBlur.value);

    try {
        await chrome.storage.local.set({ [BG_SETTINGS_KEY]: bgSettings });
        applyBackground();
        settingsPanel.classList.remove('open');
    } catch (error) {
        console.error('Failed to save background settings:', error);
    }
});

// Reset button
resetBtn.addEventListener('click', async () => {
    bgSettings = { ...defaultBgSettings };

    try {
        await chrome.storage.local.remove(BG_SETTINGS_KEY);
        applyBackground();
        updateSettingsUI();

        // Reset upload area
        uploadArea.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
        <polyline points="17 8 12 3 7 8"/>
        <line x1="12" y1="3" x2="12" y2="15"/>
      </svg>
      <span>点击或拖拽图片到此处</span>
      <input type="file" id="bgFileInput" accept="image/*" hidden>
    `;
        // Re-attach file input listener
        const newFileInput = document.getElementById('bgFileInput');
        newFileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) handleImageFile(file);
        });
    } catch (error) {
        console.error('Failed to reset background settings:', error);
    }
});

// Initialize background on load
initBackground();

// ==========================================
// Context Menu & Edit/Delete
// ==========================================

const contextMenu = document.getElementById('contextMenu');
const editModal = document.getElementById('editModal');
const editModalClose = document.getElementById('editModalClose');
const editModalCancel = document.getElementById('editModalCancel');
const editModalSave = document.getElementById('editModalSave');
const editBookmarkTitle = document.getElementById('editBookmarkTitle');
const editBookmarkUrl = document.getElementById('editBookmarkUrl');

let currentContextBookmark = null; // { id, url, title, element }

// Show context menu on right-click
document.addEventListener('contextmenu', (e) => {
    const bookmarkItem = e.target.closest('.bookmark-item');

    if (bookmarkItem) {
        e.preventDefault();

        currentContextBookmark = {
            id: bookmarkItem.dataset.bookmarkId,
            url: bookmarkItem.href,
            title: bookmarkItem.querySelector('.bookmark-title').textContent,
            element: bookmarkItem
        };

        // Position context menu
        const x = Math.min(e.clientX, window.innerWidth - 200);
        const y = Math.min(e.clientY, window.innerHeight - 200);

        contextMenu.style.left = `${x}px`;
        contextMenu.style.top = `${y}px`;
        contextMenu.classList.add('visible');
    } else {
        hideContextMenu();
    }
});

// Hide context menu on click outside
document.addEventListener('click', (e) => {
    if (!contextMenu.contains(e.target)) {
        hideContextMenu();
    }
});

// Hide on scroll
document.addEventListener('scroll', hideContextMenu, true);

// Hide on Escape
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        hideContextMenu();
        hideEditModal();
    }
});

function hideContextMenu() {
    contextMenu.classList.remove('visible');
    currentContextBookmark = null;
}

// Context menu actions
contextMenu.addEventListener('click', async (e) => {
    const action = e.target.closest('.context-menu-item')?.dataset.action;
    if (!action || !currentContextBookmark) return;

    const { id, url, title, element } = currentContextBookmark;

    switch (action) {
        case 'edit':
            showEditModal(id, title, url);
            break;

        case 'openNewTab':
            chrome.tabs.create({ url, active: false });
            break;

        case 'copyUrl':
            await navigator.clipboard.writeText(url);
            showToast('链接已复制');
            break;

        case 'delete':
            if (confirm(`确定要删除书签 "${title}" 吗？`)) {
                try {
                    await chrome.bookmarks.remove(id);
                    element.remove();
                    // Update folder count
                    const folder = element.closest('.folder');
                    if (folder) {
                        const count = folder.querySelectorAll('.bookmark-item').length;
                        folder.querySelector('.folder-count').textContent = count;
                    }
                    showToast('书签已删除');
                } catch (error) {
                    console.error('Failed to delete bookmark:', error);
                    showToast('删除失败');
                }
            }
            break;
    }

    hideContextMenu();
});

// Edit Modal
function showEditModal(id, title, url) {
    editBookmarkTitle.value = title;
    editBookmarkUrl.value = url;
    editModal.dataset.bookmarkId = id;
    editModal.classList.add('visible');
    editBookmarkTitle.focus();
}

function hideEditModal() {
    editModal.classList.remove('visible');
    editModal.dataset.bookmarkId = '';
}

editModalClose.addEventListener('click', hideEditModal);
editModalCancel.addEventListener('click', hideEditModal);

// Click outside modal to close
editModal.addEventListener('click', (e) => {
    if (e.target === editModal) {
        hideEditModal();
    }
});

// Save edited bookmark
editModalSave.addEventListener('click', async () => {
    const id = editModal.dataset.bookmarkId;
    const title = editBookmarkTitle.value.trim();
    const url = editBookmarkUrl.value.trim();

    if (!id || !title || !url) {
        showToast('请填写完整信息');
        return;
    }

    try {
        await chrome.bookmarks.update(id, { title, url });

        // Update DOM
        const bookmarkItem = document.querySelector(`.bookmark-item[data-bookmark-id="${id}"]`);
        if (bookmarkItem) {
            bookmarkItem.href = url;
            bookmarkItem.querySelector('.bookmark-title').textContent = title;
            bookmarkItem.querySelector('.bookmark-url').textContent = getHostname(url);
            // Update favicon
            const favicon = bookmarkItem.querySelector('.bookmark-favicon');
            if (favicon) {
                favicon.src = getFaviconUrl(url);
            }
        }

        hideEditModal();
        showToast('书签已更新');
    } catch (error) {
        console.error('Failed to update bookmark:', error);
        showToast('更新失败');
    }
});

// Toast notification
function showToast(message) {
    // Remove existing toast
    const existingToast = document.querySelector('.toast');
    if (existingToast) existingToast.remove();

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    toast.style.cssText = `
        position: fixed;
        bottom: 24px;
        left: 50%;
        transform: translateX(-50%);
        background: var(--bg-tertiary);
        color: var(--text-primary);
        padding: 12px 24px;
        border-radius: var(--radius-md);
        font-size: 13px;
        z-index: 4000;
        animation: toastIn 0.3s ease;
        border: 1px solid var(--border);
    `;

    document.body.appendChild(toast);

    setTimeout(() => {
        toast.style.animation = 'toastOut 0.3s ease forwards';
        setTimeout(() => toast.remove(), 300);
    }, 2000);
}

// Add toast animation styles
const toastStyles = document.createElement('style');
toastStyles.textContent = `
    @keyframes toastIn {
        from { opacity: 0; transform: translateX(-50%) translateY(20px); }
        to { opacity: 1; transform: translateX(-50%) translateY(0); }
    }
    @keyframes toastOut {
        from { opacity: 1; transform: translateX(-50%) translateY(0); }
        to { opacity: 0; transform: translateX(-50%) translateY(20px); }
    }
`;
document.head.appendChild(toastStyles);

// ==========================================
// Create Folder
// ==========================================

const createFolderBtn = document.getElementById('createFolderBtn');
const createFolderModal = document.getElementById('createFolderModal');
const createFolderModalClose = document.getElementById('createFolderModalClose');
const createFolderCancel = document.getElementById('createFolderCancel');
const createFolderSave = document.getElementById('createFolderSave');
const newFolderName = document.getElementById('newFolderName');

// Show create folder modal
createFolderBtn.addEventListener('click', () => {
    newFolderName.value = '';
    createFolderModal.classList.add('visible');
    newFolderName.focus();
});

// Hide create folder modal
function hideCreateFolderModal() {
    createFolderModal.classList.remove('visible');
}

createFolderModalClose.addEventListener('click', hideCreateFolderModal);
createFolderCancel.addEventListener('click', hideCreateFolderModal);

// Click outside modal to close
createFolderModal.addEventListener('click', (e) => {
    if (e.target === createFolderModal) {
        hideCreateFolderModal();
    }
});

// Create folder
createFolderSave.addEventListener('click', async () => {
    const folderName = newFolderName.value.trim();

    if (!folderName) {
        showToast('请输入文件夹名称');
        return;
    }

    try {
        // Create folder in "Other Bookmarks" (id: "2") by default
        // You can also use "1" for "Bookmarks Bar"
        const newFolder = await chrome.bookmarks.create({
            parentId: '1', // Bookmarks Bar
            title: folderName
        });

        hideCreateFolderModal();
        showToast('文件夹已创建');

        // Refresh bookmarks to show the new folder
        const tree = await chrome.bookmarks.getTree();
        bookmarkTree = tree[0].children || [];
        renderBookmarks(bookmarkTree);

    } catch (error) {
        console.error('Failed to create folder:', error);
        showToast('创建失败');
    }
});

// Enter key to submit
newFolderName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        createFolderSave.click();
    }
});

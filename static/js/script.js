// NeuraChat AI - frontend JS
// Sends messages to /chat and manages UI + localStorage

// Elements
const chatBox = document.getElementById('chatBox');
const sendBtn = document.getElementById('sendBtn');
const userInput = document.getElementById('userInput');
const newChatBtn = document.getElementById('newChatBtn');
const searchInput = document.getElementById('searchInput');
const historyList = document.getElementById('historyList');
const pinChatBtn = document.getElementById('pinChatBtn');
const deleteChatBtn = document.getElementById('deleteChatBtn');
const deleteAllBtn = document.getElementById('deleteAllBtn');
const pinnedChatsEl = document.getElementById('pinnedChats');
const themeToggle = document.getElementById('themeToggle');
const fileInput = document.getElementById('fileInput');
const folderInput = document.getElementById('folderInput');

let currentMessages = [];
let currentEditMessageId = null;
let messageIndexCounter = 0;
let allChats = [];
let pinned = [];
let currentChatId = null;
let attachedFiles = [];
let currentFileContext = '';
const allowedExtensions = ['.py','.java','.cpp','.c','.html','.css','.js','.json','.txt','.md','.pdf','.docx','.csv','.xlsx','.xls','.png','.jpg','.jpeg','.gif','.webp'];
const CHAT_STORAGE_KEY = 'neurachat';

function saveAllChats(){
  localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(allChats));
}

function loadStoredChats(){
  let stored = [];
  try {
    stored = JSON.parse(localStorage.getItem(CHAT_STORAGE_KEY)) || [];
  } catch (error) {
    stored = [];
  }
  allChats = Array.isArray(stored) ? stored.map(chat => ({
    ...chat,
    pinned: Boolean(chat.pinned),
    id: chat.id || Date.now()
  })) : [];
  pinned = allChats.filter(chat => chat.pinned);
}

function getChatTitle(messages){
  const firstUser = messages.find(m => m.role === 'user');
  const raw = firstUser?.content?.trim() || 'New chat';
  const title = raw.slice(0, 30);
  return title.length < raw.length ? title.trim() + '...' : title;
}

function normalizeFileName(file){
  return file.webkitRelativePath || file.name;
}

function getExtension(name){
  return name.slice(name.lastIndexOf('.')).toLowerCase();
}

function isAllowedFile(file){
  return allowedExtensions.includes(getExtension(normalizeFileName(file)));
}

function renderSelectedFiles(files){
  const maxDisplay = 20;
  const names = files.slice(0, maxDisplay).map(f => `- ${normalizeFileName(f)}`);
  let text = `📎 Selected ${files.length} file${files.length === 1 ? '' : 's'}:\n${names.join('\n')}`;
  if(files.length > maxDisplay) text += `\n...and ${files.length - maxDisplay} more file${files.length - maxDisplay === 1 ? '' : 's'}`;
  addBotMessage(text);
}

function handleNewFiles(fileList){
  const files = Array.from(fileList).filter(isAllowedFile);
  if(files.length === 0){
    alert('No supported files selected.');
    return;
  }
  attachedFiles = files;
  currentFileContext = '';
  renderSelectedFiles(attachedFiles);
}

// Utility: render markdown safely
function renderMarkdown(md){
  if(!window.marked || !window.DOMPurify) return md;
  const html = marked.parse(md);
  return DOMPurify.sanitize(html);
}

// Typing indicator
function createTyping(){
  const el = document.createElement('div');
  el.className = 'message bot typing';
  el.innerHTML = `<div class="bubble"><div class="meta small">NeuraChat is typing <i class="fa-solid fa-circle-notch fa-spin" style="margin-left:8px"></i></div></div>`;
  return el;
}

// Scroll helpers
function isChatAtBottom(){
  const threshold = 80;
  return chatBox.scrollHeight - chatBox.clientHeight - chatBox.scrollTop < threshold;
}

function scrollBottom(force=false){
  if(!force && !isChatAtBottom()) return;
  const last = chatBox.lastElementChild;
  if(last){
    try{
      last.scrollIntoView({behavior:'smooth',block:'end'});
      requestAnimationFrame(()=> {
        chatBox.scrollTop = chatBox.scrollHeight;
      });
    } catch(e){
      chatBox.scrollTop = chatBox.scrollHeight;
    }
  } else {
    chatBox.scrollTop = chatBox.scrollHeight;
  }
}

function createMessageId(){
  return `msg-${messageIndexCounter++}`;
}

// Add user message
function addUserMessage(text, messageId = createMessageId()){
  const m = document.createElement('div');
  m.className = 'message user';
  m.dataset.messageId = messageId;
  m.innerHTML = `
    <div class="bubble"><div class="content-html">${escapeHtml(text)}</div></div>
    <div class="message-actions">
      <button class="copy-btn" title="Copy"><i class="fa-regular fa-copy"></i><span>Copy</span></button>
      <button class="edit-btn" title="Edit"><i class="fa-solid fa-pen-to-square"></i><span>Edit</span></button>
    </div>
  `;
  chatBox.appendChild(m);
  scrollBottom();
  return messageId;
}

// Add bot message (with markdown rendering and copy button)
function addBotMessage(text, previousUserId = null){
  const m = document.createElement('div');
  m.className = 'message bot';
  if(previousUserId) m.dataset.previousUserId = previousUserId;
  const html = renderMarkdown(text);
  m.innerHTML = `
    <div class="bubble"><div class="content-html">${html}</div></div>
    <div class="message-actions">
      <button class="copy-btn" title="Copy"><i class="fa-regular fa-copy"></i><span>Copy</span></button>
    </div>
  `;
  chatBox.appendChild(m);
  scrollBottom();
}

// Escape plain text for user messages (so they show safely)
function escapeHtml(s){
  return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// Send message flow
async function sendMessage(){
  const text = userInput.value.trim();
  const hasFiles = attachedFiles.length > 0;
  if(!text && !hasFiles) return;

  const editMessageId = currentEditMessageId;
  currentEditMessageId = null;
  userInput.value = '';

  if(editMessageId){
    currentMessages = currentMessages.filter(m => !(m.role === 'user' && m.id === editMessageId) && !(m.role === 'assistant' && m.previousUserId === editMessageId));
  }

  const userMessageId = editMessageId || createMessageId();
  const messageText = text || (hasFiles ? 'Uploaded files attached.' : '');
  addUserMessage(messageText, userMessageId);
  currentMessages.push({role:'user',content:messageText,id:userMessageId});
  welcomeHide();
  saveCurrentChat();
  const typingEl = createTyping();
  chatBox.appendChild(typingEl);
  scrollBottom(true);
  try{
    let res;
    if(hasFiles && !currentFileContext){
      const formData = new FormData();
      formData.append('message', messageText);
      attachedFiles.forEach(file => formData.append('files', file, normalizeFileName(file)));
      res = await fetch('/chat',{
        method:'POST',
        body: formData
      });
    } else {
      const payload = {message: messageText};
      if(currentFileContext) payload.file_context = currentFileContext;
      res = await fetch('/chat',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify(payload)
      });
    }
    const payload = await res.json();
    if(payload.file_context){
      currentFileContext = payload.file_context;
    }
    typingEl.remove();
    const reply = payload.reply || 'No response';
    addBotMessage(reply, userMessageId);
    currentMessages.push({role:'assistant',content:reply,previousUserId:userMessageId});
    if(!currentFileContext && attachedFiles.length > 0 && payload.file_context){
      currentFileContext = payload.file_context;
    }
    saveCurrentChat();
  }catch(err){
    typingEl.remove();
    addBotMessage('❌ Unable to connect to AI.', userMessageId);
    currentMessages.push({role:'assistant',content:'❌ Unable to connect to AI.',previousUserId:userMessageId});
    console.error(err);
  }
}

// Save / update current chat
function saveCurrentChat(){
  if(currentMessages.length===0) return;
  const title = getChatTitle(currentMessages);
  const chatObj = {title,messages:[...currentMessages]};
  if(currentChatId){
    const idx = allChats.findIndex(c=>c.id===currentChatId);
    if(idx!==-1){
      allChats[idx] = {...allChats[idx], ...chatObj};
      const updated = allChats.splice(idx,1)[0];
      allChats.unshift(updated);
    } else {
      const id = Date.now();
      currentChatId = id;
      allChats.unshift({id,...chatObj,pinned:false});
    }
  } else {
    const id = Date.now();
    currentChatId = id;
    allChats.unshift({id,...chatObj,pinned:false});
  }
  saveAllChats();
  loadRecentChats();
}

// Load recent chats list
function loadRecentChats(){
  historyList.innerHTML = '';
  allChats.filter(chat => !chat.pinned).forEach(chat=>{
    const div = document.createElement('div');
    div.className = 'history-item';
    div.dataset.id = chat.id;
    div.innerHTML = `<div class="title">${escapeHtml(chat.title)}</div>`;
    div.onclick = ()=> loadChatById(chat.id);
    historyList.appendChild(div);
  });
}

// Load pinned chats
function loadPinnedChats(){
  pinnedChatsEl.innerHTML = '';
  pinned = allChats.filter(chat => chat.pinned);
  pinned.forEach(chat=>{
    const div = document.createElement('div');
    div.className = 'history-item';
    div.dataset.id = chat.id;
    div.innerHTML = `
      <div class="title">${escapeHtml(chat.title)}</div>
      <button class="unpin-btn" title="Unpin"><i class="fa-solid fa-xmark"></i></button>
    `;
    div.onclick = (event)=>{
      if(event.target.closest('.unpin-btn')) return;
      loadChatById(chat.id);
    };
    const unpinBtn = div.querySelector('.unpin-btn');
    unpinBtn.addEventListener('click', ()=> unpinChat(chat.id));
    pinnedChatsEl.appendChild(div);
  });
}

function unpinChat(id){
  pinned = pinned.filter(chat=>chat.id!==id);
  const idx = allChats.findIndex(chat => chat.id === id);
  if(idx!==-1){
    allChats[idx] = {...allChats[idx], pinned:false};
  }
  saveAllChats();
  loadRecentChats();
  loadPinnedChats();
}

// Load chat by id
function loadChatById(id){
  const chat = allChats.find(c=>c.id===id);
  if(!chat) return;
  loadChat(chat);
}

// Load chat into the chat box
function loadChat(chat){
  chatBox.innerHTML = '';
  currentMessages = [];
  currentChatId = chat.id || null;
  let lastUserId = null;
  chat.messages.forEach(m=>{
    if(m.role === 'user'){
      const id = m.id || createMessageId();
      lastUserId = id;
      m.id = id;
      addUserMessage(m.content, id);
      currentMessages.push({role:'user',content:m.content,id});
    } else {
      const previousUserId = m.previousUserId || lastUserId;
      addBotMessage(m.content, previousUserId);
      currentMessages.push({role:'assistant',content:m.content,previousUserId});
    }
  });
  welcomeHide();
  scrollBottom(true);
}

// Delete current chat
function deleteCurrentChat(){
  if(!currentChatId) return;
  const idx = allChats.findIndex(c=>c.id===currentChatId);
  if(idx!==-1) allChats.splice(idx,1);
  saveAllChats();
  currentChatId = null;
  currentMessages = [];
  chatBox.innerHTML = '';
  welcomeShow();
  loadRecentChats();
  loadPinnedChats();
}

// Delete all chats
function deleteAllChats(){
  if(!confirm('Delete all chats?')) return;
  localStorage.removeItem(CHAT_STORAGE_KEY);
  allChats = [];
  currentMessages = [];
  currentChatId = null;
  chatBox.innerHTML = '';
  historyList.innerHTML = '';
  pinnedChatsEl.innerHTML = '';
  welcomeShow();
}

// Pin current chat
function pinCurrentChat(){
  if(currentMessages.length===0) return alert('No active chat to pin');
  const title = getChatTitle(currentMessages);
  const id = currentChatId || Date.now();
  const idx = allChats.findIndex(c => c.id === id);
  if(idx !== -1){
    allChats[idx] = {...allChats[idx], title, pinned:true, messages:[...currentMessages]};
  } else {
    allChats.unshift({id,title,messages:[...currentMessages], pinned:true});
    currentChatId = id;
  }
  saveAllChats();
  loadRecentChats();
  loadPinnedChats();
  alert('Chat pinned');
}

// Copy and edit button handling (event delegation)
document.addEventListener('click', (e)=>{
  const copyBtn = e.target.closest('.copy-btn');
  if(copyBtn){
    const bubble = copyBtn.closest('.bubble');
    if(!bubble) return;
    const html = bubble.querySelector('.content-html');
    if(!html) return;
    const text = html.innerText || html.textContent || '';
    navigator.clipboard.writeText(text).then(()=> {
      copyBtn.classList.add('copied');
      setTimeout(()=> copyBtn.classList.remove('copied'),1000);
    });
    return;
  }

  const editBtn = e.target.closest('.edit-btn');
  if(editBtn){
    const message = editBtn.closest('.message.user');
    if(!message) return;
    const contentEl = message.querySelector('.content-html');
    if(!contentEl) return;
    const originalText = contentEl.innerText || contentEl.textContent || '';
    const messageId = message.dataset.messageId;
    if(!messageId) return;
    currentEditMessageId = messageId;
    userInput.value = originalText;
    userInput.focus();

    currentMessages = currentMessages.filter(m => !(m.role === 'user' && m.id === messageId) && !(m.role === 'assistant' && m.previousUserId === messageId));

    const nextMessage = message.nextElementSibling;
    if(nextMessage && nextMessage.classList.contains('message') && nextMessage.classList.contains('bot')){
      nextMessage.remove();
    }
    message.remove();
    scrollBottom(true);
  }
});

// Welcome helpers
function welcomeShow(){
  // show a light placeholder if empty
  chatBox.innerHTML = `<div class="center small" style="opacity:.6;padding:40px">Say hi to NeuraChat — try \"Explain transformers in simple terms\"</div>`;
}
function welcomeHide(){
  // keep content as is
  if(chatBox.children.length === 1 && chatBox.children[0].classList.contains('center')) chatBox.innerHTML = '';
}

fileInput && fileInput.addEventListener('change', (e)=>{
  handleNewFiles(e.target.files);
});

folderInput && folderInput.addEventListener('change', (e)=>{
  handleNewFiles(e.target.files);
});

// Search
searchInput.addEventListener('keyup', ()=>{
  const q = searchInput.value.trim().toLowerCase();
  const recentItems = [...historyList.querySelectorAll('.history-item')];
  const pinnedItems = [...pinnedChatsEl.querySelectorAll('.history-item')];
  recentItems.concat(pinnedItems).forEach(it=>{
    const t = it.innerText.toLowerCase();
    it.style.display = t.includes(q) ? 'flex' : 'none';
  });
});

// Auto-resize textarea
userInput.addEventListener('input', function(){
  this.style.height = '44px';
  this.style.height = (this.scrollHeight) + 'px';
});

// Enter to send
userInput.addEventListener('keydown', (e)=>{
  if(e.key === 'Enter' && !e.shiftKey){
    e.preventDefault();
    sendBtn.click();
  }
});

// Buttons
sendBtn.addEventListener('click', sendMessage);
newChatBtn.addEventListener('click', ()=>{
  currentMessages = [];
  currentChatId = null;
  attachedFiles = [];
  currentFileContext = '';
  fileInput && (fileInput.value = '');
  folderInput && (folderInput.value = '');
  chatBox.innerHTML = '';
  userInput.value = '';
  welcomeShow();
});
deleteChatBtn.addEventListener('click', deleteCurrentChat);
deleteAllBtn.addEventListener('click', deleteAllChats);
pinChatBtn.addEventListener('click', pinCurrentChat);

// Theme toggle (simple)
themeToggle && themeToggle.addEventListener('click', ()=>{
  document.documentElement.classList.toggle('light-theme');
});

// Init load
function init(){
  loadStoredChats();
  if(!allChats || allChats.length===0) {
    welcomeShow();
  } else {
    loadRecentChats();
    loadPinnedChats();
  }
}
init();
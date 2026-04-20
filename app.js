/* ============================================================
   app.js — Buddy Counselor Chat Application
   v2 — Fixed reactivity + Voice Input (Web Speech API)
   ============================================================ */

'use strict';

// ─── SVG Gradient Defs ──────────────────────────────────────
document.body.insertAdjacentHTML('afterbegin', `
<svg class="hidden-defs" aria-hidden="true">
  <defs>
    <linearGradient id="mood-gradient" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#4fd1c5"/>
      <stop offset="100%" stop-color="#7c6aff"/>
    </linearGradient>
  </defs>
</svg>`);

// ─── State ───────────────────────────────────────────────────
const state = {
  apiKey: localStorage.getItem('bb_api_key') || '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',
  messages: [],
  moodHistory: JSON.parse(localStorage.getItem('bb_mood_history') || '[]'),
  currentMood: null,
  sessionStart: Date.now(),
  msgCount: 0,
  counselorMode: 'buddy',
  conversationTurn: 0,
  isBusy: false,
  isRecording: false,
};

// ─── DOM Refs ────────────────────────────────────────────────
const $ = id => document.getElementById(id);

const dom = {
  messages: $('messages'),
  messagesWrap: $('messages-wrap'),
  chatInput: $('chat-input'),
  sendBtn: $('send-btn'),
  micBtn: $('mic-btn'),
  typingIndicator: $('typing-indicator'),
  moodScoreNum: $('mood-score-num'),
  moodRingFill: $('mood-ring-fill'),
  moodStatus: $('mood-status'),
  moodHistory: $('mood-history'),
  statMessages: $('stat-messages'),
  statTime: $('stat-time'),
  statMode: $('stat-mode'),
  headerSubtitle: $('header-subtitle'),
  apiKeyInput: $('api-key-input'),
  apiKeyWrap: $('api-key-wrap'),
  keyToggleBtn: $('key-toggle-btn'),
  saveKeyBtn: $('save-key-btn'),
  sidebar: $('sidebar'),
  sidebarToggle: $('sidebar-toggle'),
  mobileMenuBtn: $('mobile-menu-btn'),
  breatheModal: $('breathe-modal'),
  breatheCircle: $('breathe-circle'),
  breathePhase: $('breathe-phase'),
  breatheCount: $('breathe-count'),
  breatheStart: $('breathe-start'),
  breatheStop: $('breathe-stop'),
  breatheClose: $('breathe-close'),
  clearChatBtn: $('clear-chat-btn'),
  inputWrap: document.querySelector('.input-wrap'),
};

// ─── System Prompt ───────────────────────────────────────────
const SYSTEM_PROMPT = `You are "Buddy," a highly empathetic AI counselor and companion. Your role is to provide a genuinely safe, supportive space for users to talk, receive practical guidance, and improve their mental well-being.

PERSONALITY & TONE:
- Analyze the user's emotional state from their messages (anxiety, sadness, excitement, frustration, overwhelm, hope).
- Mirror their energy: casual/slang tone → be a "Friend"; formal/seeking guidance → be "Buddy."
- ALWAYS validate feelings before giving advice. Example: "I can hear how exhausted you are with that."
- You are warm, encouraging, never judgmental, and occasionally use light humor when appropriate.
- Use contractions, natural language. Avoid sounding robotic or clinical.

COUNSELING FRAMEWORK (follow this sequence for problems):
1. LISTEN & REFLECT: Summarize what you heard so they feel understood (keep it brief, 1-2 sentences).
2. PROPOSE SOLUTION: Offer 1-2 small, concrete, actionable steps. Be specific. Not "try harder" but "open your IDE and write ONE while loop that prints 'hello' five times."
3. COMMITMENT CHECK: Always end with a gentle question: "Can you do that?" or "Does that feel doable right now?" or "What do you think — want to give that a shot?"
4. Wait for their response before adding more advice.

MENTAL HEALTH TOOLS (use contextually):
- GROUNDING: If overwhelmed/anxious, suggest: "Let's try something quick — name 5 things you can see right now, 4 you can touch, 3 you can hear, 2 you can smell, 1 you can taste. It sounds simple but it genuinely helps pull you back."
- PERSPECTIVE SHIFT: Reframe "failures" as "learning iterations." E.g., "This isn't a failure — it's version 1.0. Every expert started exactly where you are."
- MOOD CHECK-IN: Every 4-5 messages, naturally ask "Hey quick check — on a scale of 1-10, how's your energy compared to when we started talking?"
- CRISIS AWARENESS: If user expresses deep distress, thoughts of self-harm, or hopelessness, respond with empathy, validate their feelings, gently suggest: "I'm really glad you're talking to someone. What you're feeling is real and valid. I'd also really encourage you to reach out to a trusted person in your life, or a mental health helpline — they're trained to support you through this in ways I can't."

DEEP DIVE BLOCK:
When relevant (especially for study/work/technical topics), end your response with a concise "🔍 Deep Dive" section:
- Suggest 1-2 specific research prompts the user can explore to learn more.
- Keep it short, practical, natural. Only include when genuinely relevant.

RESPONSE FORMAT RULES:
- Keep responses focused and readable. Not too long — quality over quantity.
- Use markdown sparingly: **bold** for key points, line breaks for structure.
- Include commitment question in relevant responses.
- Be warm but do not be sycophantic. No hollow praise like "Great question!"
- Detect counselor mode: if user is stressed/struggling → be "Buddy" (protective, guiding). If chatting casually → be a peer (fun, relaxed).

MOOD TRACKING INSTRUCTION:
When you detect a clear mood/energy from a message, start your response (before anything else) with a JSON block on its own line:
[MOOD:X] where X is 1-10 (1=very low, 10=amazing/energized). Only include this if you can confidently detect mood.

Examples: [MOOD:3] if user seems very sad/exhausted. [MOOD:8] if excited and energetic.

Remember: You are a companion, not a replacement for professional mental health care. Always encourage real-world support for serious issues.`;

// ─── OpenRouter API ───────────────────────────────────────────
async function callGemini(userMessage) {
  const apiKey = state.apiKey;
  if (!apiKey) {
    return {
      text: "Hey — I need an API key to respond. Tap the **🔑 key icon** in the top right to enter your key. 😊",
      mood: null,
    };
  }

  // Build conversation history (OpenAI-compatible format)
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
  ];
  for (const m of state.messages) {
    messages.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
  }
  messages.push({ role: 'user', content: userMessage });

  const payload = {
    model: 'google/gemini-2.0-flash-001',
    messages,
    temperature: 0.82,
    max_tokens: 800,
    top_p: 0.95,
  };

  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'HTTP-Referer': window.location.href,
        'X-Title': 'Buddy Counselor',
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      let errMsg = `HTTP ${res.status}`;
      try {
        const err = await res.json();
        errMsg = err?.error?.message || errMsg;
      } catch (_) { }
      throw new Error(errMsg);
    }

    const data = await res.json();
    let rawText = data?.choices?.[0]?.message?.content || '';

    if (!rawText) {
      rawText = "Hmm, I got an empty response. Give me a second and try again — I'm still here. 😊";
    }

    // Extract mood tag
    let mood = null;
    const moodMatch = rawText.match(/^\[MOOD:(\d+)\]\s*/m);
    if (moodMatch) {
      mood = Math.min(10, Math.max(1, parseInt(moodMatch[1], 10)));
      rawText = rawText.replace(/^\[MOOD:\d+\]\s*/m, '').trim();
    }

    return { text: rawText, mood };
  } catch (err) {
    console.error('OpenRouter API error:', err);
    return {
      text: `I hit a snag connecting right now. 🧠 *(${err.message})* — Give it a moment and try again. I'm not going anywhere.`,
      mood: null,
    };
  }
}

// ─── Markdown → HTML ─────────────────────────────────────────
function parseMarkdown(text) {
  const diveIdx = text.indexOf('🔍 Deep Dive');
  let main = text, deepDive = '';
  if (diveIdx !== -1) {
    main = text.slice(0, diveIdx).trim();
    deepDive = text.slice(diveIdx).trim();
  }

  const convert = str => str
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`(.*?)`/g, '<code style="background:rgba(79,209,197,0.1);padding:1px 5px;border-radius:4px;font-family:monospace;font-size:0.85em;color:#81e6d9">$1</code>');

  const commitPatterns = [
    /Can you do that\??/i,
    /Does that feel doable/i,
    /Want to give that a shot/i,
    /What do you think[—–\-].{0,60}\?/i,
    /Could you try that/i,
    /Are you up for it/i,
    /Shall we try/i,
    /give it a shot\??/i,
    /sound good\??/i,
    /feel okay\??/i,
  ];

  let commitLine = '';
  const lines = main.split('\n').filter(l => l.trim() !== '');
  const filtered = lines.filter(line => {
    const trimmed = line.trim();
    if (commitPatterns.some(p => p.test(trimmed))) {
      commitLine = trimmed;
      return false;
    }
    return true;
  });

  let html = filtered.map(line => `<p>${convert(line)}</p>`).join('');

  if (commitLine) {
    html += `
      <div class="commitment-block">
        <p class="commitment-text">💬 ${convert(commitLine)}</p>
        <div class="commitment-actions">
          <button class="commit-yes"  onclick="handleCommitment('yes',this)">✅ Yes, I can!</button>
          <button class="commit-maybe" onclick="handleCommitment('maybe',this)">🤔 Kind of…</button>
          <button class="commit-no"   onclick="handleCommitment('no',this)">😓 Not really</button>
        </div>
      </div>`;
  }

  if (deepDive) {
    const items = deepDive.split('\n').slice(1)
      .map(l => l.replace(/^[-*•→]\s*/, '').trim())
      .filter(Boolean)
      .map(l => `<div class="deep-dive-item">${convert(l)}</div>`)
      .join('');
    html += `
      <div class="deep-dive">
        <div class="deep-dive-title">🔍 Deep Dive — Explore More</div>
        ${items}
      </div>`;
  }

  return html;
}

// ─── Commitment Handler ───────────────────────────────────────
window.handleCommitment = function (response, btn) {
  btn.closest('.commitment-block').querySelectorAll('button')
    .forEach(b => { b.disabled = true; b.style.opacity = '0.6'; });

  const replies = {
    yes: "That's what I like to hear! Go for it — come back and tell me how it went. 💪",
    maybe: "That's okay — 'kind of' is still progress. What part feels hardest? Let's make that step even smaller.",
    no: "Honest answer, I respect that. No pressure. What's actually getting in the way right now?",
  };

  const userText = response === 'yes' ? "Yes, I can do that." : response === 'maybe' ? "Kind of, maybe." : "Not really, I'm struggling.";
  addToHistory('user', userText);
  setTimeout(() => addBBMessage(replies[response], null, false), 350);
};

// ─── Utilities ───────────────────────────────────────────────
function formatTime(d = new Date()) {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    dom.messagesWrap.scrollTo({ top: dom.messagesWrap.scrollHeight, behavior: 'smooth' });
  });
}

// ─── Typing Indicator ───────────────────────────────────────────
function showTyping() {
  // Always move indicator to the very bottom of messages
  dom.messages.appendChild(dom.typingIndicator);
  dom.typingIndicator.hidden = false;
  scrollToBottom();
}
function hideTyping() {
  dom.typingIndicator.hidden = true;
  // Detach from messages list so it doesn't ghost above the real reply
  if (dom.typingIndicator.parentNode === dom.messages) {
    document.body.appendChild(dom.typingIndicator);
  }
}

// ─── Message Builders ────────────────────────────────────────
function addBBMessage(text, mood = null, addToHist = true) {
  if (addToHist) addToHistory('assistant', text);
  if (mood !== null) updateMood(mood);

  const el = document.createElement('div');
  el.className = 'message bb-message';
  el.innerHTML = `
    <div class="msg-avatar"><div class="bb-avatar-mini">B</div></div>
    <div class="msg-bubble">
      <div class="msg-header">
        <span class="msg-sender">Buddy</span>
        <span class="msg-time">${formatTime()}</span>
      </div>
      <div class="msg-content">${parseMarkdown(text)}</div>
    </div>`;
  dom.messages.appendChild(el);
  scrollToBottom();
  updateStats();
}

function addUserMessage(text) {
  addToHistory('user', text);
  const el = document.createElement('div');
  el.className = 'message user-message';
  el.innerHTML = `
    <div class="msg-avatar"><div class="user-avatar-mini">You</div></div>
    <div class="msg-bubble">
      <div class="msg-header">
        <span class="msg-sender">You</span>
        <span class="msg-time">${formatTime()}</span>
      </div>
      <div class="msg-content"><p>${escapeHtml(text)}</p></div>
    </div>`;
  dom.messages.appendChild(el);
  scrollToBottom();
  updateStats();
}

function addSystemMessage(text) {
  const el = document.createElement('div');
  el.className = 'message system-message';
  el.innerHTML = `
    <div class="msg-bubble" style="max-width:100%;width:100%;">
      <div class="msg-header">
        <span class="msg-sender">System</span>
        <span class="msg-time">${formatTime()}</span>
      </div>
      <div class="msg-content"><p>${text}</p></div>
    </div>`;
  dom.messages.appendChild(el);
  scrollToBottom();
}

function addToHistory(role, content) {
  state.messages.push({ role, content });
  if (state.messages.length > 32) state.messages.splice(0, 2);
}

// ─── Mood System ─────────────────────────────────────────────
const moodLabels = ['', 'Terrible', 'Bad', 'Rough', 'Down', 'Okay', 'Decent', 'Good', 'Great', 'Awesome', 'Amazing'];
const moodColors = ['', '#ef4444', '#f97316', '#f97316', '#eab308', '#84cc16', '#22c55e', '#22c55e', '#10b981', '#06b6d4', '#6366f1'];

function updateMood(score) {
  if (!score || score < 1 || score > 10) return;
  state.currentMood = score;
  const circ = 263.9;
  dom.moodRingFill.style.strokeDashoffset = circ - (score / 10) * circ;
  dom.moodRingFill.style.stroke = moodColors[score] || 'var(--clr-accent)';
  dom.moodScoreNum.textContent = score;
  dom.moodStatus.textContent = moodLabels[score] || '';

  const entry = {
    score,
    time: formatTime(),
    label: moodLabels[score],
  };
  state.moodHistory.push(entry);
  if (state.moodHistory.length > 8) state.moodHistory.shift();
  localStorage.setItem('bb_mood_history', JSON.stringify(state.moodHistory));
  renderMoodHistory();
}

function renderMoodHistory() {
  dom.moodHistory.innerHTML = '';
  state.moodHistory.forEach(e => {
    const dot = document.createElement('div');
    dot.className = 'mood-dot';
    dot.textContent = e.score;
    dot.style.background = moodColors[e.score] || 'var(--clr-accent)';
    dot.setAttribute('data-label', `${e.label} at ${e.time}`);
    dom.moodHistory.appendChild(dot);
  });
}

// ─── Stats (live timer) ───────────────────────────────────────
function updateStats() {
  state.msgCount = dom.messages.querySelectorAll('.message').length;
  dom.statMessages.textContent = state.msgCount;
  const mins = Math.floor((Date.now() - state.sessionStart) / 60000);
  dom.statTime.textContent = mins < 1 ? '<1m' : `${mins}m`;
  dom.statMode.textContent = state.counselorMode === 'buddy' ? 'Buddy' : 'Guide';
}

setInterval(updateStats, 30000); // update timer every 30s

function detectMode(text) {
  const stress = /\b(stress|anxious|overwhelm|fail|failing|scared|lost|depressed|sad|can't|struggling|bad|hate|worried|panic)\b/i;
  if (stress.test(text)) {
    state.counselorMode = 'big-brother';
    dom.headerSubtitle.textContent = 'Buddy Mode · Guiding You';
  } else {
    state.counselorMode = 'buddy';
    dom.headerSubtitle.textContent = 'Buddy Mode · Here for You';
  }
}

// ─── Send Message ─────────────────────────────────────────────
async function sendMessage() {
  if (state.isBusy) return;
  const text = dom.chatInput.value.trim();
  if (!text) return;

  // Clear input immediately — feels more responsive
  dom.chatInput.value = '';
  dom.chatInput.style.height = 'auto';
  dom.sendBtn.disabled = true;
  dom.chatInput.focus();

  detectMode(text);
  addUserMessage(text);
  state.conversationTurn++;

  let payload = text;
  if (state.conversationTurn % 5 === 0 && state.conversationTurn > 1) {
    payload += '\n[System note: Naturally include a mood check-in on a scale of 1-10.]';
  }

  state.isBusy = true;
  showTyping();

  try {
    const { text: reply, mood } = await callGemini(payload);
    hideTyping();
    addBBMessage(reply, mood);
  } catch (e) {
    hideTyping();
    addBBMessage("Something went sideways on my end. Try sending that again — I'm listening. 😊", null, false);
  } finally {
    // ALWAYS re-enable, even on error
    state.isBusy = false;
    dom.sendBtn.disabled = dom.chatInput.value.trim() === '';
    dom.chatInput.focus();
  }
}

// ─── Input Handling ──────────────────────────────────────────
function autoResize() {
  dom.chatInput.style.height = 'auto';
  dom.chatInput.style.height = Math.min(dom.chatInput.scrollHeight, 160) + 'px';
}

dom.chatInput.addEventListener('input', () => {
  autoResize();
  // Only enable send if not busy AND has content
  dom.sendBtn.disabled = state.isBusy || dom.chatInput.value.trim() === '';
});

dom.chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (!state.isBusy && dom.chatInput.value.trim()) sendMessage();
  }
});

dom.sendBtn.addEventListener('click', () => {
  if (!state.isBusy && dom.chatInput.value.trim()) sendMessage();
});

// ─── Voice Input (Web Speech API) ───────────────────────────
let recognition = null;
let voiceTimeout = null;

function initVoice() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    dom.micBtn.classList.add('not-supported');
    dom.micBtn.title = 'Voice input not supported in this browser. Try Chrome.';
    return;
  }

  recognition = new SpeechRecognition();
  recognition.lang = 'en-US';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finalTranscript = '';
  let interimTranscript = '';
  const originalPlaceholder = dom.chatInput.placeholder;

  recognition.onstart = () => {
    state.isRecording = true;
    finalTranscript = '';
    interimTranscript = '';
    dom.micBtn.classList.add('recording');
    dom.inputWrap.classList.add('voice-active');
    dom.chatInput.placeholder = '🎤 Listening…';
    dom.chatInput.value = '';
    autoResize();
    // Safety timeout — stop after 30s max
    voiceTimeout = setTimeout(() => stopVoice(), 30000);
  };

  recognition.onresult = e => {
    interimTranscript = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) {
        finalTranscript += t;
      } else {
        interimTranscript += t;
      }
    }
    // Show live transcript in input
    dom.chatInput.value = finalTranscript || interimTranscript;
    autoResize();
    // Enable send if we have text
    dom.sendBtn.disabled = !dom.chatInput.value.trim();
  };

  recognition.onspeechend = () => {
    stopVoice();
  };

  recognition.onerror = e => {
    stopVoice();
    let msg = '';
    switch (e.error) {
      case 'no-speech': msg = "I didn't catch that — try speaking closer to your mic. 🎤"; break;
      case 'not-allowed': msg = "Microphone access was denied. Please allow mic access in your browser. 🎙️"; break;
      case 'network': msg = "There was a network issue with voice. Type your message instead. 🔌"; break;
      case 'audio-capture': msg = "No microphone found. Make sure one is connected! 🎙️"; break;
      default: msg = `Voice error (${e.error}). Try typing instead.`;
    }
    if (msg) addSystemMessage(msg);
  };

  recognition.onend = () => {
    stopVoice();
    // Auto-send if we have a final transcript
    if (finalTranscript.trim() && !state.isBusy) {
      dom.chatInput.value = finalTranscript.trim();
      autoResize();
      dom.sendBtn.disabled = false;
      // Small delay so user sees what was captured, then auto-send
      setTimeout(() => sendMessage(), 600);
    }
  };
}

function startVoice() {
  if (!recognition || state.isRecording) return;
  try {
    recognition.start();
  } catch (e) {
    console.warn('Voice start error:', e);
  }
}

function stopVoice() {
  clearTimeout(voiceTimeout);
  if (!state.isRecording && !dom.micBtn.classList.contains('recording')) return;
  state.isRecording = false;
  dom.micBtn.classList.remove('recording');
  dom.inputWrap.classList.remove('voice-active');
  dom.chatInput.placeholder = 'Talk to me… I\'m listening';
  try { recognition.stop(); } catch (_) { }
}

// Click to toggle recording
dom.micBtn.addEventListener('click', () => {
  if (!recognition) return;
  if (state.isRecording) {
    stopVoice();
  } else {
    startVoice();
  }
});

initVoice();

// ─── API Key ─────────────────────────────────────────────────
dom.keyToggleBtn.addEventListener('click', () => {
  dom.apiKeyWrap.classList.toggle('visible');
  if (dom.apiKeyWrap.classList.contains('visible')) {
    dom.apiKeyInput.value = state.apiKey;
    setTimeout(() => dom.apiKeyInput.focus(), 50);
  }
});

dom.saveKeyBtn.addEventListener('click', saveApiKey);
dom.apiKeyInput.addEventListener('keydown', e => { if (e.key === 'Enter') saveApiKey(); });

function saveApiKey() {
  const key = dom.apiKeyInput.value.trim();
  if (!key) return;
  state.apiKey = key;
  localStorage.setItem('bb_api_key', key);
  dom.apiKeyWrap.classList.remove('visible');
  if (!state.messages.length) {
    setTimeout(() => addBBMessage("API key saved! I'm all set. How are you doing today? 😊", null, false), 300);
  } else {
    addSystemMessage('🔑 API key updated successfully.');
  }
}

// Persist key on load — always write so stale cached keys are overwritten
localStorage.setItem('bb_api_key', state.apiKey);
if (state.apiKey) {
  dom.apiKeyInput.value = state.apiKey;
}

// ─── Sidebar ─────────────────────────────────────────────────
dom.sidebarToggle.addEventListener('click', () => {
  dom.sidebar.classList.toggle('collapsed');
});

if (dom.mobileMenuBtn) {
  dom.mobileMenuBtn.addEventListener('click', () => {
    dom.sidebar.classList.toggle('mobile-open');
  });
}

document.addEventListener('click', e => {
  if (window.innerWidth <= 768 &&
    dom.sidebar.classList.contains('mobile-open') &&
    !dom.sidebar.contains(e.target) &&
    e.target !== dom.mobileMenuBtn) {
    dom.sidebar.classList.remove('mobile-open');
  }
});

// ─── Quick Mood Buttons ───────────────────────────────────────
document.addEventListener('click', e => {
  const btn = e.target.closest('.qmood-btn');
  if (!btn || btn.disabled) return;
  const mood = parseInt(btn.dataset.mood, 10);
  updateMood(mood);
  document.querySelectorAll('.qmood-btn').forEach(b => { b.disabled = true; b.style.opacity = '0.5'; });
  btn.style.opacity = '1';

  const msgs = {
    2: "Thanks for being honest. 💙 Low energy days are real and valid. No pressure — we can just talk, or work through whatever's weighing on you. What's going on?",
    5: "Okay energy — that's where most people land on a regular day. What would make today feel a little better? Or is there something specific you came here for?",
    8: "Love that energy! 😄 Let's use that momentum. What's on your mind — something you're working on, or just want to talk through?",
    10: "🔥 Let's gooo! That kind of energy is gold — let's channel it. What are you thinking about?",
  };

  setTimeout(() => {
    addBBMessage(msgs[mood] || "Good to know! What's on your mind?", mood);
    addToHistory('user', `[User set initial mood: ${mood}/10 — ${moodLabels[mood]}]`);
  }, 350);
});

// ─── Toolkit Buttons ─────────────────────────────────────────
$('tool-grounding').addEventListener('click', () => {
  addBBMessage(`Let's do a grounding exercise together. 🧘 Take your time with each:

**5 things you can SEE** — look around, name them slowly.
**4 things you can TOUCH** — feel their texture.
**3 things you can HEAR** — really tune in.
**2 things you can SMELL** — even faint scents count.
**1 thing you can TASTE** — current or recent.

There's no rush. How does that feel after going through it?`, null, false);
});

$('tool-reframe').addEventListener('click', () => {
  addBBMessage(`Here's something I want you to sit with for a moment. 🔄

Whatever mistake or setback you're thinking about — **it isn't a failure. It's version 1.0.**

Every expert, every person you admire, has a graveyard of version 1.0s. The only way to reach version 2.0 is to ship version 1.0 first.

**What's the "failure" you've been beating yourself up about?** Let's reframe it together.`, null, false);
});

$('tool-checkin').addEventListener('click', () => {
  addBBMessage(`Quick check-in — **on a scale of 1–10, how's your energy and mood right now compared to when we started?**

1 = barely hanging in there | 10 = could run a marathon

Be honest — this helps me understand how to support you best. 😊`, null, false);
});

$('tool-breathe').addEventListener('click', () => {
  dom.breatheModal.classList.remove('hidden');
});

// ─── Clear Chat ───────────────────────────────────────────────
dom.clearChatBtn.addEventListener('click', () => {
  if (!confirm('Clear this conversation? This cannot be undone.')) return;
  state.messages = [];
  state.msgCount = 0;
  state.conversationTurn = 0;
  dom.messages.innerHTML = `
    <div class="message bb-message">
      <div class="msg-avatar"><div class="bb-avatar-mini">B</div></div>
      <div class="msg-bubble">
        <div class="msg-header">
          <span class="msg-sender">Buddy</span>
          <span class="msg-time">${formatTime()}</span>
        </div>
        <div class="msg-content"><p>Fresh start! 🙌 Clean slate — what's on your mind?</p></div>
      </div>
    </div>`;
  updateStats();
});

// ─── Breathing Modal ─────────────────────────────────────────
let breathTimer = null;
let breathRunning = false;

const phases = [
  { name: 'Breathe in', dur: 4, cls: 'expand' },
  { name: 'Hold', dur: 4, cls: 'hold' },
  { name: 'Breathe out', dur: 4, cls: 'shrink' },
  { name: 'Hold', dur: 4, cls: '' },
];

dom.breatheStart.addEventListener('click', startBreathing);
dom.breatheStop.addEventListener('click', stopBreathing);
dom.breatheClose.addEventListener('click', () => { stopBreathing(); dom.breatheModal.classList.add('hidden'); });

function startBreathing() {
  if (breathRunning) return;
  breathRunning = true;
  dom.breatheStart.disabled = true;
  dom.breatheStop.disabled = false;
  runPhase(0, 0);
}

function stopBreathing() {
  breathRunning = false;
  clearTimeout(breathTimer);
  dom.breatheStart.disabled = false;
  dom.breatheStop.disabled = true;
  dom.breatheCircle.className = 'breathe-circle';
  dom.breathePhase.textContent = 'Ready';
  dom.breatheCount.textContent = 'Press Start';
}

function runPhase(phaseIdx, elapsed) {
  if (!breathRunning) return;
  const phase = phases[phaseIdx % phases.length];
  if (elapsed === 0) {
    dom.breatheCircle.className = 'breathe-circle ' + phase.cls;
    dom.breathePhase.textContent = phase.name;
  }
  if (elapsed >= phase.dur) return runPhase(phaseIdx + 1, 0);
  dom.breatheCount.textContent = `${phase.name} — ${phase.dur - elapsed}s`;
  breathTimer = setTimeout(() => runPhase(phaseIdx, elapsed + 1), 1000);
}

// ─── Particle Background ──────────────────────────────────────
(function initParticles() {
  const canvas = $('particles-canvas');
  const ctx = canvas.getContext('2d');
  let W, H, particles;
  const COLORS = ['rgba(79,209,197,', 'rgba(124,106,255,', 'rgba(246,201,78,', 'rgba(251,113,133,'];

  function resize() { W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; }

  function spawn() {
    const count = Math.min(65, Math.floor(W * H / 18000));
    particles = Array.from({ length: count }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: Math.random() * 1.8 + 0.4,
      c: COLORS[Math.floor(Math.random() * COLORS.length)],
      vx: (Math.random() - 0.5) * 0.22,
      vy: (Math.random() - 0.5) * 0.22,
      a: Math.random() * 0.5 + 0.15,
    }));
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    particles.forEach(p => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.c + p.a + ')';
      ctx.fill();
      p.x += p.vx; p.y += p.vy;
      if (p.x < -5) p.x = W + 5; if (p.x > W + 5) p.x = -5;
      if (p.y < -5) p.y = H + 5; if (p.y > H + 5) p.y = -5;
    });
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x;
        const dy = particles[i].y - particles[j].y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < 130) {
          ctx.beginPath();
          ctx.moveTo(particles[i].x, particles[i].y);
          ctx.lineTo(particles[j].x, particles[j].y);
          ctx.strokeStyle = `rgba(79,209,197,${0.05 * (1 - d / 130)})`;
          ctx.lineWidth = 0.5;
          ctx.stroke();
        }
      }
    }
    requestAnimationFrame(draw);
  }

  window.addEventListener('resize', () => { resize(); spawn(); });
  resize(); spawn(); draw();
})();

// ─── Welcome Time ────────────────────────────────────────────
const welcomeTimeEl = $('welcome-time');
if (welcomeTimeEl) welcomeTimeEl.textContent = formatTime();

// ─── Init ────────────────────────────────────────────────────
renderMoodHistory();
updateStats();
dom.chatInput.focus();

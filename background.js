// background.js - Chaddy Bot Background Service Worker

// Default configuration values
const defaultConfig = {
  aiProvider: 'openai',
  aiModel: 'gpt-4o-mini',
  apiKey: '',
  apiCooldownSeconds: 5,
  maxRepliesPerSession: 20,
  maxRepliesPerDay: 50,
  likeOption: 'all',
  replyToReplies: false,
  replyMode: 'ai',
  analysisPrompt: "you are a solana degen whos been in crypto since 2021. decide if this tweet deserves a reply. say YES to: alpha, market takes, project discussions, genuine questions, good memes. say NO to: giveaways, engagement bait, obvious shills, generic motivational posts, asking for follows/likes. be picky - only reply if a real trader would actually engage.",
  replyPrompt: "you are a crypto twitter user who trades memecoins. write a genuine reply to this tweet. be natural and conversational - sometimes agree, sometimes ask questions, sometimes joke, sometimes share your opinion. vary your style - not every reply needs slang. just be real. NEVER use emojis. NEVER act surprised or shocked. no periods at end, lowercase, under 140 chars.",
  sessionTweetPrompt: "you are a solana degen. write an original tweet about one of these: a hot take on crypto/market, something funny about degen life, an observation about ct (crypto twitter), memecoin culture. rules: all lowercase, no periods, no hashtags, under 200 chars. NEVER use emojis. NEVER act surprised or shocked. sound authentic not like a bot. use slang naturally when it fits."
};

// Rate limiting for API calls
let lastApiCallTime = 0;
const MIN_API_CALL_INTERVAL = 3000; // Minimum 3 seconds between calls

// API usage limits
const MAX_API_CALLS_PER_MINUTE = 10;
const apiCallTimestamps = [];

// Extension installation handler
chrome.runtime.onInstalled.addListener(() => {
  console.log('Chaddy Bot extension installed');

  // Initialize session data and config
  chrome.storage.local.get(['twitterAiSession', 'botConfig'], function(localResult) {
    const sessionData = localResult.twitterAiSession || {
      collectedTweets: [],
      analyzedTweets: [],
      respondedTweets: [],
      sessionTweet: "",
      sessionRepliesCount: 0
    };

    const config = localResult.botConfig || defaultConfig;

    // Save to local storage
    chrome.storage.local.set({
      twitterAiSession: sessionData,
      botActive: false // Always start inactive
    });

    // Save config to both storages
    chrome.storage.local.set({ botConfig: config });
    chrome.storage.sync.set({ botConfig: config });
  });
});

// Storage change listener for config sync
chrome.storage.onChanged.addListener(function(changes, namespace) {
  if (namespace === 'sync' && changes.botConfig) {
    // Sync storage changed - update local storage
    chrome.storage.local.set({botConfig: changes.botConfig.newValue});
  } else if (namespace === 'local' && changes.botConfig) {
    // Local storage changed - update sync storage
    chrome.storage.sync.set({botConfig: changes.botConfig.newValue});
  }
});

// Tab URL change listener for Twitter detection
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' &&
      (tab.url.includes('twitter.com') || tab.url.includes('x.com'))) {

    chrome.storage.local.get(['botActive'], function(result) {
      const isActive = result.botActive === true;

      if (isActive) {
        // Wait for page to render before collecting tweets
        setTimeout(() => {
          chrome.tabs.sendMessage(tabId, { action: "collectTweets" });
        }, 2000);
      }
    });
  }
});

// API call queue management
let apiCallQueue = [];
let isProcessingQueue = false;

// Message handler for API calls
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "callOpenAI") {
    chrome.storage.local.get(['botActive', 'botConfig'], function(result) {
      const botActive = result.botActive === true;

      if (!botActive) {
        sendResponse({ error: "Bot is inactive" });
        return;
      }

      const config = result.botConfig || defaultConfig;

      if (!config.apiKey) {
        sendResponse({ error: "API key not configured" });
        return;
      }

      // Add request to queue
      const requestId = Date.now().toString();
      apiCallQueue.push({
        id: requestId,
        payload: message.payload,
        config: config,
        sendResponse,
        cooldownSeconds: config.apiCooldownSeconds || 5
      });

      // Start processing queue
      if (!isProcessingQueue) {
        processApiCallQueue();
      }
    });

    return true; // Required for async response
  }

  if (message.action === "generateSessionTweet") {
    chrome.storage.local.get(['botConfig'], function(result) {
      const config = result.botConfig || defaultConfig;

      if (!config.apiKey) {
        sendResponse({ error: "API key not configured. Please add your API key in Settings." });
        return;
      }

      const sessionTweetPrompt = config.sessionTweetPrompt || defaultConfig.sessionTweetPrompt;

      generateSessionTweet(sessionTweetPrompt, config)
        .then(tweet => sendResponse({ tweet }))
        .catch(error => sendResponse({ error: error.message }));
    });

    return true;
  }

  return false;
});

// Wait for rate limit before making API call
async function waitForRateLimit() {
  const now = Date.now();
  const oneMinuteAgo = now - 60000;

  // Remove timestamps older than 1 minute
  while (apiCallTimestamps.length > 0 && apiCallTimestamps[0] < oneMinuteAgo) {
    apiCallTimestamps.shift();
  }

  // If limit reached, wait for oldest call to expire
  if (apiCallTimestamps.length >= MAX_API_CALLS_PER_MINUTE) {
    const oldestTimestamp = apiCallTimestamps[0];
    const timeToWait = 60000 - (now - oldestTimestamp) + 1000; // +1s safety margin

    console.log(`Rate limit reached. Waiting ${timeToWait}ms`);
    await new Promise(resolve => setTimeout(resolve, timeToWait));
    return waitForRateLimit(); // Recheck
  }

  return;
}

// Process API call queue
async function processApiCallQueue() {
  if (apiCallQueue.length === 0) {
    isProcessingQueue = false;
    return;
  }

  isProcessingQueue = true;

  // Get oldest request
  const request = apiCallQueue.shift();

  try {
    // Check if bot is still active
    const botStatus = await new Promise((resolve) => {
      chrome.storage.local.get(['botActive'], function(result) {
        resolve(result.botActive === true);
      });
    });

    if (!botStatus) {
      request.sendResponse({ error: "Bot is inactive" });
      setTimeout(processApiCallQueue, 100);
      return;
    }

    // Wait for rate limit
    await waitForRateLimit();

    // Make API call based on provider
    const result = await makeAPICall(request.payload, request.config);
    request.sendResponse(result);
  } catch (error) {
    console.error("API call failed:", error);
    request.sendResponse({ error: error.message });
  }

  // Wait before processing next request
  const cooldownMs = request.cooldownSeconds * 1000 || MIN_API_CALL_INTERVAL;
  setTimeout(processApiCallQueue, cooldownMs);
}

// Make API call based on provider
async function makeAPICall(payload, config, retryCount = 0) {
  const provider = config.aiProvider || 'openai';
  const apiKey = config.apiKey;
  const model = config.aiModel;

  if (!apiKey) {
    throw new Error("API key not configured");
  }

  // Ensure minimum interval between calls
  const now = Date.now();
  const timeToWait = Math.max(0, lastApiCallTime + MIN_API_CALL_INTERVAL - now);

  if (timeToWait > 0) {
    await new Promise(resolve => setTimeout(resolve, timeToWait));
  }

  // Record call time
  lastApiCallTime = Date.now();
  apiCallTimestamps.push(lastApiCallTime);

  console.log(`Making ${provider} API call with model: ${model}, Retry: ${retryCount}`);

  let response;

  try {
    switch (provider) {
      case 'openai':
        response = await callOpenAI(payload, apiKey, model);
        break;
      case 'anthropic':
        response = await callAnthropic(payload, apiKey, model);
        break;
      case 'google':
        response = await callGoogle(payload, apiKey, model);
        break;
      default:
        throw new Error(`Unknown provider: ${provider}`);
    }

    return response;
  } catch (error) {
    // Retry on rate limit or server error
    if ((error.status === 429 || error.status >= 500) && retryCount < 3) {
      const delay = Math.pow(2, retryCount + 2) * 1000; // Exponential backoff: 4s, 8s, 16s
      console.log(`Rate limit or server error. Retrying in ${delay}ms (attempt ${retryCount + 1}/3)`);

      await new Promise(resolve => setTimeout(resolve, delay));
      return makeAPICall(payload, config, retryCount + 1);
    }

    throw error;
  }
}

// OpenAI API call
async function callOpenAI(payload, apiKey, model) {
  payload.model = model;

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errorData = await response.text();
    console.error(`OpenAI API error (${response.status}):`, errorData);
    const error = new Error(`OpenAI API error: ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  console.log("OpenAI response received successfully");
  return data;
}

// Anthropic (Claude) API call
async function callAnthropic(payload, apiKey, model) {
  // Convert OpenAI format to Anthropic format
  const messages = payload.messages || [];
  let systemPrompt = "";
  const anthropicMessages = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      systemPrompt = msg.content;
    } else {
      anthropicMessages.push({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: msg.content
      });
    }
  }

  // Ensure messages alternate and start with user
  if (anthropicMessages.length === 0 || anthropicMessages[0].role !== 'user') {
    anthropicMessages.unshift({ role: 'user', content: 'Please respond.' });
  }

  const anthropicPayload = {
    model: model,
    max_tokens: payload.max_tokens || 1024,
    system: systemPrompt,
    messages: anthropicMessages
  };

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify(anthropicPayload)
  });

  if (!response.ok) {
    const errorData = await response.text();
    console.error(`Anthropic API error (${response.status}):`, errorData);
    const error = new Error(`Anthropic API error: ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  console.log("Anthropic response received successfully");

  // Convert Anthropic response to OpenAI format for compatibility
  return {
    choices: [{
      message: {
        content: data.content[0].text
      }
    }]
  };
}

// Google (Gemini) API call
async function callGoogle(payload, apiKey, model) {
  // Convert OpenAI format to Gemini format
  const messages = payload.messages || [];
  let systemPrompt = "";
  const geminiContents = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      systemPrompt = msg.content;
    } else {
      geminiContents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }]
      });
    }
  }

  // If there's a system prompt, prepend it to the first user message
  if (systemPrompt && geminiContents.length > 0) {
    const firstUserIdx = geminiContents.findIndex(c => c.role === 'user');
    if (firstUserIdx !== -1) {
      geminiContents[firstUserIdx].parts[0].text = `${systemPrompt}\n\n${geminiContents[firstUserIdx].parts[0].text}`;
    }
  }

  // Ensure we have at least one user message
  if (geminiContents.length === 0) {
    geminiContents.push({
      role: 'user',
      parts: [{ text: systemPrompt || 'Please respond.' }]
    });
  }

  const geminiPayload = {
    contents: geminiContents,
    generationConfig: {
      maxOutputTokens: payload.max_tokens || 1024,
      temperature: payload.temperature || 0.7
    }
  };

  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(geminiPayload)
  });

  if (!response.ok) {
    const errorData = await response.text();
    console.error(`Google API error (${response.status}):`, errorData);
    const error = new Error(`Google API error: ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  console.log("Google response received successfully");

  // Convert Gemini response to OpenAI format for compatibility
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  return {
    choices: [{
      message: {
        content: text
      }
    }]
  };
}

// Generate a session tweet
async function generateSessionTweet(customPrompt, config) {
  try {
    // Build prompt with formatting requirements
    const promptWithFormatting = `${customPrompt} in lowercase, no hashtags, never use dots, under 140 characters.`;

    const payload = {
      messages: [
        {
          role: "system",
          content: promptWithFormatting
        },
        {
          role: "user",
          content: "Generate a casual tweet for me to post"
        }
      ]
    };

    // Generate tweet using configured provider
    const apiResponse = await makeAPICall(payload, config);

    // Parse API response
    if (apiResponse && apiResponse.choices && apiResponse.choices.length > 0 && apiResponse.choices[0].message) {
      let tweet = apiResponse.choices[0].message.content.trim();

      // Remove trailing punctuation
      tweet = tweet.replace(/\.$/, '');
      tweet = tweet.replace(/[.,;:!?]$/, '');

      // Remove quotes if the model wrapped the tweet in them
      tweet = tweet.replace(/^["']|["']$/g, '');

      return tweet;
    }

    return "";
  } catch (error) {
    console.error("Error generating session tweet:", error);
    throw error;
  }
}
